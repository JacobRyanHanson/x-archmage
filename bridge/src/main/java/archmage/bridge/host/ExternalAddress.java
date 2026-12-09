package archmage.bridge.host;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.UnknownHostException;

/** What the router's own internet address says about whether friends on the internet can reach it. */
public enum ExternalAddress {
    /** A public address: friends can reach forwarded ports. */
    PUBLIC,
    /** A private address (10/8, 172.16/12, 192.168/16): the router sits behind another router (double NAT). */
    PRIVATE,
    /** 100.64.0.0/10: the provider shares one address between customers (carrier-grade NAT). */
    CGNAT,
    /** None, 0.0.0.0 or not an IPv4 address: the router isn't connected, or didn't say. */
    UNKNOWN;

    public static ExternalAddress classify(String address) {
        if (address == null || address.isBlank()) {
            return UNKNOWN;
        }
        String text = address.trim();
        if (!text.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            return UNKNOWN;
        }
        InetAddress ip;
        try {
            ip = InetAddress.getByName(text); // a literal: no lookup
        } catch (UnknownHostException e) {
            return UNKNOWN;
        }
        if (!(ip instanceof Inet4Address) || ip.isAnyLocalAddress() || ip.isMulticastAddress()) {
            return UNKNOWN;
        }
        byte[] b = ip.getAddress();
        int first = b[0] & 0xff;
        int second = b[1] & 0xff;
        if (first == 100 && second >= 64 && second <= 127) {
            return CGNAT;
        }
        if (ip.isSiteLocalAddress() || ip.isLoopbackAddress() || ip.isLinkLocalAddress()) {
            return PRIVATE;
        }
        return PUBLIC;
    }
}
