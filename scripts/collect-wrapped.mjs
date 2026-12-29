import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildWrappedSummary, toBelgradeParts } from "../lib/wrapped-analytics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const ENV_PATH = path.join(REPO_ROOT, ".env");
const PUBLIC_DATA_PATH = path.join(REPO_ROOT, "public", "data", "wrapped-2026.json");
const ASSETS_DIR = path.join(REPO_ROOT, "public", "wrapped-assets");

function loadEnv(filePath) {
  const env = {};
  if (!fs.existsSync(filePath)) return env;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

function parseArgs(argv) {
  const args = {
    reusePosts: null,
    reuseComments: null,
    rawCommentsOut: null,
    candidatesOut: null,
    commentId: null,
    skipComments: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--reuse-posts") args.reusePosts = argv[++i];
    else if (a === "--reuse-comments") args.reuseComments = argv[++i];
    else if (a === "--raw-comments-out") args.rawCommentsOut = argv[++i];
    else if (a === "--candidates-out") args.candidatesOut = argv[++i];
    else if (a === "--comment-id") args.commentId = argv[++i];
    else if (a === "--skip-comments") args.skipComments = true;
  }
  return args;
}

async function apifyFetch(token, endpoint, options = {}) {
  const sep = endpoint.includes("?") ? "&" : "?";
  const url = `https://api.apify.com/v2${endpoint}${sep}token=${encodeURIComponent(token)}`;
  const res = await fetch(url, options);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apify ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

async function runActorAndGetItems(token, actorId, input) {
  const start = await apifyFetch(token, `/acts/${actorId}/runs?waitForFinish=120`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  let run = start.data;
  console.log(`Actor ${actorId} run ${run.id}: ${run.status}`);
  while (["READY", "RUNNING"].includes(run.status)) {
    await new Promise((r) => setTimeout(r, 5000));
    const poll = await apifyFetch(token, `/actor-runs/${run.id}`);
    run = poll.data;
    console.log(`  status: ${run.status}, usageUsd: ${run.usageTotalUsd ?? "?"}`);
  }
  if (run.status !== "SUCCEEDED") {
    throw new Error(`Actor ${actorId} finished with status ${run.status}`);
  }
  console.log(`Actor ${actorId} succeeded! usageTotalUsd: ${run.usageTotalUsd}`);
  return apifyFetch(token, `/datasets/${run.defaultDatasetId}/items?clean=true&format=json`);
}

async function getRemainingCredit(token) {
  try {
    const res = await apifyFetch(token, "/users/me/limits");
    const max = res.data?.limits?.maxMonthlyUsageUsd ?? 5;
    const used = res.data?.current?.monthlyUsageUsd ?? 0;
    return { max, used, remaining: max - used };
  } catch {
    return null;
  }
}

async function fetchCurrentFollowers(env, token, username) {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const res = await fetch(`${env.UPSTASH_REDIS_REST_URL}/get/instagram_metrics_cache`, {
        headers: { Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}` },
      });
      if (res.ok) {
        const body = await res.json();
        const parsed = typeof body.result === "string" ? JSON.parse(body.result) : body.result;
        if (parsed?.currentFollowers > 0) {
          console.log(`Loaded currentFollowers from Upstash Redis: ${parsed.currentFollowers}`);
          return { followers: Number(parsed.currentFollowers), profilePicUrl: null };
        }
      }
    } catch (err) {
      console.warn("Redis read failed, falling back to Apify profile scraper:", err.message);
    }
  }

  console.log("Fetching profile stats via apify~instagram-profile-scraper...");
  const items = await runActorAndGetItems(token, "apify~instagram-profile-scraper", {
    usernames: [username],
  });
  const profile = items[0] || {};
  return {
    followers: Number(profile.followersCount) || 0,
    profilePicUrl: profile.profilePicUrlHD || profile.profilePicUrl || null,
  };
}

async function downloadImage(url, destPath) {
  if (!url) return false;
  const candidates = [url];
  if (/\.fbcdn\.net\b/i.test(url)) {
    candidates.push(url.replace(/^https:\/\/[^/]+/i, "https://scontent.cdninstagram.com"));
  }
  for (const candidateUrl of candidates) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const res = await fetch(candidateUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
        });
        if (!res.ok) {
          console.warn(`Image download HTTP ${res.status} (attempt ${attempt}) for ${path.basename(destPath)}`);
          continue;
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 256) {
          console.warn(`Image too small (${buf.length}B) for ${path.basename(destPath)}`);
          continue;
        }
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, buf);
        return true;
      } catch (err) {
        console.warn(`Image download error (attempt ${attempt}) for ${path.basename(destPath)}: ${err.message}`);
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  return false;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = loadEnv(ENV_PATH);
  const token = env.APIFY_API_TOKEN;
  const config = {
    username: env.INSTAGRAM_USERNAME || "romejkomart",
    ownerName: env.OWNER_NAME || "Марта",
    year: Number(env.CHALLENGE_YEAR) || 2026,
    goalPosts: Number(env.YEAR_GOAL_POSTS) || 300,
    startFollowers: Number(env.START_OF_YEAR_FOLLOWERS) || 1775,
  };

  if (!token) throw new Error("APIFY_API_TOKEN is missing in .env");

  const creditBefore = await getRemainingCredit(token);
  if (creditBefore) {
    console.log(
      `Apify credit BEFORE: used $${creditBefore.used.toFixed(3)} / $${creditBefore.max.toFixed(2)} (remaining $${creditBefore.remaining.toFixed(3)})`
    );
  }

  // 1. Posts
  let rawPosts;
  if (args.reusePosts && fs.existsSync(args.reusePosts)) {
    console.log(`Reusing posts from ${args.reusePosts}`);
    rawPosts = JSON.parse(fs.readFileSync(args.reusePosts, "utf8"));
  } else {
    rawPosts = await runActorAndGetItems(token, "apify~instagram-post-scraper", {
      username: [config.username],
      onlyPostsNewerThan: `${config.year}-01-01`,
      resultsLimit: 320,
    });
  }

  const posts2026 = rawPosts.filter(
    (p) => p && p.timestamp && toBelgradeParts(p.timestamp).year === config.year
  );
  console.log(`2026 posts count (Belgrade TZ): ${posts2026.length}`);

  // 2. Followers + optional HD avatar
  const { followers: currentFollowers, profilePicUrl: profileAvatarHD } =
    await fetchCurrentFollowers(env, token, config.username);

  // 3. Extra comments for top-16 truncated posts (<= 1,120 results, <= $3.03)
  let extraComments = [];
  if (args.reuseComments && fs.existsSync(args.reuseComments)) {
    console.log(`Reusing comments from ${args.reuseComments}`);
    extraComments = JSON.parse(fs.readFileSync(args.reuseComments, "utf8"));
  } else if (!args.skipComments) {
    const truncated = posts2026
      .filter(
        (p) =>
          (p.latestComments || []).length >= 10 &&
          (p.commentsCount || 0) > (p.latestComments || []).length &&
          p.url
      )
      .sort((a, b) => (b.commentsCount || 0) - (a.commentsCount || 0))
      .slice(0, 16);

    const directUrls = truncated.map((p) => p.url);
    console.log(
      `Scraping top-level comments for top ${directUrls.length} truncated posts (resultsLimit: 70/post, max ${directUrls.length * 70})...`
    );

    if (directUrls.length > 0) {
      extraComments = await runActorAndGetItems(token, "apify~instagram-comment-scraper", {
        directUrls,
        resultsLimit: 70,
        includeNestedComments: false,
      });
      if (args.rawCommentsOut) {
        fs.mkdirSync(path.dirname(args.rawCommentsOut), { recursive: true });
        fs.writeFileSync(args.rawCommentsOut, JSON.stringify(extraComments, null, 2), "utf8");
        console.log(`Saved ${extraComments.length} raw comments to ${args.rawCommentsOut}`);
      }
    }
  }

  // 4. Build summary
  const { summary, commentCandidates, assetManifest } = buildWrappedSummary({
    rawPosts,
    extraComments,
    config,
    currentFollowers,
    selectedCommentId: args.commentId,
  });

  if (args.candidatesOut) {
    fs.mkdirSync(path.dirname(args.candidatesOut), { recursive: true });
    fs.writeFileSync(args.candidatesOut, JSON.stringify(commentCandidates, null, 2), "utf8");
    console.log(`Saved ${commentCandidates.length} top comment candidates to ${args.candidatesOut}`);
  }

  // 5. Download local images so zero CDN URLs ever expire
  fs.mkdirSync(path.join(ASSETS_DIR, "posts"), { recursive: true });
  fs.mkdirSync(path.join(ASSETS_DIR, "avatars"), { recursive: true });

  const martaOk = await downloadImage(
    profileAvatarHD || assetManifest.martaAvatarUrl,
    path.join(ASSETS_DIR, "marta-avatar.jpg")
  );
  if (!martaOk) {
    summary.profile.avatar = null;
  }

  const failedPosts = new Set();
  for (const p of assetManifest.posts) {
    const ok = await downloadImage(p.url, path.join(ASSETS_DIR, "posts", p.fileName));
    if (!ok) failedPosts.add(p.shortCode);
  }
  if (failedPosts.size > 0) {
    console.warn(`Failed to download ${failedPosts.size} post covers: ${[...failedPosts].join(", ")}`);
  }

  const failedAvatars = new Set();
  for (const a of assetManifest.avatars) {
    const ok = await downloadImage(a.url, path.join(ASSETS_DIR, "avatars", a.fileName));
    if (!ok) failedAvatars.add(a.username.toLowerCase());
  }

  // Null out any avatar that failed to download so UI uses clean monogram fallback
  for (const fan of summary.community.topCommenters) {
    if (failedAvatars.has(fan.username.toLowerCase())) {
      fan.avatar = null;
    }
  }
  if (
    summary.community.topComment &&
    failedAvatars.has(summary.community.topComment.username.toLowerCase())
  ) {
    summary.community.topComment.avatar = null;
  }

  // 6. Verify zero cdninstagram URLs in final JSON
  const serialized = JSON.stringify(summary, null, 2);
  if (serialized.includes("cdninstagram.com")) {
    throw new Error("Sanity check failed: cdninstagram.com URL leaked into wrapped-2026.json!");
  }

  fs.mkdirSync(path.dirname(PUBLIC_DATA_PATH), { recursive: true });
  fs.writeFileSync(PUBLIC_DATA_PATH, serialized, "utf8");
  console.log(`Wrote clean summary to ${PUBLIC_DATA_PATH}`);

  const creditAfter = await getRemainingCredit(token);
  if (creditAfter) {
    console.log(
      `Apify credit AFTER: used $${creditAfter.used.toFixed(3)} / $${creditAfter.max.toFixed(2)} (remaining $${creditAfter.remaining.toFixed(3)})`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
