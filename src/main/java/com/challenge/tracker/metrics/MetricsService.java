package com.challenge.tracker.metrics;

import com.challenge.tracker.cache.MetricsCache;
import com.challenge.tracker.cache.UpstashRedisClient;
import com.challenge.tracker.config.AppProperties;
import com.challenge.tracker.instagram.ApifyClient;
import com.challenge.tracker.instagram.InstagramStats;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicReference;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class MetricsService {

    private static final Logger log = LoggerFactory.getLogger(MetricsService.class);

    private static final Duration UPDATE_INTERVAL = Duration.ofHours(24);
    private static final long FORCED_COUNTER_TTL_SECONDS = Duration.ofDays(1).toSeconds();

    private final ApifyClient apifyClient;
    private final MetricsCalculator calculator;
    private final MetricsCache cache;
    private final UpstashRedisClient redis;
    private final AppProperties properties;
    private final Clock clock;

    // Пока идёт обновление, остальные запросы ждут его результат, а не дёргают Apify повторно
    private final AtomicReference<CompletableFuture<Metrics>> activeUpdate = new AtomicReference<>();

    public MetricsService(ApifyClient apifyClient, MetricsCalculator calculator, MetricsCache cache,
                          UpstashRedisClient redis, AppProperties properties, Clock clock) {
        this.apifyClient = apifyClient;
        this.calculator = calculator;
        this.cache = cache;
        this.redis = redis;
        this.properties = properties;
        this.clock = clock;
    }

    public boolean isAdminSecret(String secret) {
        if (secret == null) {
            return false;
        }
        return MessageDigest.isEqual(
                secret.getBytes(StandardCharsets.UTF_8),
                properties.adminSecret().getBytes(StandardCharsets.UTF_8));
    }

    public Metrics getStats() {
        Metrics cached = cache.get();

        if (cached != null) {
            if (!isOutdated(cached)) {
                return cached;
            }
            log.info("Данные устарели, жду новых...");
            try {
                return updateAndWait();
            } catch (RuntimeException e) {
                log.info("Не удалось обновить, отдаю старые данные");
                return cached;
            }
        }

        log.info("Кэш отсутствует, ожидаю первую загрузку данных...");
        try {
            return updateAndWait();
        } catch (RuntimeException e) {
            throw new InitialLoadException(e);
        }
    }

    public Metrics forceUpdate() {
        if (!isWithinForcedLimit()) {
            throw new ForcedUpdateLimitException(properties.maxForcedUpdates());
        }
        log.info("Принудительное обновление: запрос к Apify...");
        return updateAndWait();
    }

    private boolean isOutdated(Metrics metrics) {
        Instant updatedAt = Instant.parse(metrics.lastUpdatedAt());
        return Duration.between(updatedAt, clock.instant()).compareTo(UPDATE_INTERVAL) > 0;
    }

    private boolean isWithinForcedLimit() {
        String key = "forced_updates_" + LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        try {
            long count = redis.incr(key);
            redis.expire(key, FORCED_COUNTER_TTL_SECONDS);
            return count <= properties.maxForcedUpdates();
        } catch (RuntimeException e) {
            // Если Redis недоступен для проверки лимита, не блокируем администратора
            log.error("Redis limit error: {}", e.getMessage());
            return true;
        }
    }

    private Metrics updateAndWait() {
        CompletableFuture<Metrics> update = new CompletableFuture<>();
        CompletableFuture<Metrics> running = activeUpdate.compareAndExchange(null, update);
        if (running != null) {
            return await(running);
        }

        log.info("Запуск обновления Apify...");
        try {
            InstagramStats stats = apifyClient.fetchStats();
            Metrics metrics = calculator.build(stats.posts(), stats.followers());
            cache.put(metrics);
            log.info("Обновление успешно завершено.");
            update.complete(metrics);
            return metrics;
        } catch (RuntimeException e) {
            log.error("Ошибка при обновлении: {}", e.getMessage());
            update.completeExceptionally(e);
            throw e;
        } finally {
            activeUpdate.set(null);
        }
    }

    private static Metrics await(CompletableFuture<Metrics> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            if (e.getCause() instanceof RuntimeException cause) {
                throw cause;
            }
            throw e;
        }
    }
}
