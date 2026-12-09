package com.challenge.tracker.metrics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.challenge.tracker.cache.MetricsCache;
import com.challenge.tracker.cache.UpstashRedisClient;
import com.challenge.tracker.config.AppProperties;
import com.challenge.tracker.instagram.ApifyClient;
import com.challenge.tracker.instagram.InstagramStats;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.Test;

class MetricsServiceTest {

    private static final Metrics METRICS = new Metrics(2026, 160, 1250, 250, 60, 240, 60, 306,
            1.0, 0.78, 20.0, false, "Реалистичный темп — держи регулярность.", "2026-03-01T10:00:00.000Z");

    private final ApifyClient apifyClient = mock(ApifyClient.class);
    private final MetricsCalculator calculator = mock(MetricsCalculator.class);
    private final MetricsCache cache = mock(MetricsCache.class);
    private final UpstashRedisClient redis = mock(UpstashRedisClient.class);
    private final AppProperties properties = new AppProperties("secret", "apify-token", "https://redis.example",
            "redis-token", "username", 2026, 100, 1000, 300, "Марта", 15,
            List.of("http://localhost:5500"), "");

    private final MetricsService service =
            new MetricsService(apifyClient, calculator, cache, redis, properties, Clock.systemUTC());

    @Test
    void concurrentRequestsShareSingleApifyCall() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        when(apifyClient.fetchStats()).thenAnswer(invocation -> {
            release.await();
            return new InstagramStats(160, 1250);
        });
        when(calculator.build(160, 1250)).thenReturn(METRICS);

        ConcurrentLinkedQueue<Metrics> results = new ConcurrentLinkedQueue<>();
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            threads.add(Thread.ofPlatform().start(() -> results.add(service.getStats())));
        }

        // Ждём, пока все потоки встанут: один внутри Apify, остальные на ожидании его результата
        await().atMost(Duration.ofSeconds(5))
                .until(() -> threads.stream().allMatch(thread -> thread.getState() == Thread.State.WAITING));
        release.countDown();
        for (Thread thread : threads) {
            thread.join(5000);
        }

        verify(apifyClient, times(1)).fetchStats();
        assertThat(results).hasSize(10).containsOnly(METRICS);
    }

    @Test
    void comparesAdminSecret() {
        assertThat(service.isAdminSecret("secret")).isTrue();
        assertThat(service.isAdminSecret("wrong")).isFalse();
        assertThat(service.isAdminSecret(null)).isFalse();
    }
}
