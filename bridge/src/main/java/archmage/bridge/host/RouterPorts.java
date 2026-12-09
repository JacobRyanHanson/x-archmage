package archmage.bridge.host;

import org.apache.log4j.Logger;

import java.io.IOException;
import java.net.InetAddress;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Opens the hosted server's ports on the router through UPnP: finds the gateway, reads its internet address, forwards
 * each port (TCP) to this computer, and removes those forwards again. Explains in plain words when it can't, and what
 * that means for friends elsewhere.
 * <p>
 * In test mode ({@code apply} false) it only discovers and reads the internet address; it never changes the router.
 */
public final class RouterPorts {

    private static final Logger LOGGER = Logger.getLogger(RouterPorts.class);

    static final String DESCRIPTION = "Archmage";
    /** the lease used when the router won't take a permanent one; renewed well before it runs out */
    static final int FALLBACK_LEASE_SECONDS = 86400;

    /** What the router step came to. {@code lanAddress} is this computer's address on the router's network. */
    public record Outcome(String state, String message, String advice, String externalAddress, String lanAddress,
                          boolean internetReady) {
    }

    private final Supplier<List<UpnpDiscovery.Response>> discovery;
    private final HttpClient http;
    private final boolean apply;

    /** the gateway the ports were forwarded on, the ports and the client they go to; guarded by this */
    private UpnpGateway gateway;
    private final List<Integer> mapped = new ArrayList<>();
    private String client;
    private int lease;

    public RouterPorts(Supplier<List<UpnpDiscovery.Response>> discovery, HttpClient http, boolean apply) {
        this.discovery = discovery;
        this.http = http;
        this.apply = apply;
    }

    /** Discovery from every LAN address, towards the SSDP multicast group and the likely gateways. */
    public static Supplier<List<UpnpDiscovery.Response>> lanDiscovery() {
        return () -> {
            List<InetAddress> lan = LanAddresses.ipv4();
            List<java.net.InetSocketAddress> targets = new ArrayList<>();
            targets.add(UpnpDiscovery.MULTICAST);
            LanAddresses.likelyGateways(lan).forEach(g -> targets.add(new java.net.InetSocketAddress(g, 1900)));
            return UpnpDiscovery.search(lan, targets, java.time.Duration.ofSeconds(3));
        };
    }

    /** Forwards {@code ports} (the same number outside and in) to this computer. */
    public synchronized Outcome open(List<Integer> ports) {
        String lanGuess = LanAddresses.ipv4().stream().findFirst().map(InetAddress::getHostAddress).orElse(null);
        List<UpnpDiscovery.Response> responses;
        try {
            responses = new ArrayList<>(discovery.get());
        } catch (RuntimeException e) {
            LOGGER.warn("UPnP discovery failed", e);
            responses = new ArrayList<>();
        }
        if (responses.isEmpty()) {
            return new Outcome("warning", "Your router didn't answer: automatic port forwarding (UPnP) is off or not supported.",
                    noUpnpAdvice(lanGuess, ports), null, lanGuess, false);
        }
        // the gateway on the default route's network first (a computer can be on several networks)
        Optional<InetAddress> primary = LanAddresses.defaultRoute();
        responses.sort(Comparator.comparing(r -> primary.map(p -> !p.equals(r.localAddress())).orElse(false)));

        UpnpGateway found = null;
        String external = null;
        String lastProblem = null;
        for (UpnpDiscovery.Response response : responses) {
            List<UpnpGateway> services;
            try {
                services = UpnpGateway.fetch(http, response.location());
            } catch (UpnpException e) {
                lastProblem = e.plain();
                continue;
            }
            for (UpnpGateway service : services) {
                try {
                    external = service.externalIpAddress();
                    found = service;
                    break;
                } catch (UpnpException e) {
                    lastProblem = e.plain();
                }
            }
            if (found != null) {
                break;
            }
        }
        if (found == null) {
            return new Outcome("warning", "Your router answered but wouldn't do automatic port forwarding (UPnP)"
                    + (lastProblem == null ? "." : ": " + lastProblem + "."),
                    noUpnpAdvice(lanGuess, ports), null, lanGuess, false);
        }
        LOGGER.info("UPnP gateway: " + found + ", internet address " + external);
        String lan;
        try {
            lan = found.localAddress().getHostAddress();
        } catch (IOException e) {
            lan = lanGuess;
        }
        if (lan == null) {
            return new Outcome("error", "Couldn't tell this computer's address on your router's network.",
                    noUpnpAdvice(null, ports), external, null, false);
        }
        ExternalAddress kind = ExternalAddress.classify(external);
        String portList = portList(ports);
        if (!apply) {
            return new Outcome("skipped", "Test mode: found " + found.name() + " (internet address "
                    + (external == null || external.isEmpty() ? "unknown" : external) + "); would forward TCP "
                    + portList + " to " + lan + " but left the router unchanged.",
                    adviceFor(kind, external, lan, ports), external, lan, false);
        }
        gateway = found;
        client = lan;
        for (int port : ports) {
            String problem = map(found, port, lan);
            if (problem != null) {
                close();
                return new Outcome("error", "Couldn't forward port " + port + " on " + found.name() + ": " + problem + ".",
                        noUpnpAdvice(lan, ports), external, lan, false);
            }
        }
        String forwarded = "Forwarded TCP " + portList + " to " + lan + " on " + found.name() + ".";
        switch (kind) {
            case PUBLIC:
                return new Outcome("ok", forwarded, null, external, lan, true);
            case CGNAT:
                return new Outcome("warning", forwarded + " But your internet provider shares your internet address"
                        + " with other customers (carrier-grade NAT), so friends on the internet can't reach it.",
                        adviceFor(kind, external, lan, ports), external, lan, false);
            case PRIVATE:
                return new Outcome("warning", forwarded + " But your router is itself behind another router"
                        + " (double NAT), so friends on the internet can't reach it yet.",
                        adviceFor(kind, external, lan, ports), external, lan, false);
            default:
                return new Outcome("warning", forwarded + " But your router doesn't report an internet address"
                        + " (is it connected?).", adviceFor(kind, external, lan, ports), null, lan, false);
        }
    }

    /** One forward: a permanent lease first, a day's lease when the router refuses that. Null when done. */
    private String map(UpnpGateway gw, int port, String lan) {
        try {
            gw.addPortMapping(port, lan, port, DESCRIPTION, 0);
            mapped.add(port);
            return null;
        } catch (UpnpException first) {
            if (first.code() == UpnpException.CONFLICT) {
                return conflict(gw, port, lan, first);
            }
            if (first.code() == UpnpException.NOT_AUTHORIZED || first.code() == UpnpException.ONLY_PERMANENT_LEASES) {
                return first.plain();
            }
            try {
                gw.addPortMapping(port, lan, port, DESCRIPTION, FALLBACK_LEASE_SECONDS);
                mapped.add(port);
                lease = FALLBACK_LEASE_SECONDS;
                return null;
            } catch (UpnpException second) {
                return second.code() == UpnpException.CONFLICT ? conflict(gw, port, lan, second) : second.plain();
            }
        }
    }

    /** A taken port is fine when it already goes to this computer (a forward left by an earlier run). */
    private String conflict(UpnpGateway gw, int port, String lan, UpnpException e) {
        try {
            String owner = gw.mappedClient(port);
            if (lan.equals(owner)) {
                mapped.add(port);
                return null;
            }
            if (owner != null && !owner.isEmpty()) {
                return "it is already forwarded to another device (" + owner + "). Stop that, or host on other ports";
            }
        } catch (UpnpException ignored) {
            // fall through to the plain conflict message
        }
        return e.plain() + ". Host on other ports";
    }

    /** Forwards again (a day's lease runs out); true when the lease needs it. */
    public synchronized boolean renew() {
        if (gateway == null || lease == 0) {
            return false;
        }
        for (int port : List.copyOf(mapped)) {
            try {
                gateway.addPortMapping(port, client, port, DESCRIPTION, lease);
            } catch (UpnpException e) {
                LOGGER.warn("Renewing the forward of port " + port + " failed: " + e.plain());
            }
        }
        return true;
    }

    /** Removes the forwards this made (a forward already gone is fine). */
    public synchronized void close() {
        if (gateway != null) {
            for (int port : mapped) {
                try {
                    gateway.deletePortMapping(port);
                } catch (UpnpException e) {
                    if (e.code() != UpnpException.NO_SUCH_ENTRY) {
                        LOGGER.warn("Removing the forward of port " + port + " failed: " + e.plain());
                    }
                }
            }
        }
        mapped.clear();
        gateway = null;
        lease = 0;
    }

    /** The ports this has forwarded (for tests and the shutdown log). */
    synchronized List<Integer> mappedPorts() {
        return List.copyOf(mapped);
    }

    static String portList(List<Integer> ports) {
        List<String> names = ports.stream().map(String::valueOf).collect(Collectors.toList());
        if (names.size() <= 1) {
            return "port " + String.join("", names);
        }
        return "ports " + String.join(", ", names.subList(0, names.size() - 1)) + " and " + names.get(names.size() - 1);
    }

    static String noUpnpAdvice(String lan, List<Integer> ports) {
        String where = lan == null ? "this computer" : lan;
        String home = lan == null ? "" : "Friends on your home network can join at " + lan + ":" + ports.get(0) + ". ";
        return home + "For friends elsewhere, open your router's settings and forward TCP " + portList(ports)
                + " to " + where + " (or turn on UPnP there and host again). If you can't, have a friend host instead.";
    }

    static String adviceFor(ExternalAddress kind, String external, String lan, List<Integer> ports) {
        String home = "Friends on your home network can still join at " + lan + ":" + ports.get(0) + ". ";
        switch (kind) {
            case CGNAT:
                return "Your internet provider gives your router a shared address (" + external + "), so nobody on the"
                        + " internet can connect to a server here. " + home
                        + "To play with friends elsewhere, have one of them host, or ask your provider for a public IPv4 address.";
            case PRIVATE:
                return "Your router's internet address (" + external + ") is a private one: it is connected through"
                        + " another router, usually your provider's modem. Forward TCP " + portList(ports)
                        + " on that outer device to this router too, or put one of them in bridge mode. " + home
                        + "Otherwise, have a friend host.";
            case UNKNOWN:
                return "Your router didn't report an internet address. " + home
                        + "If friends elsewhere can't connect, have one of them host.";
            default:
                return null;
        }
    }
}
