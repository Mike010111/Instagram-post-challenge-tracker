package com.challenge.tracker.web;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.challenge.tracker.config.AppProperties;
import com.challenge.tracker.metrics.ForcedUpdateLimitException;
import com.challenge.tracker.metrics.InitialLoadException;
import com.challenge.tracker.metrics.Metrics;
import com.challenge.tracker.metrics.MetricsService;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(StatsController.class)
@Import(StatsControllerTest.TestConfig.class)
class StatsControllerTest {

    private static final String FRONTEND_ORIGIN = "https://username.github.io";

    private static final Metrics METRICS = new Metrics(2026, 160, 1250, 250, 60, 240, 60, 306,
            1.0, 0.78, 20.0, false, "Реалистичный темп — держи регулярность.", "2026-03-01T10:00:00.000Z");

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private MetricsService metricsService;

    @Test
    void checkSecretReturnsValidForCorrectSecret() throws Exception {
        when(metricsService.isAdminSecret("right")).thenReturn(true);

        mockMvc.perform(get("/api/check-secret").param("secret", "right"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"valid\": true}", true));
    }

    @Test
    void checkSecretReturnsForbiddenForWrongSecret() throws Exception {
        mockMvc.perform(get("/api/check-secret").param("secret", "wrong"))
                .andExpect(status().isForbidden())
                .andExpect(content().json("{\"error\": \"Неверное секретное слово\"}", true));
    }

    @Test
    void forcedUpdateWithWrongSecretIsForbidden() throws Exception {
        mockMvc.perform(get("/api/instagram-stats").param("force", "true").param("secret", "wrong"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error").value("Неверное секретное слово"));

        verify(metricsService, never()).forceUpdate();
    }

    @Test
    void returnsMetricsInOriginalFormat() throws Exception {
        when(metricsService.getStats()).thenReturn(METRICS);

        mockMvc.perform(get("/api/instagram-stats"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.year").value(2026))
                .andExpect(jsonPath("$.currentPosts").value(160))
                .andExpect(jsonPath("$.currentFollowers").value(1250))
                .andExpect(jsonPath("$.followersGrowth").value(250))
                .andExpect(jsonPath("$.postedThisYear").value(60))
                .andExpect(jsonPath("$.remainingPosts").value(240))
                .andExpect(jsonPath("$.daysElapsedInclusive").value(60))
                .andExpect(jsonPath("$.daysRemainingInclusive").value(306))
                .andExpect(jsonPath("$.currentAvgPostsPerDay").value(1.0))
                .andExpect(jsonPath("$.requiredAvgPostsPerDay").value(0.78))
                .andExpect(jsonPath("$.progressPercent").value(20.0))
                .andExpect(jsonPath("$.challengeYearFinished").value(false))
                .andExpect(jsonPath("$.motivation").value("Реалистичный темп — держи регулярность."))
                .andExpect(jsonPath("$.lastUpdatedAt").value("2026-03-01T10:00:00.000Z"));
    }

    @Test
    void forcedUpdateWithCorrectSecretReturnsFreshMetrics() throws Exception {
        when(metricsService.isAdminSecret("right")).thenReturn(true);
        when(metricsService.forceUpdate()).thenReturn(METRICS);

        mockMvc.perform(get("/api/instagram-stats").param("force", "true").param("secret", "right"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentPosts").value(160));
    }

    @Test
    void returnsTooManyRequestsWhenLimitIsExceeded() throws Exception {
        when(metricsService.isAdminSecret("right")).thenReturn(true);
        when(metricsService.forceUpdate()).thenThrow(new ForcedUpdateLimitException(15));

        mockMvc.perform(get("/api/instagram-stats").param("force", "true").param("secret", "right"))
                .andExpect(status().isTooManyRequests())
                .andExpect(content().json("{\"error\": \"Лимит обновлений (15 раз в день) исчерпан.\"}", true));
    }

    @Test
    void returnsBadGatewayWhenFirstLoadFails() throws Exception {
        when(metricsService.getStats()).thenThrow(new InitialLoadException(new IllegalStateException("Apify вернул пустой результат")));

        mockMvc.perform(get("/api/instagram-stats"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").value("Не удалось получить первичные данные Instagram."))
                .andExpect(jsonPath("$.details").value("Apify вернул пустой результат"));
    }

    @Test
    void returnsBadGatewayWhenForcedUpdateFails() throws Exception {
        when(metricsService.isAdminSecret(any())).thenReturn(true);
        when(metricsService.forceUpdate()).thenThrow(new IllegalStateException("timeout"));

        mockMvc.perform(get("/api/instagram-stats").param("force", "true").param("secret", "right"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").value("Не удалось получить данные Instagram."))
                .andExpect(jsonPath("$.details").value("timeout"));
    }

    @Test
    void unknownPathReturnsJsonNotFound() throws Exception {
        mockMvc.perform(get("/some/unknown/page"))
                .andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\": \"Not found\"}", true));
    }

    @Test
    void allowsRequestsFromFrontendOrigin() throws Exception {
        when(metricsService.getStats()).thenReturn(METRICS);

        mockMvc.perform(get("/api/instagram-stats").header(HttpHeaders.ORIGIN, FRONTEND_ORIGIN))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, FRONTEND_ORIGIN));
    }

    @Test
    void rejectsRequestsFromForeignOrigin() throws Exception {
        mockMvc.perform(get("/api/instagram-stats").header(HttpHeaders.ORIGIN, "https://evil.example"))
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN));
    }

    @TestConfiguration
    static class TestConfig {

        @Bean
        AppProperties appProperties() {
            return new AppProperties("secret", "apify-token", "https://redis.example", "redis-token",
                    "username", 2026, 100, 1000, 300, "Марта", 15, List.of(FRONTEND_ORIGIN), "");
        }
    }
}
