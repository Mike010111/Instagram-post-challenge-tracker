package com.challenge.tracker.instagram;

import com.challenge.tracker.config.AppProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class ApifyClient {

    private static final String ACTOR_ID = "apify~instagram-profile-scraper";

    private final RestClient restClient;
    private final String username;

    public ApifyClient(@Qualifier("apifyRestClient") RestClient restClient, AppProperties properties) {
        this.restClient = restClient;
        this.username = properties.instagramUsername();
    }

    public InstagramStats fetchStats() {
        List<ProfileItem> items = restClient.post()
                .uri("/acts/{actorId}/run-sync-get-dataset-items", ACTOR_ID)
                .body(Map.of("usernames", List.of(username)))
                .retrieve()
                .body(new ParameterizedTypeReference<>() {
                });

        if (items == null || items.isEmpty()) {
            throw new IllegalStateException("Apify вернул пустой результат");
        }

        ProfileItem profile = items.getFirst();
        if (profile.postsCount() == null || profile.followersCount() == null) {
            throw new IllegalStateException("Apify не вернул количество постов или подписчиков");
        }
        return new InstagramStats(profile.postsCount(), profile.followersCount());
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record ProfileItem(Integer postsCount, Integer followersCount) {
    }
}
