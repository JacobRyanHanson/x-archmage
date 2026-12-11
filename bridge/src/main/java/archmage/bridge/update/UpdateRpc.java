package archmage.bridge.update;

/**
 * What the UI may call on {@link Updater} (RPC target {@code update}); every change of the status is also pushed as
 * an {@code updateStatus} event.
 */
public interface UpdateRpc {

    /** Where updating is now. */
    UpdateStatus status();

    /** Not now: stops a download in progress and keeps the installed version for this run. */
    UpdateStatus skip();
}
