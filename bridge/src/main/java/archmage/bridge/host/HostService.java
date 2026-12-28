package archmage.bridge.host;

import archmage.bridge.Threads;
import org.apache.log4j.Logger;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * "Host a server" (RPC target {@code host}): starts an XMage server on this computer, and beside it the players'
 * pictures ({@link PictureHost}, on the server's port + 1), forwards the three ports on the router (UPnP) and lets
 * them through the firewall, and reports each step as {@code hostStatus} events. Stopping (and quitting the app)
 * removes the router's forwards and ends the server. The firewall rules stay: they only let in what a running server
 * listens for. Any other end of the bridge (a restart, an update, a crash) leaves the server and its forwards in
 * place, games and all; the next bridge takes them over ({@link #resumeLeftover}).
 * <p>
 * With {@code -Darchmage.host.dryRun=true} the router and the firewall are only read, never changed (for testing).
 */
public final class HostService implements HostRpc {

    private static final Logger LOGGER = Logger.getLogger(HostService.class);

    public static final int DEFAULT_PORT = 17171;
    public static final int DEFAULT_SECONDARY_PORT = 17179;
    public static final String DRY_RUN_PROPERTY = "archmage.host.dryRun";
    private static final long RENEW_HOURS = 6;
    private static final int LISTEN_CHECK_MS = 500;
    private static final InetAddress LOOPBACK_V6 = loopbackV6();

    private static final HostStatus.Step NOT_RUNNING = new HostStatus.Step("idle", "Not running.");
    private static final HostStatus.Step NOT_CHECKED = new HostStatus.Step("idle", "Not checked yet.");

    private final Consumer<HostStatus> publish;
    private final Path work;
    private final boolean apply;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(Threads.daemon("archmage-host"));
    private final ExecutorService steps = Executors.newCachedThreadPool(Threads.daemon("archmage-host-step"));
    private final ScheduledExecutorService renewals = Executors.newSingleThreadScheduledExecutor(Threads.daemon("archmage-host-renew"));

    // the state; guarded by this
    private String phase = "idle";
    private String message = "Not hosting.";
    private HostStatus.Step server = NOT_RUNNING;
    private HostStatus.Step router = NOT_CHECKED;
    private HostStatus.Step firewall = NOT_CHECKED;
    private List<String> lanAddresses = List.of();
    private String externalAddress;
    private boolean internetReady;
    private int port = DEFAULT_PORT;
    private int secondaryPort = DEFAULT_SECONDARY_PORT;
    private String serverAdvice;
    private String routerAdvice;
    private String firewallAdvice;
    private String logFile;
    /** bumped by each start and stop: work for an earlier one finds it changed and leaves the state alone */
    private int generation;
    private HostedServer process;
    private PictureHost pictureHost;
    private RouterPorts routerPorts;

    /** {@code publish} sends each new status to the UI; the hosted server lives in {@code <working dir>/server}. */
    public HostService(Consumer<HostStatus> publish) {
        this(publish, Path.of("server").toAbsolutePath(), !Boolean.getBoolean(DRY_RUN_PROPERTY));
    }

    HostService(Consumer<HostStatus> publish, Path work, boolean apply) {
        this.publish = publish;
        this.work = work;
        this.apply = apply;
        renewals.scheduleAtFixedRate(this::renew, RENEW_HOURS, RENEW_HOURS, TimeUnit.HOURS);
    }

    @Override
    public synchronized HostStatus status() {
        return snapshot();
    }

    /** The server process is there (starting or running): an update can't swap its files. */
    public synchronized boolean isRunning() {
        return process != null && process.isAlive();
    }

    /** Starts hosting (at once; the steps report as they go). Already starting or running: nothing changes. */
    @Override
    public synchronized HostStatus start(HostOptions options) {
        if (!phase.equals("idle") && !phase.equals("failed")) {
            return snapshot();
        }
        int wantedPort = options != null && options.port() != null ? options.port() : port;
        int wantedSecondary = options != null && options.secondaryPort() != null ? options.secondaryPort() : secondaryPort;
        String problem = portsProblem(wantedPort, wantedSecondary);
        if (problem != null) {
            throw new IllegalArgumentException(problem);
        }
        port = wantedPort;
        secondaryPort = wantedSecondary;
        int current = begin("Starting your server…", "Starting the server…");
        worker.execute(() -> launch(current));
        return snapshot();
    }

    /** the state of a start (ours or a take-over): returns its generation */
    private int begin(String what, String serverStep) {
        int current = ++generation;
        phase = "starting";
        message = what;
        server = new HostStatus.Step("working", serverStep);
        router = new HostStatus.Step("working", "Looking for your router…");
        firewall = new HostStatus.Step("working", "Checking the firewall…");
        lanAddresses = LanAddresses.ipv4().stream().map(InetAddress::getHostAddress).collect(Collectors.toList());
        externalAddress = null;
        internetReady = false;
        serverAdvice = null;
        routerAdvice = null;
        firewallAdvice = null;
        logFile = null;
        publishLocked();
        return current;
    }

    /**
     * A server an earlier bridge left running (restarted, updated or crashed, not quit): hosting carries on with it,
     * games and all, its pictures and router forwards set up again. Nothing there: nothing changes.
     */
    public void resumeLeftover() {
        worker.execute(this::adoptLeftover);
    }

    private void adoptLeftover() {
        HostedServer hosted;
        Path java;
        try {
            java = HostedServer.java();
            hosted = new HostedServer(work, HostedServer.command(java, ServerFiles.locate().serverJar(),
                    HostedServer.maxHeapMb()));
        } catch (IOException | RuntimeException e) {
            return; // no server files: nothing can be running from them
        }
        Optional<int[]> leftover = hosted.leftoverPorts();
        if (leftover.isEmpty()) {
            return;
        }
        int current;
        int mainPort;
        synchronized (this) {
            if (!phase.equals("idle")) {
                return;
            }
            port = mainPort = leftover.get()[0];
            secondaryPort = leftover.get()[1];
            current = begin("Taking over your server…", "Taking over the running server…");
        }
        List<Integer> ports = List.of(mainPort, secondaryPort, PictureHost.portFor(mainPort));
        PictureHost pictures = openPictures(mainPort);
        synchronized (this) {
            if (generation != current || !hosted.adopt(listener(current, mainPort))) {
                if (pictures != null) {
                    pictures.close();
                }
                if (generation == current) {
                    toIdle();
                    publishLocked();
                }
                return;
            }
            attachLocked(hosted, pictures);
        }
        openPorts(current, ports, java);
    }

    /** the server (and its pictures) this hosting runs */
    private void attachLocked(HostedServer hosted, PictureHost pictures) {
        pictureHost = pictures;
        process = hosted;
        logFile = hosted.logFile().toString();
    }

    /** forwards the ports on the router and opens them in the firewall, in the background */
    private void openPorts(int current, List<Integer> ports, Path java) {
        steps.execute(() -> openRouter(current, ports));
        steps.execute(() -> openFirewall(current, ports, java));
    }

    /** Stops hosting: removes the router's forwards and ends the server (at once; idle once done). */
    @Override
    public synchronized HostStatus stop() {
        if (phase.equals("idle") || phase.equals("stopping")) {
            return snapshot();
        }
        int current = ++generation;
        phase = "stopping";
        message = "Stopping your server…";
        publishLocked();
        worker.execute(() -> {
            teardown();
            synchronized (this) {
                if (generation == current) {
                    toIdle();
                    publishLocked();
                }
            }
        });
        return snapshot();
    }

    /** Stops hosting, returning once the server has ended (or after a minute): for an update, which replaces it. */
    public void stopAndWait() {
        stop();
        try {
            worker.submit(() -> { }).get(1, TimeUnit.MINUTES); // after the stop's teardown, on the same thread
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException | TimeoutException e) {
            LOGGER.warn("Hosting didn't stop in time: " + e);
        }
    }

    /**
     * For the bridge's shutdown hook. Quitting the app: removes the forwards and ends the server now. Any other end
     * (a restart, an update): leaves both for the next bridge, and only closes the pictures this one serves.
     */
    public void shutdown() {
        shutdown(archmage.bridge.AppLifecycle.isQuitting());
    }

    void shutdown(boolean quitting) {
        synchronized (this) {
            generation++;
        }
        if (quitting) {
            teardown();
        } else {
            detach();
        }
        worker.shutdownNow();
        steps.shutdownNow();
        renewals.shutdownNow();
    }

    @Override
    public boolean listening(int port) {
        if (port < 1 || port > 65535) {
            return false;
        }
        for (InetAddress loopback : List.of(InetAddress.getLoopbackAddress(), LOOPBACK_V6)) {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(loopback, port), LISTEN_CHECK_MS);
                return true;
            } catch (IOException e) {
                // nothing there on this address
            }
        }
        return false;
    }

    static String portsProblem(int port, int secondaryPort) {
        if (port < 1024 || port > 65535 || secondaryPort < 1024 || secondaryPort > 65535) {
            return "Ports must be whole numbers from 1024 to 65535.";
        }
        if (port == secondaryPort) {
            return "The two ports must be different.";
        }
        if (PictureHost.portFor(port) == secondaryPort || PictureHost.portFor(port) > 65535) {
            return "The second port can't be the first port + 1: Archmage shares players' pictures there.";
        }
        return null;
    }

    private void launch(int current) {
        int mainPort;
        int callbackPort;
        synchronized (this) {
            if (generation != current) {
                return;
            }
            mainPort = port;
            callbackPort = secondaryPort;
        }
        HostedServer hosted;
        try {
            ServerFiles.Distribution dist = ServerFiles.locate();
            Path java = HostedServer.java();
            hosted = new HostedServer(work, HostedServer.command(java, dist.serverJar(), HostedServer.maxHeapMb()));
            hosted.stopLeftover();
            List<Integer> ports = List.of(mainPort, callbackPort, PictureHost.portFor(mainPort));
            for (int p : ports) {
                if (!isFree(p)) {
                    fail(current, "Port " + p + " is already in use by another program (maybe another XMage server)."
                            + " Choose other ports and try again.", null);
                    return;
                }
            }
            ServerFiles.prepare(dist, work, mainPort, callbackPort);
            PictureHost pictures = openPictures(mainPort);
            synchronized (this) {
                if (generation != current) {
                    if (pictures != null) {
                        pictures.close();
                    }
                    return;
                }
                attachLocked(hosted, pictures);
                hosted.start(listener(current, mainPort), mainPort, callbackPort);
            }
            openPorts(current, ports, java);
        } catch (IOException | RuntimeException | LinkageError e) {
            // anything (a class the runtime lacks too) ends the start as a failure: never left starting
            LOGGER.warn("Hosting failed to start", e);
            fail(current, "The server couldn't start: " + e, null);
        }
    }

    /** the players' pictures beside the server; none (and hosting goes on) when that can't be */
    private static PictureHost openPictures(int mainPort) {
        try {
            return new PictureHost(PictureHost.portFor(mainPort));
        } catch (IOException | RuntimeException | LinkageError e) {
            LOGGER.warn("Players' pictures aren't shared: " + e);
            return null;
        }
    }

    private HostedServer.Listener listener(int current, int mainPort) {
        return new HostedServer.Listener() {
            @Override
            public void preparingCards() {
                synchronized (HostService.this) {
                    if (generation == current && phase.equals("starting")) {
                        phase = "preparingCards";
                        message = "Preparing cards (first start takes a minute or two)…";
                        server = new HostStatus.Step("working", "Preparing cards (first start takes a minute or two)…");
                        publishLocked();
                    }
                }
            }

            @Override
            public void started() {
                synchronized (HostService.this) {
                    if (generation == current && (phase.equals("starting") || phase.equals("preparingCards"))) {
                        phase = "running";
                        message = "Hosting.";
                        server = new HostStatus.Step("ok", "Running on port " + mainPort + ".");
                        publishLocked();
                    }
                }
            }

            @Override
            public void ended(boolean failedToStart, int exitCode, String tail) {
                LOGGER.warn("The hosted server ended (exit " + exitCode + "):\n" + tail);
                fail(current, failedToStart
                        ? "The server couldn't start." + lastError(tail)
                        : "The server stopped unexpectedly" + (exitCode >= 0 ? " (exit code " + exitCode + ")." : "."),
                        "The server's log may say why. If it keeps happening, restart Archmage and host again.");
            }
        };
    }

    private static String lastError(String tail) {
        return Stream.of(tail.split("\n"))
                .filter(l -> l.startsWith("FATAL") || l.startsWith("ERROR"))
                .reduce((a, b) -> b)
                .map(l -> " " + l.replaceFirst("^\\w+\\s+\\S+\\s+\\S+\\s+", "").replaceFirst("\\s+=>\\[.*$", "").trim())
                .orElse("");
    }

    /** The server failed: removes the forwards, ends the process, and says so. */
    private void fail(int current, String why, String advice) {
        synchronized (this) {
            if (generation != current) {
                return;
            }
            phase = "failed";
            message = "The server couldn't start.";
            server = new HostStatus.Step("error", why);
            serverAdvice = advice;
            if (router.state().equals("working")) {
                router = new HostStatus.Step("idle", "Not checked.");
            }
            if (firewall.state().equals("working")) {
                firewall = new HostStatus.Step("idle", "Not checked.");
            }
            publishLocked();
        }
        worker.execute(this::teardown);
    }

    private void openRouter(int current, List<Integer> ports) {
        RouterPorts forwards = new RouterPorts(RouterPorts.lanDiscovery(), UpnpGateway.newHttpClient(), apply);
        synchronized (this) {
            if (generation != current) {
                return;
            }
            routerPorts = forwards;
        }
        RouterPorts.Outcome outcome = forwards.open(ports);
        synchronized (this) {
            if (generation != current) {
                // stopped meanwhile: the teardown may have run before these forwards were made
                steps.execute(forwards::close);
                return;
            }
            router = new HostStatus.Step(outcome.state(), outcome.message());
            routerAdvice = outcome.advice();
            externalAddress = outcome.externalAddress() == null || outcome.externalAddress().isEmpty()
                    ? null : outcome.externalAddress();
            internetReady = outcome.internetReady();
            if (outcome.lanAddress() != null) {
                List<String> reordered = new ArrayList<>(lanAddresses);
                reordered.remove(outcome.lanAddress());
                reordered.add(0, outcome.lanAddress());
                lanAddresses = List.copyOf(reordered);
            }
            publishLocked();
        }
    }

    private void openFirewall(int current, List<Integer> ports, Path java) {
        Firewall.Outcome outcome = Firewall.system(work, apply).allow(ports, java, waiting -> {
            synchronized (this) {
                if (generation == current) {
                    firewall = new HostStatus.Step("working", waiting);
                    publishLocked();
                }
            }
        });
        synchronized (this) {
            if (generation != current) {
                return;
            }
            firewall = new HostStatus.Step(outcome.state(), outcome.message());
            firewallAdvice = outcome.advice();
            publishLocked();
        }
    }

    private void teardown() {
        Hosting was = release();
        if (was.ports() != null) {
            was.ports().close();
        }
        if (was.server() != null) {
            was.server().stop();
        }
    }

    /** the bridge ends but hosting goes on: the server and forwards stay, the pictures go (served from here) */
    private void detach() {
        Hosting was = release();
        if (was.server() != null) {
            was.server().detach();
        }
    }

    private record Hosting(RouterPorts ports, HostedServer server) {
    }

    /** lets go of what this hosting ran: the pictures close (served from here); the rest is the caller's to end */
    private Hosting release() {
        Hosting was;
        PictureHost pictures;
        synchronized (this) {
            was = new Hosting(routerPorts, process);
            pictures = pictureHost;
            routerPorts = null;
            process = null;
            pictureHost = null;
        }
        if (pictures != null) {
            pictures.close();
        }
        return was;
    }

    private void renew() {
        RouterPorts ports;
        synchronized (this) {
            ports = routerPorts;
        }
        if (ports != null) {
            ports.renew();
        }
    }

    private void toIdle() {
        phase = "idle";
        message = "Not hosting.";
        server = NOT_RUNNING;
        router = NOT_CHECKED;
        firewall = NOT_CHECKED;
        externalAddress = null;
        internetReady = false;
        serverAdvice = null;
        routerAdvice = null;
        firewallAdvice = null;
    }

    /**
     * A port the server can bind on every interface. The JDK's default address reuse is the server's own: connections
     * of a server stopped a moment ago (TIME_WAIT) don't count, a listening program does.
     */
    private static boolean isFree(int port) {
        try (ServerSocket socket = new ServerSocket()) {
            socket.bind(new InetSocketAddress(port));
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private static InetAddress loopbackV6() {
        try {
            return InetAddress.getByAddress("localhost", new byte[]{0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1});
        } catch (java.net.UnknownHostException e) {
            throw new IllegalStateException(e);
        }
    }

    private HostStatus snapshot() {
        String advice = Stream.of(serverAdvice, routerAdvice, firewallAdvice)
                .filter(Objects::nonNull).collect(Collectors.joining("\n\n"));
        return new HostStatus(phase, message, server, router, firewall, lanAddresses, externalAddress, internetReady,
                port, secondaryPort, advice.isEmpty() ? null : advice, logFile);
    }

    /** under the lock, so events go out in the order the state changed */
    private void publishLocked() {
        publish.accept(snapshot());
    }
}
