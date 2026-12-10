package mage.server.game;

import mage.game.ArchmageLobbySignal;
import org.junit.jupiter.api.Test;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Archmage: a tournament round waits for its matches with {@link ArchmageLobbySignal#awaitUntil}, woken by changes
 * as well as checking every second (upstream's timer, for a match that ended without a change).
 */
class ArchmageLobbySignalTest {

    @Test
    void returnsAtOnceWhenAlreadyDone() throws Exception {
        ArchmageLobbySignal.awaitUntil(() -> true);
    }

    @Test
    void returnsWithoutAChangeWithinASecondOrSo() throws Exception {
        AtomicInteger checks = new AtomicInteger();
        CompletableFuture<Void> waiting = await(() -> checks.incrementAndGet() >= 2);
        waiting.get(3, TimeUnit.SECONDS); // the second check comes on its own
    }

    @Test
    void aChangeChecksAgainAtOnce() throws Exception {
        AtomicBoolean done = new AtomicBoolean();
        CompletableFuture<Void> waiting = await(done::get);
        assertThatThrownBy(() -> waiting.get(200, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
        done.set(true);
        ArchmageLobbySignal.changed();
        waiting.get(500, TimeUnit.MILLISECONDS); // well before the next timed check
    }

    private static CompletableFuture<Void> await(java.util.function.BooleanSupplier done) {
        return CompletableFuture.runAsync(() -> {
            try {
                ArchmageLobbySignal.awaitUntil(done);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
    }
}
