package archmage.bridge.host;

import org.apache.log4j.Logger;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * SSDP discovery of Internet Gateway Devices: an M-SEARCH for each IGD device and WAN connection service type, sent
 * from each LAN address (so a computer on several networks asks on all of them), and the {@code LOCATION} of each
 * answer, which is the device's description URL.
 */
public final class UpnpDiscovery {

    private static final Logger LOGGER = Logger.getLogger(UpnpDiscovery.class);

    public static final InetSocketAddress MULTICAST = new InetSocketAddress("239.255.255.250", 1900);

    static final List<String> SEARCH_TARGETS = List.of(
            "urn:schemas-upnp-org:device:InternetGatewayDevice:1",
            "urn:schemas-upnp-org:device:InternetGatewayDevice:2",
            "urn:schemas-upnp-org:service:WANIPConnection:1",
            "urn:schemas-upnp-org:service:WANIPConnection:2",
            "urn:schemas-upnp-org:service:WANPPPConnection:1");

    /** once a gateway has answered, how much longer to wait for others (one per search target, other networks) */
    private static final Duration AFTER_FIRST = Duration.ofMillis(600);
    private static final int POLL_MS = 50;

    /** One answer: the description URL, what it answered to, and the local address that asked. */
    public record Response(String location, String searchTarget, InetAddress localAddress) {
    }

    private UpnpDiscovery() {
    }

    /**
     * Searches from each of {@code localAddresses} (port 0: an ephemeral source port) towards each of {@code targets}
     * and collects the distinct gateway locations answered within {@code wait}. The targets are the SSDP multicast
     * group and the likely gateways themselves: a host firewall (ufw, firewalld) drops the router's answers to a
     * multicast search, which come from an address the search didn't go to, but lets its answers to a unicast one in.
     */
    public static List<Response> search(List<InetAddress> localAddresses, List<InetSocketAddress> targets, Duration wait) {
        List<DatagramSocket> sockets = new ArrayList<>();
        try {
            for (InetAddress local : localAddresses) {
                try {
                    DatagramSocket socket = new DatagramSocket(new InetSocketAddress(local, 0));
                    socket.setSoTimeout(POLL_MS);
                    for (InetSocketAddress target : targets) {
                        for (String st : SEARCH_TARGETS) {
                            byte[] request = request(st).getBytes(StandardCharsets.US_ASCII);
                            try {
                                socket.send(new DatagramPacket(request, request.length, target));
                            } catch (IOException e) {
                                LOGGER.debug("SSDP search to " + target + " failed: " + e.getMessage());
                            }
                        }
                    }
                    sockets.add(socket);
                } catch (IOException e) {
                    LOGGER.debug("SSDP search from " + local.getHostAddress() + " failed: " + e.getMessage());
                }
            }
            return collect(sockets, wait);
        } finally {
            sockets.forEach(DatagramSocket::close);
        }
    }

    private static List<Response> collect(List<DatagramSocket> sockets, Duration wait) {
        Map<String, Response> found = new LinkedHashMap<>();
        long deadline = System.nanoTime() + wait.toNanos();
        byte[] buffer = new byte[4096];
        while (!sockets.isEmpty() && System.nanoTime() < deadline) {
            for (DatagramSocket socket : sockets) {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                try {
                    socket.receive(packet);
                } catch (SocketTimeoutException e) {
                    continue;
                } catch (IOException e) {
                    continue;
                }
                Response response = parse(new String(packet.getData(), 0, packet.getLength(), StandardCharsets.US_ASCII),
                        socket.getLocalAddress());
                if (response != null && !found.containsKey(response.location())) {
                    if (found.isEmpty()) {
                        deadline = Math.min(deadline, System.nanoTime() + AFTER_FIRST.toNanos());
                    }
                    found.put(response.location(), response);
                }
            }
        }
        return new ArrayList<>(found.values());
    }

    /** the HOST header names the multicast group even for a unicast search (UPnP Device Architecture 1.1, 1.3.2) */
    static String request(String searchTarget) {
        return "M-SEARCH * HTTP/1.1\r\n"
                + "HOST: 239.255.255.250:1900\r\n"
                + "MAN: \"ssdp:discover\"\r\n"
                + "MX: 2\r\n"
                + "ST: " + searchTarget + "\r\n"
                + "\r\n";
    }

    /** An SSDP answer naming a gateway (its ST or USN is an IGD or WAN connection type), else null. */
    static Response parse(String message, InetAddress localAddress) {
        String[] lines = message.split("\r?\n");
        if (lines.length == 0 || !lines[0].toUpperCase(Locale.ROOT).startsWith("HTTP/1.1 200")) {
            return null;
        }
        Map<String, String> headers = new LinkedHashMap<>();
        for (String line : lines) {
            int colon = line.indexOf(':');
            if (colon > 0) {
                headers.put(line.substring(0, colon).trim().toUpperCase(Locale.ROOT), line.substring(colon + 1).trim());
            }
        }
        String location = headers.get("LOCATION");
        String st = headers.getOrDefault("ST", "");
        String usn = headers.getOrDefault("USN", "");
        if (location == null || location.isEmpty() || !(isGateway(st) || isGateway(usn))) {
            return null;
        }
        return new Response(location, st, localAddress);
    }

    private static boolean isGateway(String type) {
        return type.contains("InternetGatewayDevice") || type.contains("WANIPConnection")
                || type.contains("WANPPPConnection");
    }
}
