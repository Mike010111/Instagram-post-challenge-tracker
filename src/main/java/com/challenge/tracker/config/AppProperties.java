package com.challenge.tracker.config;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

// Секретов без значений по умолчанию намеренно нет: без них приложение не должно подниматься
@Validated
@ConfigurationProperties(prefix = "app")
public record AppProperties(
        @NotBlank(message = "Не задана переменная окружения ADMIN_SECRET_NAME")
        String adminSecret,

        @NotBlank(message = "Не задана переменная окружения APIFY_API_TOKEN")
        String apifyApiToken,

        @NotBlank(message = "Не задана переменная окружения UPSTASH_REDIS_REST_URL")
        String upstashRedisRestUrl,

        @NotBlank(message = "Не задана переменная окружения UPSTASH_REDIS_REST_TOKEN")
        String upstashRedisRestToken,

        @NotBlank(message = "Не задана переменная окружения INSTAGRAM_USERNAME")
        String instagramUsername,

        // Если год не задан, берётся текущий
        Integer challengeYear,

        @PositiveOrZero int startOfYearPosts,
        @PositiveOrZero int startOfYearFollowers,
        @Positive int yearGoalPosts,
        @NotBlank String ownerName,
        @Positive int maxForcedUpdates,

        // Браузер присылает в Origin только схему и хост, поэтому путь к репозиторию здесь не нужен
        @NotEmpty(message = "Не задана переменная окружения FRONTEND_ORIGINS")
        List<@Pattern(regexp = "https?://[^/\\s]+",
                message = "FRONTEND_ORIGINS: origin указывается без пути, например https://username.github.io")
                String> frontendOrigins,

        // Необязательная: пустое значение означает, что редиректа с корня нет
        @Pattern(regexp = "(https?://\\S+)?", message = "FRONTEND_URL должен быть полным адресом сайта")
        String frontendUrl
) {
}
