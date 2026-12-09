package com.challenge.tracker.cache;

import java.util.List;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

// Upstash принимает Redis-команду как JSON-массив в теле POST-запроса
@Component
public class UpstashRedisClient {

    private final RestClient restClient;

    public UpstashRedisClient(@Qualifier("upstashRestClient") RestClient restClient) {
        this.restClient = restClient;
    }

    public String get(String key) {
        JsonNode result = execute("GET", key);
        return result.isNull() ? null : result.asString();
    }

    public void set(String key, String value, long ttlSeconds) {
        execute("SET", key, value, "EX", String.valueOf(ttlSeconds));
    }

    public long incr(String key) {
        return execute("INCR", key).asLong();
    }

    public void expire(String key, long ttlSeconds) {
        execute("EXPIRE", key, String.valueOf(ttlSeconds));
    }

    private JsonNode execute(String... command) {
        JsonNode response = restClient.post()
                .uri("/")
                .body(List.of(command))
                .retrieve()
                .body(JsonNode.class);

        if (response == null) {
            throw new IllegalStateException("Upstash вернул пустой ответ");
        }
        if (response.hasNonNull("error")) {
            throw new IllegalStateException("Upstash: " + response.get("error").asString());
        }
        return response.path("result");
    }
}
