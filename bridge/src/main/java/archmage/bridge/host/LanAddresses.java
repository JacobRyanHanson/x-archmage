package archmage.bridge.host;

import java.io.IOException;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * This computer's addresses on its home networks: private IPv4 addresses of interfaces that are up, leaving out
 * loopback and the virtual bridges of containers and virtual machines (no friend can reach those).
 */
public final class LanAddresses {

    private static final List<String> VIRTUAL_PREFIXES = List.of(
            "docker", "br-", "veth", "virbr", "vmnet", "vboxnet", "lxc", "lxd", "cni", "flannel", "podman", "vEthernet");

    private LanAddresses() {
    }

    /** The private IPv4 addresses, the one the default route uses first. */
    public static List<InetAddress> ipv4() {
        List<InetAddress> found = new ArrayList<>();
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!nic.isUp() || nic.isLoopback() || isVirtual(nic)) {
                    continue;
                }
                for (InetAddress address : Collections.list(nic.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        found.add(address);
                    }
                }
            }
        } catch (SocketException e) {
            return found;
        }
        Optional<InetAddress> primary = defaultRoute();
        primary.ifPresent(p -> {
            if (found.remove(p)) {
                found.add(0, p);
            }
        });
        return found;
    }

    /**
     * The local address of the default route: a UDP socket "connected" to a public address picks it without sending
     * anything.
     */
    public static Optional<InetAddress> defaultRoute() {
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.connect(new InetSocketAddress(InetAddress.getByAddress(new byte[]{(byte) 192, 0, 2, 1}), 9));
            InetAddress local = socket.getLocalAddress();
            return local == null || local.isAnyLocalAddress() ? Optional.empty() : Optional.of(local);
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    /**
     * The routers a unicast search should go to: the default gateways the kernel names (Linux's /proc/net/route),
     * and the .1 of each LAN address's /24, where home routers usually are.
     */
    public static List<InetAddress> likelyGateways(List<InetAddress> lan) {
        Set<InetAddress> found = new LinkedHashSet<>();
        try {
            Path routes = Path.of("/proc/net/route");
            if (Files.isReadable(routes)) {
                for (String line : Files.readAllLines(routes)) {
                    String[] f = line.trim().split("\\s+");
                    // Iface Destination Gateway Flags ...: a default route (destination 0) through a gateway (flag 2)
                    if (f.length > 3 && f[1].equals("00000000") && !f[2].equals("00000000")
                            && (Integer.parseInt(f[3], 16) & 2) != 0) {
                        long hex = Long.parseLong(f[2], 16); // little-endian
                        found.add(InetAddress.getByAddress(new byte[]{
                                (byte) hex, (byte) (hex >> 8), (byte) (hex >> 16), (byte) (hex >> 24)}));
                    }
                }
            }
        } catch (IOException | RuntimeException e) {
            // no routing table to read: the guesses below
        }
        for (InetAddress address : lan) {
            byte[] b = address.getAddress();
            if (b.length == 4) {
                try {
                    found.add(InetAddress.getByAddress(new byte[]{b[0], b[1], b[2], 1}));
                } catch (IOException e) {
                    // four bytes: always valid
                }
            }
        }
        found.removeAll(lan);
        return new ArrayList<>(found);
    }

    private static boolean isVirtual(NetworkInterface nic) {
        String name = nic.getName().toLowerCase(Locale.ROOT);
        String display = nic.getDisplayName() == null ? "" : nic.getDisplayName();
        return nic.isVirtual()
                || VIRTUAL_PREFIXES.stream().anyMatch(p -> name.startsWith(p.toLowerCase(Locale.ROOT)))
                || display.contains("VirtualBox") || display.contains("VMware") || display.contains("Hyper-V");
    }
}
