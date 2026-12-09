package com.challenge.tracker.metrics;

public record Metrics(
        int year,
        int currentPosts,
        int currentFollowers,
        int followersGrowth,
        int postedThisYear,
        int remainingPosts,
        int daysElapsedInclusive,
        int daysRemainingInclusive,
        double currentAvgPostsPerDay,
        double requiredAvgPostsPerDay,
        double progressPercent,
        boolean challengeYearFinished,
        String motivation,
        String lastUpdatedAt
) {
}
