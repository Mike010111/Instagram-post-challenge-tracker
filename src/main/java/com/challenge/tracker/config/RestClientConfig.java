package com.challenge.tracker.config;

import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration
@EnableConfigurationProperties(AppProperties.class)
public class RestClientConfig {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(10);

    // Apify держит синхронный запуск актора открытым до 300 секунд, поэтому ждём чуть дольше
    private static final Duration APIFY_READ_TIMEOUT = Duration.ofSeconds(310);
    private static final Duration UPSTASH_READ_TIMEOUT = Duration.ofSeconds(5);

    @Bean
    public RestClient apifyRestClient(AppProperties properties) {
        return RestClient.builder()
                .baseUrl("https://api.apify.com/v2")
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + properties.apifyApiToken())
                .requestFactory(requestFactory(APIFY_READ_TIMEOUT))
                .build();
    }

    @Bean
    public RestClient upstashRestClient(AppProperties properties) {
        return RestClient.builder()
                .baseUrl(properties.upstashRedisRestUrl())
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + properties.upstashRedisRestToken())
                .requestFactory(requestFactory(UPSTASH_READ_TIMEOUT))
                .build();
    }

    private static JdkClientHttpRequestFactory requestFactory(Duration readTimeout) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(CONNECT_TIMEOUT)
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(readTimeout);
        return factory;
    }
}
