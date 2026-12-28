package archmage.bridge;

import org.apache.log4j.Logger;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

/**
 * The bridge's life as a desktop app ({@code --app}, how the release launcher starts it): one instance per port, a
 * tray icon, a Quit action, and an exit once no browser tab has been connected for a while and nothing else needs
 * the bridge (see {@link #keepAlive}). Without {@code --app} (development, {@code make run}) none of this applies and
 * the bridge runs until it is stopped.
 * <p>
 * Every exit goes through {@link System#exit}, so shutdown hooks run (H2 closes the card database, a hosted server is
 * stopped by its own hook).
 */
public final class AppLifecycle {

    private static final Logger LOGGER = Logger.getLogger(AppLifecycle.class);

    /** The command-line flag the launcher passes. */
    public static final String APP_FLAG = "--app";
    /** System property: seconds without a connected UI before an app-mode bridge exits (default 180). */
    public static final String IDLE_EXIT_PROPERTY = "archmage.idleExitSeconds";
    private static final long DEFAULT_IDLE_EXIT_SECONDS = 180;
    /** exit status when another process already holds the port (the launcher then opens the running bridge) */
    public static final int EXIT_PORT_IN_USE = 3;
    /** System property the launcher sets: a loopback port it listens on, told once the bridge is listening */
    public static final String READY_PORT_PROPERTY = "archmage.readyPort";

    private static final List<BooleanSupplier> KEEP_ALIVE = new CopyOnWriteArrayList<>();
    private static final AtomicBoolean QUITTING = new AtomicBoolean();
    private static volatile boolean appMode;
    /* the idle exit (app mode): a deadline armed when nothing needs the bridge, cancelled when something does */
    private static BooleanSupplier clients = () -> false; // guarded by AppLifecycle.class
    private static ScheduledExecutorService idleTimer; // guarded by AppLifecycle.class
    private static ScheduledFuture<?> idleExit; // guarded by AppLifecycle.class
    private static long idleSeconds; // guarded by AppLifecycle.class

    private AppLifecycle() {
    }

    /**
     * True once the app is ending on purpose (Quit, or the idle exit): a hosted server ends with it. Any other end (a
     * signal, a restart, an update) leaves the server running for the next bridge to take over.
     */
    public static boolean isQuitting() {
        return QUITTING.get();
    }

    /** True when the bridge runs as the desktop app (started with {@code --app}). */
    public static boolean isAppMode() {
        return appMode;
    }

    /**
     * Keeps an app-mode bridge running while {@code stillNeeded} answers true, even with no UI connected (e.g. the
     * first card database build; a hosted server doesn't keep it: it ends with the app). Asked when the bridge may
     * have gone idle, so it must be quick; whoever owns it calls {@link #activityChanged} when its answer may have
     * turned false. It
     * may be registered at any time and is never removed. A supplier that throws counts as not needed.
     */
    public static void keepAlive(BooleanSupplier stillNeeded) {
        KEEP_ALIVE.add(stillNeeded);
    }

    /**
     * Ends an app-mode bridge (the UI's Quit and the tray's Quit): exits on another thread a moment later, so the
     * caller's reply still reaches the UI. Returns false, and does nothing, when not in app mode: a development
     * bridge is not the UI's to stop.
     */
    public static boolean quit() {
        if (!appMode) {
            return false;
        }
        exit("quit requested", 0);
        return true;
    }

    /**
     * Ends an app-mode bridge for an update: the updater's helper waits for this process to end, swaps the install
     * folder for the new version and starts it. Does nothing when not in app mode.
     */
    public static void exitForUpdate() {
        if (appMode) {
            exit("updating to a new version", 0);
        }
    }

    /**
     * {@code GET /api/health}: {@code {"app":"archmage","appMode":…,"pid":…}}, at once, before the card database is
     * ready. The launcher checks {@code app} to tell an Archmage bridge from another program on the port; the release
     * smoke test stops the bridge by {@code pid}.
     */
    static String healthJson() {
        return Json.GSON.toJson(Map.of("app", "archmage", "appMode", appMode, "pid", ProcessHandle.current().pid()));
    }

    /**
     * Call first in main. In app mode, exits at once (status {@link #EXIT_PORT_IN_USE}) when the port is taken, before
     * the card database is opened: the port bind is the single-instance lock, and two bridges must not share a data
     * directory. Javalin's own bind is the real lock; this check only fails early.
     */
    static void begin(String[] args, int port) {
        appMode = Arrays.asList(args).contains(APP_FLAG);
        if (!appMode) {
            return;
        }
        try (ServerSocket probe = new ServerSocket()) {
            probe.bind(new InetSocketAddress(InetAddress.getLoopbackAddress(), port));
        } catch (IOException e) {
            LOGGER.error("Port " + port + " is already in use (another Archmage running?): " + e.getMessage());
            System.exit(EXIT_PORT_IN_USE);
        }
    }

    /**
     * Call once the bridge is listening. Tells the launcher that started it (if any) that it is up. In app mode,
     * shows the tray icon and arms the idle exit: {@code hasClients} answers whether any UI socket is connected.
     */
    static void started(int port, BooleanSupplier hasClients) {
        tellLauncher();
        if (!appMode) {
            return;
        }
        AppTray.install("http://127.0.0.1:" + port + "/");
        long seconds = Long.getLong(IDLE_EXIT_PROPERTY, DEFAULT_IDLE_EXIT_SECONDS);
        if (seconds <= 0) {
            return;
        }
        synchronized (AppLifecycle.class) {
            clients = hasClients;
            idleSeconds = seconds;
            idleTimer = Executors.newSingleThreadScheduledExecutor(Threads.daemon("archmage-idle"));
        }
        activityChanged();
        LOGGER.info("App mode: exits after " + seconds + "s with no UI connected");
    }

    /** the launcher waits on a loopback port for this instead of asking the bridge's port again and again */
    private static void tellLauncher() {
        String readyPort = System.getProperty(READY_PORT_PROPERTY);
        if (readyPort == null) {
            return;
        }
        try (Socket launcher = new Socket(InetAddress.getLoopbackAddress(), Integer.parseInt(readyPort))) {
            launcher.getOutputStream().write('\n');
        } catch (IOException | NumberFormatException e) {
            LOGGER.warn("Couldn't tell the launcher the bridge is up: " + e.getMessage());
        }
    }

    /**
     * A UI connected or left, or a keep-alive may have ended: arms the idle exit when nothing needs the bridge (it
     * exits {@code idleSeconds} later unless something does by then), and cancels it when something does.
     */
    static synchronized void activityChanged() {
        if (idleTimer == null) {
            return;
        }
        if (clients.getAsBoolean() || anyKeepAlive()) {
            if (idleExit != null) {
                idleExit.cancel(false);
                idleExit = null;
            }
        } else if (idleExit == null) {
            idleExit = idleTimer.schedule(AppLifecycle::idleDeadline, idleSeconds, TimeUnit.SECONDS);
        }
    }

    private static synchronized void idleDeadline() {
        idleExit = null;
        if (!clients.getAsBoolean() && !anyKeepAlive()) {
            exit("no UI connected for " + idleSeconds + "s", 0);
        }
        // else something needs it after all: the end of that calls activityChanged again
    }

    private static boolean anyKeepAlive() {
        for (BooleanSupplier supplier : KEEP_ALIVE) {
            try {
                if (supplier.getAsBoolean()) {
                    return true;
                }
            } catch (RuntimeException e) {
                LOGGER.warn("Keep-alive check failed: " + e);
            }
        }
        return false;
    }

    private static void exit(String reason, int status) {
        if (!QUITTING.compareAndSet(false, true)) {
            return;
        }
        LOGGER.info("Archmage bridge exiting: " + reason);
        Thread exiter = new Thread(() -> {
            try {
                Thread.sleep(250);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            System.exit(status);
        }, "archmage-exit");
        exiter.start();
    }
}
