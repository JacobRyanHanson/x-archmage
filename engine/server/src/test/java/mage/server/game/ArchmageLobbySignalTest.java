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
 * instead of checking every second.
 */
class ArchmageLobbySignalTest {

    @Test
    void returnsAtOnceWhenAlreadyDone() throws Exception {
        ArchmageLobbySignal.awaitUntil(() -> true);
    }

    @Test
    void checksAgainOnlyWhenSomethingChanges() throws Exception {
        AtomicBoolean done = new AtomicBoolean();
        AtomicInteger checks = new AtomicInteger();
        CompletableFuture<Void> waiting = CompletableFuture.runAsync(() -> {
            try {
                ArchmageLobbySignal.awaitUntil(() -> {
                    checks.incrementAndGet();
                    return done.get();
                });
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
        // nothing changes: one check, and it keeps waiting (no timer)
        assertThatThrownBy(() -> waiting.get(1500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
        assertThat(checks.get()).isEqualTo(1);

        ArchmageLobbySignal.changed(); // a change, but not the one it waits for
        assertThatThrownBy(() -> waiting.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
        assertThat(checks.get()).isEqualTo(2);

        done.set(true);
        ArchmageLobbySignal.changed();
        waiting.get(5, TimeUnit.SECONDS);
        assertThat(checks.get()).isEqualTo(3);
    }
}
