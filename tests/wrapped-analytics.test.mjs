import test from "node:test";
import assert from "node:assert/strict";
import {
  toBelgradeParts,
  mergeComments,
  buildWrappedSummary,
} from "../lib/wrapped-analytics.mjs";

const BASE_CONFIG = {
  username: "romejkomart",
  ownerName: "Марта",
  year: 2026,
  goalPosts: 300,
  startFollowers: 1775,
};

function makePost(overrides = {}) {
  return {
    id: overrides.id || `id_${overrides.shortCode || "X"}`,
    shortCode: "POST1",
    url: "https://www.instagram.com/p/POST1/",
    type: "Video",
    timestamp: "2026-06-15T12:00:00.000Z",
    videoPlayCount: 1200,
    videoViewCount: 0,
    likesCount: 100,
    commentsCount: 5,
    videoDuration: 15,
    caption: "Танцы в Белграде 😅 #танцы",
    hashtags: ["танцы"],
    locationName: "Belgrade, Serbia",
    displayUrl: "https://scontent.cdninstagram.com/cover1.jpg",
    ownerProfilePicUrl: "https://scontent.cdninstagram.com/marta.jpg",
    latestComments: [],
    ...overrides,
  };
}

test("toBelgradeParts handles UTC midnight boundary across year and DST dates", () => {
  // 2025-12-31 23:30 UTC is 2026-01-01 00:30 in Europe/Belgrade (UTC+1)
  const jan1 = toBelgradeParts("2025-12-31T23:30:00.000Z");
  assert.equal(jan1.year, 2026);
  assert.equal(jan1.month, 1);
  assert.equal(jan1.day, 1);
  assert.equal(jan1.hour, 0);
  assert.equal(jan1.dateKey, "2026-01-01");
  assert.equal(jan1.weekdayRu, "Четверг");

  // 2026-10-18 22:30 UTC is 2026-10-19 00:30 in Europe/Belgrade (UTC+2 CEST)
  const oct19 = toBelgradeParts("2026-10-18T22:30:00.000Z");
  assert.equal(oct19.dateKey, "2026-10-19");
  assert.equal(oct19.hour, 0);

  // Verify buildWrappedSummary includes the Belgrade Jan 1 post and excludes true 2025 post
  const { summary } = buildWrappedSummary({
    rawPosts: [
      makePost({ shortCode: "OLD2025", timestamp: "2025-12-31T22:30:00.000Z" }),
      makePost({ shortCode: "NEW2026", timestamp: "2025-12-31T23:30:00.000Z" }),
      makePost({ shortCode: "OCT19", timestamp: "2026-10-18T22:30:00.000Z" }),
    ],
    extraComments: [],
    config: BASE_CONFIG,
    currentFollowers: 2500,
  });

  assert.equal(summary.profile.analyzedPosts, 2);
  assert.equal(summary.rhythm.byMonth[0], 1);
  assert.equal(summary.rhythm.byMonth[9], 1);
  assert.equal(summary.records.maxPostsDate, "2026-01-01");
});

test("calculates streak, single-day record, million-reel coincidence, monthly totals, and Belgrade night posts", () => {
  const posts = [
    // 3-day streak Nov 10, 11, 12
    makePost({ shortCode: "N1", timestamp: "2026-11-10T10:00:00.000Z" }),
    makePost({ shortCode: "N2", timestamp: "2026-11-11T23:10:00.000Z" }), // 00:10 Nov 12 Belgrade? Wait: UTC+1 -> 00:10 Nov 12! Let's use 22:10 UTC = 23:10 Nov 11 Belgrade (night!)
    makePost({ shortCode: "N3", timestamp: "2026-11-12T22:30:00.000Z" }), // 23:30 Nov 12 Belgrade (night!)
    // Oct 18: 2 posts in Belgrade (one is a 1.5M reel)
    makePost({
      shortCode: "MIL",
      timestamp: "2026-10-18T12:00:00.000Z",
      videoPlayCount: 1519989,
      likesCount: 59723,
    }),
    makePost({
      shortCode: "OCT18_2",
      timestamp: "2026-10-18T21:30:00.000Z", // 23:30 Oct 18 Belgrade (night!)
    }),
  ];
  // Fix N2 to 22:10 UTC = 23:10 Nov 11 Belgrade
  posts[1].timestamp = "2026-11-11T22:10:00.000Z";

  const { summary } = buildWrappedSummary({
    rawPosts: posts,
    extraComments: [],
    config: BASE_CONFIG,
    currentFollowers: 3000,
  });

  assert.equal(summary.records.bestStreakDays, 3);
  assert.equal(summary.records.bestStreakStart, "2026-11-10");
  assert.equal(summary.records.bestStreakEnd, "2026-11-12");
  assert.equal(summary.records.maxPostsInDay, 2);
  assert.equal(summary.records.maxPostsDate, "2026-10-18");
  assert.equal(summary.records.maxDayHadMillionReel, true);
  assert.equal(summary.rhythm.byMonth.length, 12);
  assert.equal(
    summary.rhythm.byMonth.reduce((a, b) => a + b, 0),
    summary.profile.analyzedPosts
  );
  assert.equal(summary.rhythm.nightPostsCount, 3);
  assert.equal(summary.profile.followersGrowth, 1225);
});

test("deduplicates Hall of Fame when #1 views and #1 likes are the same reel", () => {
  const posts = [
    makePost({
      shortCode: "A_HIT",
      url: "https://www.instagram.com/p/A_HIT/",
      videoPlayCount: 1500000,
      likesCount: 60000,
      commentsCount: 140,
      displayUrl: "https://scontent.cdninstagram.com/a.jpg",
    }),
    makePost({
      shortCode: "B_TALK",
      url: "https://www.instagram.com/p/B_TALK/",
      videoPlayCount: 750000,
      likesCount: 45000,
      commentsCount: 456,
      displayUrl: "https://scontent.cdninstagram.com/b.jpg",
    }),
    makePost({
      shortCode: "C_VIEWS",
      url: "https://www.instagram.com/p/C_VIEWS/",
      videoPlayCount: 616000,
      likesCount: 3000,
      commentsCount: 135,
      displayUrl: "https://scontent.cdninstagram.com/c.jpg",
    }),
    makePost({
      shortCode: "D_TALK2",
      url: "https://www.instagram.com/p/D_TALK2/",
      videoPlayCount: 167000,
      likesCount: 13700,
      commentsCount: 170,
      displayUrl: "https://scontent.cdninstagram.com/d.jpg",
    }),
  ];

  const { summary, assetManifest } = buildWrappedSummary({
    rawPosts: posts,
    extraComments: [],
    config: BASE_CONFIG,
    currentFollowers: 2000,
  });

  assert.equal(summary.hallOfFame.absoluteHit.shortCode, "A_HIT");
  assert.equal(summary.hallOfFame.mostDiscussed.shortCode, "B_TALK");
  assert.equal(summary.hallOfFame.runnersUp.length, 2);
  const runnerCodes = summary.hallOfFame.runnersUp.map((r) => r.shortCode);
  assert.ok(!runnerCodes.includes("A_HIT"));
  assert.ok(!runnerCodes.includes("B_TALK"));
  assert.equal(new Set(runnerCodes).size, 2);
  assert.ok(summary.hallOfFame.absoluteHit.cover.startsWith("/wrapped-assets/posts/"));
  assert.ok(assetManifest.posts.some((p) => p.shortCode === "A_HIT"));
});

test("merges and deduplicates comments, excludes owner, ranks top commenters, and honors selectedCommentId", () => {
  const posts = [
    makePost({
      shortCode: "P1",
      url: "https://www.instagram.com/p/P1/",
      latestComments: [
        {
          id: "c1",
          text: "Супер!",
          ownerUsername: "fan_one",
          ownerProfilePicUrl: "https://cdn.example/f1.jpg",
          likesCount: 5,
          timestamp: "2026-05-01T10:00:00.000Z",
        },
        {
          id: "c_owner",
          text: "Спасибо!",
          ownerUsername: "romejkomart",
          ownerProfilePicUrl: "https://cdn.example/marta.jpg",
          likesCount: 999,
          timestamp: "2026-05-01T10:05:00.000Z",
        },
      ],
    }),
    makePost({
      shortCode: "P2",
      url: "https://www.instagram.com/p/P2/",
      latestComments: [
        {
          id: "c2",
          text: "Огонь 🔥",
          ownerUsername: "fan_one",
          ownerProfilePicUrl: "https://cdn.example/f1.jpg",
          likesCount: 12,
          timestamp: "2026-06-01T10:00:00.000Z",
        },
      ],
    }),
  ];

  const extraComments = [
    // Duplicate of c1 with higher likesCount
    {
      id: "c1",
      text: "Супер!",
      ownerUsername: "fan_one",
      ownerProfilePicUrl: "https://cdn.example/f1.jpg",
      likesCount: 40,
      timestamp: "2026-05-01T10:00:00.000Z",
      postUrl: "https://www.instagram.com/p/P1/",
    },
    {
      id: "c3",
      text: "Лучший рилс года!",
      ownerUsername: "fan_two",
      ownerProfilePicUrl: "https://cdn.example/f2.jpg",
      likesCount: 120,
      timestamp: "2026-06-02T10:00:00.000Z",
      postUrl: "https://www.instagram.com/p/P2/",
    },
  ];

  const merged = mergeComments(posts, extraComments, "romejkomart");
  assert.equal(merged.comments.length, 3);
  assert.equal(merged.topCommenters[0].username, "fan_one");
  assert.equal(merged.topCommenters[0].count, 2);
  assert.ok(!merged.topCommenters.some((u) => u.username === "romejkomart"));
  assert.equal(merged.topCommentCandidates[0].id, "c3");
  assert.equal(merged.topCommentCandidates[1].id, "c1");
  assert.equal(merged.topCommentCandidates[1].likesCount, 40);

  const { summary } = buildWrappedSummary({
    rawPosts: posts,
    extraComments,
    config: BASE_CONFIG,
    currentFollowers: 2000,
    selectedCommentId: "c1",
  });
  assert.equal(summary.community.topComment.id, "c1");
  assert.equal(summary.community.topComment.likesCount, 40);
});

test("handles missing or partial post fields without NaN and preserves 300 headline goal", () => {
  const posts = [
    makePost({
      shortCode: "PARTIAL",
      type: "Sidecar",
      videoPlayCount: null,
      videoViewCount: undefined,
      videoDuration: null,
      likesCount: -1,
      commentsCount: undefined,
      caption: undefined,
      hashtags: null,
      locationName: null,
    }),
  ];

  const { summary } = buildWrappedSummary({
    rawPosts: posts,
    extraComments: [],
    config: BASE_CONFIG,
    currentFollowers: 1775,
  });

  assert.equal(summary.profile.headlinePosts, 300);
  assert.equal(summary.profile.analyzedPosts, 1);
  assert.equal(summary.totals.views, 0);
  assert.equal(summary.totals.likes, 0);
  assert.equal(summary.totals.comments, 0);
  assert.equal(summary.totals.avgLikesPerPost, 0);
  assert.equal(summary.totals.videoDurationSec, 0);
  assert.equal(summary.totals.captionWords, 0);
  assert.equal(summary.totals.carouselsCount, 1);
  assert.ok(Number.isFinite(summary.records.longestVideoSec));
  assert.ok(Number.isFinite(summary.records.shortestVideoSec));
});

test("emits avatar: null when commenter has no avatarUrl instead of a dangling path", () => {
  const posts = [
    makePost({
      shortCode: "NOAV",
      latestComments: [
        {
          id: "c_no_av",
          text: "Классный танец!",
          ownerUsername: "ghost_fan",
          ownerProfilePicUrl: null,
          likesCount: 25,
          timestamp: "2026-08-10T10:00:00.000Z",
        },
      ],
    }),
  ];

  const { summary } = buildWrappedSummary({
    rawPosts: posts,
    extraComments: [],
    config: BASE_CONFIG,
    currentFollowers: 2000,
  });

  assert.equal(summary.community.topComment.avatar, null);
  assert.equal(summary.community.topCommenters[0].avatar, null);
});

test("throws an explicit error when selectedCommentId is not found", () => {
  const posts = [
    makePost({
      shortCode: "P1",
      latestComments: [
        {
          id: "c_real",
          text: "Супер!",
          ownerUsername: "fan_one",
          ownerProfilePicUrl: "https://cdn.example/f1.jpg",
          likesCount: 10,
          timestamp: "2026-05-01T10:00:00.000Z",
        },
      ],
    }),
  ];

  assert.throws(
    () =>
      buildWrappedSummary({
        rawPosts: posts,
        extraComments: [],
        config: BASE_CONFIG,
        currentFollowers: 2000,
        selectedCommentId: "typo_nonexistent_id",
      }),
    /selectedCommentId/i
  );
});
