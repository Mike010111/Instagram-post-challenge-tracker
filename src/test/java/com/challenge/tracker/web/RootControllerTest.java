package com.challenge.tracker.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.challenge.tracker.config.AppProperties;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class RootControllerTest {

    @Test
    void redirectsToFrontendWhenUrlIsSet() throws Exception {
        mockMvc("https://username.github.io/repo/").perform(get("/"))
                .andExpect(status().isFound())
                .andExpect(header().string(HttpHeaders.LOCATION, "https://username.github.io/repo/"));
    }

    @Test
    void returnsNotFoundWhenUrlIsNotSet() throws Exception {
        mockMvc("").perform(get("/"))
                .andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\": \"Not found\"}", true));
    }

    private static MockMvc mockMvc(String frontendUrl) {
        AppProperties properties = new AppProperties("secret", "apify-token", "https://redis.example",
                "redis-token", "username", 2026, 100, 1000, 300, "Марта", 15,
                List.of("https://username.github.io"), frontendUrl);
        return MockMvcBuilders.standaloneSetup(new RootController(properties)).build();
    }
}
