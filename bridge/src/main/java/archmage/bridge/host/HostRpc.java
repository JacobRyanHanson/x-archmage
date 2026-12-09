package archmage.bridge.host;

/**
 * What the UI may call on {@link HostService} (RPC target {@code host}); every change of the status is also pushed
 * as a {@code hostStatus} event.
 */
public interface HostRpc {

    /** Where hosting is now. */
    HostStatus status();

    /** Starts hosting (ports optional: the last ones used, 17171 and 17179 at first); answers at once. */
    HostStatus start(HostOptions options);

    /** Stops hosting: the router's forwards removed, the server ended; answers at once. */
    HostStatus stop();

    /** Something on this computer accepts connections on {@code port} (a server already running there). */
    boolean listening(int port);
}
