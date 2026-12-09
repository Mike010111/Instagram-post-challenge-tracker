package com.challenge.tracker.metrics;

import com.challenge.tracker.config.AppProperties;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.Year;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import org.springframework.stereotype.Component;

@Component
public class MetricsCalculator {

    private static final ZoneId BELGRADE = ZoneId.of("Europe/Belgrade");

    // Тот же формат, что у toISOString() в JS: всегда миллисекунды и Z на конце
    private static final DateTimeFormatter ISO_UTC =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private final AppProperties properties;
    private final Clock clock;
    private final int year;

    public MetricsCalculator(AppProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        this.year = properties.challengeYear() != null ? properties.challengeYear() : Year.now(clock).getValue();
    }

    public Metrics build(int currentPosts, int currentFollowers) {
        LocalDate today = LocalDate.now(clock.withZone(BELGRADE));

        int postedThisYear = Math.max(0, currentPosts - properties.startOfYearPosts());
        int followersGrowth = currentFollowers - properties.startOfYearFollowers();
        int remainingPosts = Math.max(0, properties.yearGoalPosts() - postedThisYear);
        DayMetrics days = dayMetrics(today);

        double currentAverage = days.elapsed() > 0 ? (double) postedThisYear / days.elapsed() : 0;
        double requiredAverage = days.remaining() > 0 ? (double) remainingPosts / days.remaining() : 0;
        double progressPercent = Math.min(100, (double) postedThisYear / properties.yearGoalPosts() * 100);

        return new Metrics(
                year,
                currentPosts,
                currentFollowers,
                followersGrowth,
                postedThisYear,
                remainingPosts,
                days.elapsed(),
                days.remaining(),
                round(currentAverage, 2),
                round(requiredAverage, 2),
                round(progressPercent, 1),
                days.finished(),
                motivationalComment(progressPercent, remainingPosts, requiredAverage, days.finished()),
                ISO_UTC.format(clock.instant())
        );
    }

    private DayMetrics dayMetrics(LocalDate today) {
        int totalDays = Year.of(year).length();

        if (today.getYear() < year) {
            return new DayMetrics(0, totalDays, false);
        }
        if (today.getYear() > year) {
            return new DayMetrics(totalDays, 0, true);
        }

        int elapsed = today.getDayOfYear();
        return new DayMetrics(elapsed, totalDays - elapsed + 1, false);
    }

    private String motivationalComment(double progressPercent, int remainingPosts,
                                       double requiredAverage, boolean challengeYearFinished) {
        if (remainingPosts <= 0) {
            return "Никто не сомневался в твоём успехе. " + properties.ownerName() + ", отличная работа!";
        }
        if (challengeYearFinished) {
            return "Отличная проделанная работа. Дальше только больше!";
        }
        if (progressPercent >= 80) {
            return "Финишная прямая: осталось совсем немного.";
        }
        if (requiredAverage <= 1) {
            return "Реалистичный темп — держи регулярность.";
        }
        if (requiredAverage <= 2) {
            return "Хороший вызов: стабильность важнее рывков.";
        }
        return "Темп высокий — планируй контент заранее, чтобы не перегореть.";
    }

    // new BigDecimal(double) берёт точное двоичное значение — так округление совпадает с toFixed() в JS
    private static double round(double value, int scale) {
        return new BigDecimal(value).setScale(scale, RoundingMode.HALF_UP).doubleValue();
    }

    private record DayMetrics(int elapsed, int remaining, boolean finished) {
    }
}
