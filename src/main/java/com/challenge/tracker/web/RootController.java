package com.challenge.tracker.web;

import com.challenge.tracker.config.AppProperties;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

// Старая ссылка на Render ведёт на сайт, который теперь живёт на GitHub Pages
@RestController
public class RootController {

    private final AppProperties properties;

    public RootController(AppProperties properties) {
        this.properties = properties;
    }

    @GetMapping("/")
    public ResponseEntity<?> root() {
        if (!StringUtils.hasText(properties.frontendUrl())) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ErrorResponse.of("Not found"));
        }
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(properties.frontendUrl())).build();
    }
}
