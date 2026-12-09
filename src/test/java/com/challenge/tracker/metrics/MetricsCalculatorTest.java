package com.challenge.tracker.metrics;

import static org.assertj.core.api.Assertions.assertThat;

import com.challenge.tracker.config.AppProperties;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;

class MetricsCalculatorTest {

    private static final int START_POSTS = 100;
    private static final int START_FOLLOWERS = 1000;
    private static final int GOAL = 300;

    @Test
    void calculatesMetricsForRegularDay() {
        Metrics metrics = calculator(2026, "2026-03-01T10:00:00Z").build(160, 1250);

        assertThat(metrics.year()).isEqualTo(2026);
        assertThat(metrics.currentPosts()).isEqualTo(160);
        assertThat(metrics.currentFollowers()).isEqualTo(1250);
        assertThat(metrics.postedThisYear()).isEqualTo(60);
        assertThat(metrics.followersGrowth()).isEqualTo(250);
        assertThat(metrics.remainingPosts()).isEqualTo(240);
        assertThat(metrics.daysElapsedInclusive()).isEqualTo(60);
        assertThat(metrics.daysRemainingInclusive()).isEqualTo(306);
        assertThat(metrics.currentAvgPostsPerDay()).isEqualTo(1.0);
        assertThat(metrics.requiredAvgPostsPerDay()).isEqualTo(0.78);
        assertThat(metrics.progressPercent()).isEqualTo(20.0);
        assertThat(metrics.challengeYearFinished()).isFalse();
        assertThat(metrics.motivation()).isEqualTo("Реалистичный темп — держи регулярность.");
        assertThat(metrics.lastUpdatedAt()).isEqualTo("2026-03-01T10:00:00.000Z");
    }

    @Test
    void usesBelgradeDateOnFirstOfJanuary() {
        // В UTC ещё 31 декабря, а в Белграде уже 1 января
        Metrics metrics = calculator(2026, "2025-12-31T23:30:00Z").build(101, 1000);

        assertThat(metrics.daysElapsedInclusive()).isEqualTo(1);
        assertThat(metrics.daysRemainingInclusive()).isEqualTo(365);
        assertThat(metrics.currentAvgPostsPerDay()).isEqualTo(1.0);
        assertThat(metrics.challengeYearFinished()).isFalse();
        assertThat(metrics.lastUpdatedAt()).isEqualTo("2025-12-31T23:30:00.000Z");
    }

    @Test
    void countsLastDayOfYearAsRemaining() {
        Metrics metrics = calculator(2026, "2026-12-31T12:00:00Z").build(390, 1000);

        assertThat(metrics.daysElapsedInclusive()).isEqualTo(365);
        assertThat(metrics.daysRemainingInclusive()).isEqualTo(1);
        assertThat(metrics.requiredAvgPostsPerDay()).isEqualTo(10.0);
        assertThat(metrics.challengeYearFinished()).isFalse();
        assertThat(metrics.motivation()).isEqualTo("Финишная прямая: осталось совсем немного.");
    }

    @Test
    void usesFullLengthOfLeapYear() {
        Metrics lastDay = calculator(2028, "2028-12-31T12:00:00Z").build(START_POSTS, 1000);
        Metrics beforeYear = calculator(2028, "2027-06-01T12:00:00Z").build(START_POSTS, 1000);

        assertThat(lastDay.daysElapsedInclusive()).isEqualTo(366);
        assertThat(lastDay.daysRemainingInclusive()).isEqualTo(1);
        assertThat(beforeYear.daysRemainingInclusive()).isEqualTo(366);
    }

    @Test
    void handlesDateBeforeChallengeYear() {
        Metrics metrics = calculator(2026, "2025-06-01T12:00:00Z").build(START_POSTS, 1000);

        assertThat(metrics.daysElapsedInclusive()).isZero();
        assertThat(metrics.daysRemainingInclusive()).isEqualTo(365);
        assertThat(metrics.currentAvgPostsPerDay()).isZero();
        assertThat(metrics.requiredAvgPostsPerDay()).isEqualTo(0.82);
        assertThat(metrics.challengeYearFinished()).isFalse();
    }

    @Test
    void handlesDateAfterChallengeYear() {
        // В UTC ещё 2026 год, а в Белграде уже наступил 2027
        Metrics metrics = calculator(2026, "2026-12-31T23:30:00Z").build(250, 1000);

        assertThat(metrics.daysElapsedInclusive()).isEqualTo(365);
        assertThat(metrics.daysRemainingInclusive()).isZero();
        assertThat(metrics.requiredAvgPostsPerDay()).isZero();
        assertThat(metrics.challengeYearFinished()).isTrue();
        assertThat(metrics.motivation()).isEqualTo("Отличная проделанная работа. Дальше только больше!");
    }

    @Test
    void congratulatesWhenGoalIsReached() {
        Metrics metrics = calculator(2026, "2026-10-01T12:00:00Z").build(450, 1000);

        assertThat(metrics.postedThisYear()).isEqualTo(350);
        assertThat(metrics.remainingPosts()).isZero();
        assertThat(metrics.progressPercent()).isEqualTo(100.0);
        assertThat(metrics.requiredAvgPostsPerDay()).isZero();
        assertThat(metrics.motivation()).isEqualTo("Никто не сомневался в твоём успехе. Марта, отличная работа!");
    }

    @Test
    void choosesMotivationByRequiredPace() {
        MetricsCalculator calculator = calculator(2026, "2026-11-01T12:00:00Z");

        assertThat(calculator.build(START_POSTS + 200, 1000).motivation())
                .isEqualTo("Хороший вызов: стабильность важнее рывков.");
        assertThat(calculator.build(START_POSTS + 60, 1000).motivation())
                .isEqualTo("Темп высокий — планируй контент заранее, чтобы не перегореть.");
    }

    @Test
    void roundsLikeToFixed() {
        Metrics metrics = calculator(2026, "2026-01-03T12:00:00Z").build(START_POSTS + 1, 1000);

        assertThat(metrics.currentAvgPostsPerDay()).isEqualTo(0.33);
        assertThat(metrics.progressPercent()).isEqualTo(0.3);
    }

    @Test
    void usesCurrentYearWhenChallengeYearIsNotSet() {
        Metrics metrics = calculator(null, "2027-05-10T12:00:00Z").build(START_POSTS, 1000);

        assertThat(metrics.year()).isEqualTo(2027);
    }

    private static MetricsCalculator calculator(Integer year, String now) {
        AppProperties properties = new AppProperties("secret", "apify-token", "https://redis.example",
                "redis-token", "username", year, START_POSTS, START_FOLLOWERS, GOAL, "Марта", 15,
                List.of("http://localhost:5500"), "");
        Clock clock = Clock.fixed(Instant.parse(now), ZoneOffset.UTC);
        return new MetricsCalculator(properties, clock);
    }
}
