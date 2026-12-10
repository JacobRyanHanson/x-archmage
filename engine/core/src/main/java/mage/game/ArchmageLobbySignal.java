package mage.game;

import java.util.function.BooleanSupplier;

/**
 * Archmage: tells the server that something its lobby shows may have changed: a table's state or seats, a match's
 * players, games and score, a tournament's players, rounds, results and draft progress. The server then rebuilds its
 * lobby data at once (and on its own every 10 seconds, where upstream rebuilt every 2) and tells the clients that
 * asked for it what changed.
 * <p>
 * Called after the change, from the setters of that data; it must stay cheap (the server only marks the lobby out of
 * date and queues one rebuild). It changes nothing in the game: with no listener (tests, tools) it does nothing.
 */
public final class ArchmageLobbySignal {

    private static volatile Runnable listener;
    /** counts the changes, for awaitUntil; guarded by itself */
    private static final long[] CHANGES = {0};

    private ArchmageLobbySignal() {
    }

    /** the server's lobby rebuild request, or null for none */
    public static void setListener(Runnable lobbyChanged) {
        listener = lobbyChanged;
    }

    public static void changed() {
        synchronized (CHANGES) {
            CHANGES[0]++;
            CHANGES.notifyAll();
        }
        Runnable current = listener;
        if (current != null) {
            try {
                current.run();
            } catch (RuntimeException e) {
                // the lobby is only out of date: never break the table, match or tournament that changed
            }
        }
    }

    /** a wait checks again after this long even with no change (as upstream's timer did) */
    private static final long RECHECK_MS = 1000;

    /**
     * Waits until {@code done} holds, checking it again after each change, and at least every second as upstream's
     * timer did (a tournament round waiting for its matches: a match that ended irregularly is only fixed up when
     * asked). {@code done} runs outside any lock here, so it may take the game's own locks.
     */
    public static void awaitUntil(BooleanSupplier done) throws InterruptedException {
        while (true) {
            long seen;
            synchronized (CHANGES) {
                seen = CHANGES[0];
            }
            if (done.getAsBoolean()) {
                return;
            }
            synchronized (CHANGES) {
                if (CHANGES[0] == seen) {
                    CHANGES.wait(RECHECK_MS);
                }
            }
        }
    }
}
