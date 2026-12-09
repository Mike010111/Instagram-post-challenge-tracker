package com.challenge.tracker.metrics;

public class InitialLoadException extends RuntimeException {

    public InitialLoadException(Throwable cause) {
        super(cause.getMessage(), cause);
    }
}
