package archmage.bridge.images;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.PriorityBlockingQueue;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The threads that serve images, taking the waiting requests urgent first and then newest first. A browser gives up
 * on the images scrolled past but their requests stay queued here, so serving in arrival order would leave the card
 * the player is looking at behind hundreds of stale ones.
 */
public final class ImageWork {

    private record Task(boolean urgent, long order, Runnable work) implements Runnable, Comparable<Task> {
        @Override
        public void run() {
            work.run();
        }

        @Override
        public int compareTo(Task other) {
            if (urgent != other.urgent) {
                return urgent ? -1 : 1;
            }
            return Long.compare(other.order, order);
        }
    }

    private final AtomicLong orders = new AtomicLong();
    private final ThreadPoolExecutor threads;

    public ImageWork(int count, ThreadFactory factory) {
        threads = new ThreadPoolExecutor(count, count, 0, TimeUnit.MILLISECONDS, new PriorityBlockingQueue<>(), factory);
    }

    /** runs {@code work} on an image thread; {@code urgent} work (a card the player is looking at) goes first */
    public CompletableFuture<Void> run(boolean urgent, Runnable work) {
        CompletableFuture<Void> done = new CompletableFuture<>();
        threads.execute(new Task(urgent, orders.incrementAndGet(), () -> {
            try {
                if (urgent) {
                    ImageService.urgently(work);
                } else {
                    work.run();
                }
                done.complete(null);
            } catch (Throwable e) {
                done.completeExceptionally(e);
            }
        }));
        return done;
    }
}
