package com.challenge.tracker.metrics;

public class ForcedUpdateLimitException extends RuntimeException {

    public ForcedUpdateLimitException(int limit) {
        super("Лимит обновлений (" + limit + " раз в день) исчерпан.");
    }
}
