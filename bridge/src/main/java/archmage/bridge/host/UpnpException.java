package archmage.bridge.host;

/**
 * A UPnP action the router answered with an error (a SOAP fault's {@code UPnPError}), or one that failed on the way
 * (an HTTP or network error, {@link #code} -1).
 */
public final class UpnpException extends Exception {

    /** The mapping is already taken by another device. */
    public static final int CONFLICT = 718;
    /** The router only accepts permanent mappings (lease 0). */
    public static final int ONLY_PERMANENT_LEASES = 725;
    /** No such mapping (a delete of one that is already gone). */
    public static final int NO_SUCH_ENTRY = 714;
    /** The router doesn't allow this client to change mappings. */
    public static final int NOT_AUTHORIZED = 606;

    private final int code;

    public UpnpException(int code, String message) {
        super(message);
        this.code = code;
    }

    public UpnpException(String message, Throwable cause) {
        super(message, cause);
        this.code = -1;
    }

    public int code() {
        return code;
    }

    /** The error in plain words, for the host panel. */
    public String plain() {
        switch (code) {
            case CONFLICT:
                return "another device on your network already uses this port";
            case NOT_AUTHORIZED:
                return "the router doesn't allow programs to change port forwarding (UPnP may be read-only)";
            case ONLY_PERMANENT_LEASES:
                return "the router only accepts permanent port forwards";
            case 402:
                return "the router didn't accept the request";
            case 501:
                return "the router couldn't complete the request";
            case 724:
                return "the router needs the inside and outside ports to be the same";
            case 728:
                return "the router's port forwarding table is full";
            case 729:
                return "the port conflicts with another forwarding rule on the router";
            default:
                return getMessage() == null ? "error " + code : getMessage();
        }
    }
}
