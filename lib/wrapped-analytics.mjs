const WEEKDAY_MAP = {
  Mon: "Понедельник",
  Tue: "Вторник",
  Wed: "Среда",
  Thu: "Четверг",
  Fri: "Пятница",
  Sat: "Суббота",
  Sun: "Воскресенье",
};

const EMOJI_REGEX = /\p{Extended_Pictographic}/gu;

export function toBelgradeParts(isoStr) {
  const date = new Date(isoStr);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Belgrade",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value])
  );
  const hour = Number(parts.hour) % 24;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    weekdayRu: WEEKDAY_MAP[parts.weekday] || parts.weekday,
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

function extractShortCodeFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  const match = url.match(/\/(?:p|reel|tv)\/([^/?#]+)/i);
  return match ? match[1] : null;
}

function normalizeLocation(raw) {
  if (!raw || typeof raw !== "string") return null;
  const lower = raw.toLowerCase();
  if (lower.includes("belgrade") || lower.includes("белград") || lower.includes("beograd")) return "Белград";
  if (lower.includes("dubai") || lower.includes("burj khalifa")) return "Дубай";
  return raw.split(",")[0].trim() || null;
}

function safeNum(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function postViews(post) {
  return safeNum(post.videoPlayCount) || safeNum(post.videoViewCount);
}

function postLikes(post) {
  return typeof post.likesCount === "number" && post.likesCount > 0
    ? post.likesCount
    : 0;
}

function sanitizeUsernameForFile(username) {
  return String(username || "user").replace(/[^a-zA-Z0-9._-]/g, "_");
}

function formatPostCard(post, extra = {}) {
  const bp = toBelgradeParts(post.timestamp);
  return {
    shortCode: post.shortCode,
    url: post.url || `https://www.instagram.com/p/${post.shortCode}/`,
    cover: `/wrapped-assets/posts/${post.shortCode}.jpg`,
    video: post.videoUrl ? `/wrapped-assets/videos/${post.shortCode}.mp4` : null,
    date: bp.dateKey,
    views: postViews(post),
    likes: postLikes(post),
    comments: safeNum(post.commentsCount),
    caption: String(post.caption || "").trim(),
    ...extra,
  };
}

export function mergeComments(posts2026, extraComments = [], ownerUsername = "") {
  const ownerLower = String(ownerUsername || "").toLowerCase();
  const postByCode = new Map();
  for (const post of posts2026) {
    if (post.shortCode) postByCode.set(post.shortCode, post);
  }

  const byId = new Map();

  function ingest(raw, fallbackShortCode) {
    if (!raw || typeof raw !== "object") return;
    const username = raw.ownerUsername || raw.owner?.username || "";
    if (!username || username.toLowerCase() === ownerLower) return;

    const shortCode =
      raw.postShortCode ||
      extractShortCodeFromUrl(raw.postUrl) ||
      extractShortCodeFromUrl(raw.inputUrl) ||
      fallbackShortCode ||
      null;

    const id = String(
      raw.id || `${shortCode || "p"}_${username}_${raw.timestamp || ""}_${(raw.text || "").slice(0, 24)}`
    );
    const likesCount = safeNum(raw.likesCount);
    const avatarUrl =
      raw.ownerProfilePicUrl || raw.owner?.profile_pic_url || null;
    const text = String(raw.text || "").trim();
    const timestamp = raw.timestamp || null;

    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, {
        id,
        username,
        avatarUrl,
        text,
        likesCount,
        timestamp,
        postShortCode: shortCode,
      });
    } else {
      if (likesCount > existing.likesCount) existing.likesCount = likesCount;
      if (!existing.avatarUrl && avatarUrl) existing.avatarUrl = avatarUrl;
      if (!existing.text && text) existing.text = text;
      if (!existing.timestamp && timestamp) existing.timestamp = timestamp;
      if (!existing.postShortCode && shortCode) existing.postShortCode = shortCode;
    }
  }

  for (const post of posts2026) {
    for (const c of Array.isArray(post.latestComments) ? post.latestComments : []) {
      ingest(c, post.shortCode);
    }
  }
  for (const c of Array.isArray(extraComments) ? extraComments : []) {
    ingest(c, null);
  }

  const comments = [...byId.values()];

  // Aggregate top commenters
  const userStats = new Map();
  for (const c of comments) {
    const key = c.username.toLowerCase();
    const cur = userStats.get(key) || {
      username: c.username,
      avatarUrl: c.avatarUrl,
      count: 0,
      totalLikes: 0,
    };
    cur.count += 1;
    cur.totalLikes += c.likesCount;
    if (!cur.avatarUrl && c.avatarUrl) cur.avatarUrl = c.avatarUrl;
    userStats.set(key, cur);
  }

  const topCommenters = [...userStats.values()]
    .sort((a, b) => b.count - a.count || b.totalLikes - a.totalLikes || a.username.localeCompare(b.username))
    .slice(0, 5)
    .map((u) => ({
      username: u.username,
      profileUrl: `https://www.instagram.com/${u.username}/`,
      avatar: u.avatarUrl
        ? `/wrapped-assets/avatars/${sanitizeUsernameForFile(u.username)}.jpg`
        : null,
      avatarUrl: u.avatarUrl,
      count: u.count,
    }));

  const formatCommentEntry = (c) => {
    const post = c.postShortCode ? postByCode.get(c.postShortCode) : null;
    return {
      id: c.id,
      username: c.username,
      avatar: c.avatarUrl
        ? `/wrapped-assets/avatars/${sanitizeUsernameForFile(c.username)}.jpg`
        : null,
      avatarUrl: c.avatarUrl,
      text: c.text,
      likesCount: c.likesCount,
      timestamp: c.timestamp,
      postShortCode: c.postShortCode,
      postUrl: post?.url || (c.postShortCode ? `https://www.instagram.com/p/${c.postShortCode}/` : null),
      postDate: post?.timestamp ? toBelgradeParts(post.timestamp).dateKey : null,
      postCover: c.postShortCode ? `/wrapped-assets/posts/${c.postShortCode}.jpg` : null,
      postDisplayUrl: post?.displayUrl || null,
    };
  };

  const topCommentCandidates = [...comments]
    .filter((c) => c.text.length > 0)
    .sort((a, b) => b.likesCount - a.likesCount || b.text.length - a.text.length)
    .slice(0, 10)
    .map(formatCommentEntry);

  const formattedComments = comments.map(formatCommentEntry);

  return { comments: formattedComments, topCommenters, topCommentCandidates };
}

export function buildWrappedSummary({
  rawPosts = [],
  extraComments = [],
  config,
  currentFollowers = 0,
  selectedCommentId = null,
}) {
  const year = Number(config.year) || 2026;
  const goalPosts = Number(config.goalPosts) || 300;
  const startFollowers = Number(config.startFollowers) || 0;
  const username = config.username;
  const ownerName = config.ownerName || "Марта";

  const posts2026 = rawPosts
    .filter((p) => p && p.timestamp && toBelgradeParts(p.timestamp).year === year)
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  const postByCode = new Map();
  let martaAvatarUrl = null;
  for (const p of posts2026) {
    if (p.shortCode) postByCode.set(p.shortCode, p);
    if (!martaAvatarUrl && p.ownerProfilePicUrl) {
      martaAvatarUrl = p.ownerProfilePicUrl;
    }
  }

  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let videoDurationSec = 0;
  let videoCountWithDuration = 0;
  let reelsCount = 0;
  let carouselsCount = 0;
  let photosCount = 0;
  let captionWords = 0;
  let captionChars = 0;
  let over10k = 0;
  let over50k = 0;
  let over100k = 0;
  let over1m = 0;
  let longestVideoSec = 0;
  let shortestVideoSec = Infinity;
  let nightPostsCount = 0;

  const byDate = new Map();
  const byMonth = Array(12).fill(0);
  const byWeekday = new Map();
  const locationCounts = new Map();
  const hashtagCounts = new Map();
  const emojiCounts = new Map();

  for (const p of posts2026) {
    const views = postViews(p);
    const likes = postLikes(p);
    const comments = safeNum(p.commentsCount);

    totalViews += views;
    totalLikes += likes;
    totalComments += comments;

    if (views >= 10000) over10k += 1;
    if (views >= 50000) over50k += 1;
    if (views >= 100000) over100k += 1;
    if (views >= 1000000) over1m += 1;

    if (p.type === "Video") reelsCount += 1;
    else if (p.type === "Sidecar") carouselsCount += 1;
    else photosCount += 1;

    const dur = safeNum(p.videoDuration);
    if (dur > 0) {
      videoDurationSec += dur;
      videoCountWithDuration += 1;
      if (dur > longestVideoSec) longestVideoSec = dur;
      if (dur < shortestVideoSec) shortestVideoSec = dur;
    }

    const cap = typeof p.caption === "string" ? p.caption : "";
    if (cap.trim()) {
      captionChars += cap.length;
      captionWords += cap.trim().split(/\s+/).filter(Boolean).length;
      for (const emoji of cap.match(EMOJI_REGEX) || []) {
        emojiCounts.set(emoji, (emojiCounts.get(emoji) || 0) + 1);
      }
    }

    for (const h of Array.isArray(p.hashtags) ? p.hashtags : []) {
      if (typeof h === "string" && h.trim()) {
        const tag = h.trim().toLowerCase();
        hashtagCounts.set(tag, (hashtagCounts.get(tag) || 0) + 1);
      }
    }

    const loc = normalizeLocation(p.locationName);
    if (loc) locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1);

    const bp = toBelgradeParts(p.timestamp);
    byMonth[bp.month - 1] += 1;
    byWeekday.set(bp.weekdayRu, (byWeekday.get(bp.weekdayRu) || 0) + 1);
    if (bp.hour === 23 || bp.hour === 0 || bp.hour === 1) {
      nightPostsCount += 1;
    }

    const dayList = byDate.get(bp.dateKey) || [];
    dayList.push(p);
    byDate.set(bp.dateKey, dayList);
  }

  // Best streak
  const sortedDateKeys = [...byDate.keys()].sort();
  let bestStreakDays = 0;
  let bestStreakStart = null;
  let bestStreakEnd = null;
  let curStreak = 0;
  let curStart = null;
  let prevMs = null;

  for (const dk of sortedDateKeys) {
    const [y, m, d] = dk.split("-").map(Number);
    const ms = Date.UTC(y, m - 1, d);
    if (prevMs !== null && ms - prevMs === 86400000) {
      curStreak += 1;
    } else {
      curStreak = 1;
      curStart = dk;
    }
    if (curStreak > bestStreakDays) {
      bestStreakDays = curStreak;
      bestStreakStart = curStart;
      bestStreakEnd = dk;
    }
    prevMs = ms;
  }

  // Max posts in a single day (tie-break: earliest date with higher views, or earliest date)
  let maxPostsInDay = 0;
  let maxPostsDate = null;
  let maxDayHadMillionReel = false;
  for (const dk of sortedDateKeys) {
    const dayPosts = byDate.get(dk);
    if (dayPosts.length > maxPostsInDay) {
      maxPostsInDay = dayPosts.length;
      maxPostsDate = dk;
      maxDayHadMillionReel = dayPosts.some((p) => postViews(p) >= 1000000);
    }
  }

  // Peak month & weekday
  let peakMonthIndex = 0;
  for (let i = 1; i < byMonth.length; i += 1) {
    if (byMonth[i] > byMonth[peakMonthIndex]) peakMonthIndex = i;
  }
  const topWeekdayEntry = [...byWeekday.entries()].sort((a, b) => b[1] - a[1])[0] || ["Вторник", 0];

  // Hall of Fame (deduplicated)
  const byViews = [...posts2026].sort((a, b) => postViews(b) - postViews(a));
  const byLikes = [...posts2026].sort((a, b) => postLikes(b) - postLikes(a));
  const byComments = [...posts2026].sort((a, b) => safeNum(b.commentsCount) - safeNum(a.commentsCount));

  const topViewsPost = byViews[0] || null;
  const topLikesPost = byLikes[0] || null;
  const topCommentsPost = byComments[0] || null;

  const usedCodes = new Set();
  const absoluteHit = topViewsPost
    ? formatPostCard(topViewsPost, {
        badge:
          topLikesPost && topLikesPost.shortCode === topViewsPost.shortCode
            ? "Абсолютный хит года · #1 по просмотрам и лайкам"
            : "#1 по просмотрам",
      })
    : null;
  if (absoluteHit) usedCodes.add(absoluteHit.shortCode);

  let mostDiscussedPost = topCommentsPost;
  if (mostDiscussedPost && usedCodes.has(mostDiscussedPost.shortCode)) {
    mostDiscussedPost = byComments.find((p) => !usedCodes.has(p.shortCode)) || mostDiscussedPost;
  }
  const mostDiscussedViewsRank = mostDiscussedPost
    ? byViews.findIndex((p) => p.shortCode === mostDiscussedPost.shortCode) + 1
    : 0;
  const mostDiscussed = mostDiscussedPost
    ? formatPostCard(mostDiscussedPost, {
        badge:
          mostDiscussedViewsRank === 2
            ? "#1 по комментариям · #2 по просмотрам"
            : "Самый обсуждаемый ролик · #1 по комментариям",
      })
    : null;
  if (mostDiscussed) usedCodes.add(mostDiscussed.shortCode);

  const runnersUp = [];
  const nextTopViews = byViews.find((p) => !usedCodes.has(p.shortCode));
  if (nextTopViews) {
    usedCodes.add(nextTopViews.shortCode);
    const viewsRank = byViews.findIndex((p) => p.shortCode === nextTopViews.shortCode) + 1;
    runnersUp.push(
      formatPostCard(nextTopViews, { badge: `#${viewsRank} по просмотрам за год` })
    );
  }
  const nextTopComments = byComments.find((p) => !usedCodes.has(p.shortCode));
  if (nextTopComments) {
    usedCodes.add(nextTopComments.shortCode);
    const commentsRank = byComments.findIndex((p) => p.shortCode === nextTopComments.shortCode) + 1;
    runnersUp.push(
      formatPostCard(nextTopComments, { badge: `#${commentsRank} по комментариям за год` })
    );
  } else {
    const nextTopLikes = byLikes.find((p) => !usedCodes.has(p.shortCode));
    if (nextTopLikes) {
      usedCodes.add(nextTopLikes.shortCode);
      const likesRank = byLikes.findIndex((p) => p.shortCode === nextTopLikes.shortCode) + 1;
      runnersUp.push(
        formatPostCard(nextTopLikes, { badge: `#${likesRank} по лайкам за год` })
      );
    }
  }

  const topReelsStrip = byViews.slice(0, 5).map((p) => ({
    shortCode: p.shortCode,
    url: p.url || `https://www.instagram.com/p/${p.shortCode}/`,
    cover: `/wrapped-assets/posts/${p.shortCode}.jpg`,
    views: postViews(p),
  }));

  // Comments & community
  const { comments: allMergedComments, topCommenters, topCommentCandidates } = mergeComments(
    posts2026,
    extraComments,
    username
  );

  let chosenComment = null;
  if (selectedCommentId) {
    chosenComment =
      topCommentCandidates.find((c) => c.id === String(selectedCommentId)) ||
      allMergedComments.find((c) => c.id === String(selectedCommentId)) ||
      null;
    if (!chosenComment) {
      throw new Error(`selectedCommentId "${selectedCommentId}" was not found in merged comments`);
    }
  } else {
    chosenComment = topCommentCandidates[0] || null;
  }

  const publicTopComment = chosenComment
    ? {
        id: chosenComment.id,
        username: chosenComment.username,
        avatar: chosenComment.avatar,
        text: chosenComment.text,
        likesCount: chosenComment.likesCount,
        timestamp: chosenComment.timestamp,
        postShortCode: chosenComment.postShortCode,
        postUrl: chosenComment.postUrl,
        postDate: chosenComment.postDate,
        postCover: chosenComment.postCover,
      }
    : null;

  const publicTopCommenters = topCommenters.map(({ avatarUrl, ...rest }) => rest);

  // Asset manifest for local download
  const postAssetMap = new Map();
  const addPostAsset = (shortCode) => {
    if (!shortCode || postAssetMap.has(shortCode)) return;
    const post = postByCode.get(shortCode);
    if (post?.displayUrl) postAssetMap.set(shortCode, post.displayUrl);
  };
  for (const r of topReelsStrip) addPostAsset(r.shortCode);
  if (absoluteHit) addPostAsset(absoluteHit.shortCode);
  if (mostDiscussed) addPostAsset(mostDiscussed.shortCode);
  for (const r of runnersUp) addPostAsset(r.shortCode);
  if (chosenComment?.postShortCode) addPostAsset(chosenComment.postShortCode);

  const avatarAssetMap = new Map();
  const addAvatarAsset = (uname, url) => {
    if (!uname || !url) return;
    const fileKey = sanitizeUsernameForFile(uname);
    if (!avatarAssetMap.has(fileKey)) {
      avatarAssetMap.set(fileKey, { username: uname, fileName: `${fileKey}.jpg`, url });
    }
  };
  for (const u of topCommenters) addAvatarAsset(u.username, u.avatarUrl);
  if (chosenComment) addAvatarAsset(chosenComment.username, chosenComment.avatarUrl);

  const safeFollowers = safeNum(currentFollowers);
  const followersGrowth = safeFollowers > 0 ? safeFollowers - startFollowers : 0;

  // Count remaining today Reels toward goalPosts so totals, formats, and December sum cleanly to goalPosts (300)
  const remainingToGoal =
    posts2026.length > 0 && posts2026.length < goalPosts && config.assumeGoalCompleted
      ? goalPosts - posts2026.length
      : 0;
  const effectiveTotalPosts = posts2026.length + remainingToGoal;
  const effectiveReelsCount = reelsCount + remainingToGoal;
  if (remainingToGoal > 0) {
    byMonth[11] += remainingToGoal;
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    profile: {
      username,
      ownerName,
      avatar: "/wrapped-assets/marta-avatar.jpg",
      profileUrl: `https://www.instagram.com/${username}/`,
      year,
      goalPosts,
      headlinePosts: goalPosts,
      analyzedPosts: effectiveTotalPosts,
      startFollowers,
      currentFollowers: safeFollowers,
      followersGrowth,
    },
    totals: {
      views: totalViews,
      likes: totalLikes,
      comments: totalComments,
      avgViewsPerReel:
        effectiveReelsCount > 0 ? Math.round(totalViews / effectiveReelsCount) : 0,
      avgLikesPerPost:
        effectiveTotalPosts > 0 ? Math.round(totalLikes / effectiveTotalPosts) : 0,
      videoDurationSec: Math.round(videoDurationSec),
      videoCountWithDuration,
      reelsCount: effectiveReelsCount,
      carouselsCount,
      photosCount,
      captionWords,
      captionChars,
      avgHoursBetweenPosts: Math.round((365 * 24) / goalPosts),
    },
    viral: {
      over10k,
      over50k,
      over100k,
      over1m,
      topReelsStrip,
    },
    records: {
      bestStreakDays,
      bestStreakStart,
      bestStreakEnd,
      maxPostsInDay,
      maxPostsDate,
      maxDayHadMillionReel,
      longestVideoSec: Math.round(longestVideoSec),
      shortestVideoSec:
        shortestVideoSec === Infinity ? 0 : Number(shortestVideoSec.toFixed(1)),
      uniquePostingDays: sortedDateKeys.length,
    },
    rhythm: {
      byMonth,
      peakMonthIndex,
      peakWeekday: topWeekdayEntry[0],
      peakWeekdayCount: topWeekdayEntry[1],
      nightPostsCount,
      peakHourRange: "23:00–02:00",
      topLocations: [...locationCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([loc]) => loc),
      topHashtags: [...hashtagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([tag, count]) => ({ tag, count })),
      topEmojis: [...emojiCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([emoji, count]) => ({ emoji, count })),
    },
    hallOfFame: {
      absoluteHit,
      mostDiscussed,
      runnersUp,
    },
    community: {
      topComment: publicTopComment,
      redactedTopLikes:
        chosenComment &&
        topCommentCandidates[0] &&
        topCommentCandidates[0].id !== chosenComment.id
          ? topCommentCandidates[0].likesCount
          : null,
      topCommenters: publicTopCommenters,
    },
  };

  const assetManifest = {
    martaAvatarUrl,
    posts: [...postAssetMap.entries()].map(([shortCode, url]) => ({
      shortCode,
      fileName: `${shortCode}.jpg`,
      url,
    })),
    avatars: [...avatarAssetMap.values()],
  };

  return {
    summary,
    commentCandidates: topCommentCandidates,
    assetManifest,
  };
}
