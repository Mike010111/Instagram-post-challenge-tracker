package com.challenge.tracker.web;

import com.challenge.tracker.metrics.MetricsService;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class StatsController {

    private final MetricsService metricsService;

    public StatsController(MetricsService metricsService) {
        this.metricsService = metricsService;
    }

    @GetMapping("/check-secret")
    public ResponseEntity<?> checkSecret(@RequestParam(required = false) String secret) {
        if (!metricsService.isAdminSecret(secret)) {
            return forbidden();
        }
        return ResponseEntity.ok(Map.of("valid", true));
    }

    // force принимается строкой: обновление включает только точное значение "true", а не "1" или "yes"
    @GetMapping("/instagram-stats")
    public ResponseEntity<?> instagramStats(@RequestParam(required = false) String force,
                                            @RequestParam(required = false) String secret) {
        if (!"true".equals(force)) {
            return ResponseEntity.ok(metricsService.getStats());
        }
        if (!metricsService.isAdminSecret(secret)) {
            return forbidden();
        }
        return ResponseEntity.ok(metricsService.forceUpdate());
    }

    private static ResponseEntity<ErrorResponse> forbidden() {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(ErrorResponse.of("Неверное секретное слово"));
    }
}
