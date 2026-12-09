package com.challenge.tracker.cache;

import com.challenge.tracker.metrics.Metrics;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

// Два уровня кэша: память процесса и Upstash Redis, который переживает "засыпание" инстанса на Render
@Component
public class MetricsCache {

    private static final Logger log = LoggerFactory.getLogger(MetricsCache.class);

    private static final String REDIS_KEY = "instagram_metrics_cache";
    private static final long REDIS_TTL_SECONDS = Duration.ofHours(24).toSeconds();
    private static final Duration LOCAL_TTL = Duration.ofHours(1);

    private final UpstashRedisClient redis;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    private volatile LocalEntry local;

    public MetricsCache(UpstashRedisClient redis, JsonMapper jsonMapper, Clock clock) {
        this.redis = redis;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    public Metrics get() {
        LocalEntry entry = local;
        if (entry != null && Duration.between(entry.cachedAt(), clock.instant()).compareTo(LOCAL_TTL) < 0) {
            log.info("Отдача из локального кэша");
            return entry.metrics();
        }

        log.info("Локальный кэш пуст/устарел, пробую Redis...");
        Metrics fromRedis = loadFromRedis();
        if (fromRedis != null) {
            local = new LocalEntry(fromRedis, clock.instant());
            log.info("Данные загружены из Redis в локальный кэш");
        }
        return fromRedis;
    }

    public void put(Metrics metrics) {
        local = new LocalEntry(metrics, clock.instant());
        saveToRedis(metrics);
    }

    private Metrics loadFromRedis() {
        try {
            String json = redis.get(REDIS_KEY);
            return json == null ? null : jsonMapper.readValue(json, Metrics.class);
        } catch (RuntimeException e) {
            log.error("Redis get error: {}", e.getMessage());
            return null;
        }
    }

    private void saveToRedis(Metrics metrics) {
        try {
            redis.set(REDIS_KEY, jsonMapper.writeValueAsString(metrics), REDIS_TTL_SECONDS);
            log.info("Redis: кэш сохранён");
        } catch (RuntimeException e) {
            log.error("Redis set error: {}", e.getMessage());
        }
    }

    private record LocalEntry(Metrics metrics, Instant cachedAt) {
    }
}
