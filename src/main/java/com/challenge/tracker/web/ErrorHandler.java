package com.challenge.tracker.web;

import com.challenge.tracker.metrics.ForcedUpdateLimitException;
import com.challenge.tracker.metrics.InitialLoadException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

// Ограничен StatsController, чтобы общий обработчик не перехватывал 404 от статики
@RestControllerAdvice(assignableTypes = StatsController.class)
public class ErrorHandler {

    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    @ExceptionHandler(ForcedUpdateLimitException.class)
    public ResponseEntity<ErrorResponse> handleLimit(ForcedUpdateLimitException e) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(ErrorResponse.of(e.getMessage()));
    }

    @ExceptionHandler(InitialLoadException.class)
    public ResponseEntity<ErrorResponse> handleInitialLoad(InitialLoadException e) {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(new ErrorResponse("Не удалось получить первичные данные Instagram.", e.getMessage()));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleOther(Exception e) {
        log.error("Ошибка API: {}", e.getMessage());
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(new ErrorResponse("Не удалось получить данные Instagram.", e.getMessage()));
    }
}
