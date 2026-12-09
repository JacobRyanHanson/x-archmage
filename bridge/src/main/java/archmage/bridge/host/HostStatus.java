package archmage.bridge.host;

import java.util.List;

/**
 * Where hosting is, for the UI's host panel: {@code HostService.status()} and the payload of each {@code hostStatus}
 * event. {@code phase} is idle, starting, preparingCards, running, stopping or failed; each step's {@code state} is
 * idle, working, ok, warning, error or skipped. {@code advice} (paragraphs split by a blank line) says what to do
 * about a problem; {@code internetReady} is true when the ports are forwarded to a public internet address.
 */
public record HostStatus(
        String phase,
        String message,
        Step server,
        Step router,
        Step firewall,
        List<String> lanAddresses,
        String externalAddress,
        boolean internetReady,
        int port,
        int secondaryPort,
        String advice,
        String logFile) {

    /** One step of hosting: its state and what happened, in plain words. */
    public record Step(String state, String message) {
    }
}
