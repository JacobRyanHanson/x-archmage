package archmage.bridge.launcher;

import archmage.bridge.launcher.Browser.Os;

import javax.swing.JOptionPane;
import javax.swing.UIManager;
import javax.swing.UnsupportedLookAndFeelException;
import java.awt.GraphicsEnvironment;
import java.awt.SplashScreen;
import java.io.IOException;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * The release's double-click entry point (the jpackage launcher's main class): makes sure an Archmage bridge is
 * running on 127.0.0.1 and opens it in the default browser, then exits.
 * <p>
 * The bridge runs as a separate, detached JVM from the bundled runtime ({@code javaw} on Windows: no console; no Dock
 * icon on macOS), started with {@code --app} so it shows a tray icon and exits by itself once no browser tab has
 * been connected for a while. Its working directory is the per-user data directory (card database, images, decks).
 * If a bridge already answers on the port, the launcher only opens the browser.
 * <p>
 * Environment overrides, for testing and unusual setups: {@code ARCHMAGE_PORT} (default 17380),
 * {@code ARCHMAGE_NO_BROWSER=1}, {@code ARCHMAGE_DATA_DIR}, {@code ARCHMAGE_IDLE_EXIT_SECONDS} and
 * {@code ARCHMAGE_JAVA_OPTIONS} (extra JVM options for the bridge, space separated).
 */
public final class Launcher {

    static final int DEFAULT_PORT = 17380;
    /** generous: the first start on a slow disk, with an antivirus scanning the jar */
    private static final long START_TIMEOUT_MILLIS = 180_000;
    private static final long POLL_MILLIS = 300;
    /** the bridge's exit status when the port is taken (AppLifecycle.EXIT_PORT_IN_USE): another one is starting */
    private static final int EXIT_PORT_IN_USE = 3;
    /** the bridge tells this loopback port when it is listening (AppLifecycle.READY_PORT_PROPERTY) */
    private static final String READY_PORT_PROPERTY = "archmage.readyPort";

    private final Map<String, String> env = System.getenv();
    private Path launcherLog;

    private Launcher() {
    }

    public static void main(String[] args) {
        Launcher launcher = new Launcher();
        int status = 0;
        try {
            launcher.run();
        } catch (LaunchFailure e) {
            launcher.fail(e.getMessage(), e.logFile);
            status = 1;
        } catch (Exception | Error e) {
            StringWriter trace = new StringWriter();
            e.printStackTrace(new PrintWriter(trace));
            launcher.log(trace.toString());
            launcher.fail("Archmage could not start: " + e, launcher.launcherLog);
            status = 1;
        }
        System.exit(status);
    }

    private void run() throws IOException, InterruptedException {
        Path jar = ownJar();
        Path home = jar.getParent();
        Path data = dataDirectory();
        Path logs = data.resolve("logs");
        Files.createDirectories(logs);
        launcherLog = logs.resolve("launcher.log");
        Files.writeString(launcherLog, "");
        log("Archmage launcher " + LocalDateTime.now() + "\n  home: " + home + "\n  data: " + data);

        if (Os.current() == Os.LINUX) {
            linuxMenuEntry();
        }
        int port = port();
        String url = "http://127.0.0.1:" + port + "/";
        Health health = Health.check(port, 2000);
        if (health == Health.NO_ANSWER) {
            health = Health.check(port, 8000); // a busy bridge; give it longer before blaming another program
        }
        if (health == Health.OURS) {
            log("Archmage is already running on " + url);
            openBrowser(url, null);
            return;
        }
        if (health != Health.FREE) {
            throw portTaken(port, launcherLog);
        }

        Path bridgeLog = logs.resolve("bridge.log");
        rotate(bridgeLog);
        Process bridge;
        // the bridge says when it is listening (a connection to this port), or it ends: no asking again and again
        try (ServerSocket ready = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            bridge = startBridge(jar, home, data, port, bridgeLog, ready.getLocalPort());
            CompletableFuture<Void> told = CompletableFuture.runAsync(() -> {
                try (Socket ignored = ready.accept()) {
                    // the bridge is listening
                } catch (IOException e) {
                    // closed: the launcher has stopped waiting
                }
            });
            try {
                CompletableFuture.anyOf(told, bridge.onExit()).get(START_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS);
            } catch (TimeoutException e) {
                throw new LaunchFailure("Archmage is taking unusually long to start. It may still come up:"
                        + " try opening it again in a minute.", bridgeLog);
            } catch (ExecutionException e) {
                throw new IOException(e.getCause());
            }
        }
        if (bridge.isAlive()) {
            health = Health.check(port, 2000);
            if (health == Health.FOREIGN) {
                throw portTaken(port, bridgeLog);
            }
        } else {
            // another program took the port meanwhile, or another launcher started a bridge at the same moment (ours
            // then exits: port in use)
            if (bridge.exitValue() == EXIT_PORT_IN_USE && Health.check(port, 2000) == Health.FOREIGN) {
                throw portTaken(port, bridgeLog);
            }
            if (awaitOurs(port, bridge.exitValue() == EXIT_PORT_IN_USE ? 30_000 : 3_000)) {
                log("Another Archmage started at the same time; using it");
                openBrowser(url, null);
                return;
            }
            throw new LaunchFailure("Archmage stopped while starting (exit status " + bridge.exitValue()
                    + ").", bridgeLog);
        }
        log("Bridge is up on " + url + " (pid " + bridge.pid() + ")");
        openBrowser(url, bridge);
    }

    private void openBrowser(String url, Process startedBridge) throws InterruptedException {
        if ("1".equals(env.get("ARCHMAGE_NO_BROWSER"))) {
            log("ARCHMAGE_NO_BROWSER=1: not opening " + url);
        } else if (!Browser.open(url)) {
            closeSplash();
            message("Archmage is running. Open this address in your web browser:\n\n" + url);
        }
        closeSplash();
        if (startedBridge != null && Os.current() == Os.WINDOWS) {
            // The Windows jpackage launcher may run this JVM in a kill-on-close job object (when it has to restart
            // itself to find the bundled C runtime), which would take the bridge down with us. Stay, invisibly,
            // until the bridge exits by itself.
            startedBridge.waitFor();
        }
    }

    /** Starts the bridge JVM, detached, with the data directory as its working directory. */
    private Process startBridge(Path jar, Path home, Path data, int port, Path bridgeLog, int readyPort)
            throws IOException {
        Os os = Os.current();
        Path javaHome = Path.of(System.getProperty("java.home"));
        Path java = javaHome.resolve("bin").resolve(os == Os.WINDOWS ? "javaw.exe" : "java");
        if (!Files.isRegularFile(java)) {
            java = javaHome.resolve("bin").resolve(os == Os.WINDOWS ? "java.exe" : "java");
        }
        if (!Files.isRegularFile(java)) {
            throw new LaunchFailure("The bundled Java runtime is incomplete (no " + java + ").\n\n"
                    + "Download Archmage again and extract the whole archive.", launcherLog);
        }
        List<String> command = new ArrayList<>();
        if (os == Os.LINUX) {
            detacher("/usr/bin/setsid", "/bin/setsid").ifPresent(command::add); // survive the terminal closing
        } else if (os == Os.MAC) {
            detacher("/usr/bin/nohup").ifPresent(command::add);
        }
        command.add(java.toString());
        if (os == Os.MAC) {
            command.add("-Dapple.awt.UIElement=true"); // menu bar icon only, no Dock icon
        }
        command.add("-Darchmage.home=" + home);
        // the installed version and launcher, for the bridge's updater (update.Updater)
        String version = System.getProperty("jpackage.app-version");
        String appPath = System.getProperty("jpackage.app-path");
        if (version != null && appPath != null) {
            command.add("-Darchmage.version=" + version);
            command.add("-Darchmage.appPath=" + appPath);
        }
        command.add("-Darchmage.serverDist=" + home.resolve("server"));
        String idle = env.get("ARCHMAGE_IDLE_EXIT_SECONDS");
        if (idle != null && idle.matches("\\d+")) {
            command.add("-Darchmage.idleExitSeconds=" + idle);
        }
        String extra = env.get("ARCHMAGE_JAVA_OPTIONS");
        if (extra != null && !extra.isBlank()) {
            command.addAll(List.of(extra.trim().split("\\s+")));
        }
        command.add("-D" + READY_PORT_PROPERTY + "=" + readyPort);
        command.add("-jar");
        command.add(jar.toString());
        command.add("--app");
        if (port != DEFAULT_PORT) {
            command.add("--port");
            command.add(String.valueOf(port));
        }
        Files.writeString(bridgeLog, "Archmage bridge started by the launcher " + LocalDateTime.now() + "\n"
                + String.join(" ", command) + "\n\n", StandardCharsets.UTF_8);
        log("Starting: " + String.join(" ", command));
        ProcessBuilder builder = new ProcessBuilder(command)
                .directory(data.toFile())
                .redirectInput(ProcessBuilder.Redirect.from(Os.nullFile()))
                .redirectOutput(ProcessBuilder.Redirect.appendTo(bridgeLog.toFile()))
                .redirectErrorStream(true);
        return builder.start();
    }

    private static Optional<String> detacher(String... candidates) {
        for (String candidate : candidates) {
            if (Files.isExecutable(Path.of(candidate))) {
                return Optional.of(candidate);
            }
        }
        return Optional.empty();
    }

    private static LaunchFailure portTaken(int port, Path logFile) {
        return new LaunchFailure("Port " + port + " on this computer is used by another program, so Archmage cannot"
                + " start.\n\nClose that program and try again.", logFile);
    }

    private static boolean awaitOurs(int port, long millis) throws InterruptedException {
        long deadline = System.currentTimeMillis() + millis;
        do {
            if (Health.check(port, 2000) == Health.OURS) {
                return true;
            }
            Thread.sleep(POLL_MILLIS);
        } while (System.currentTimeMillis() < deadline);
        return false;
    }

    /** Keeps the previous run's log as {@code bridge.log.1}. */
    private static void rotate(Path log) {
        try {
            if (Files.exists(log)) {
                Files.move(log, log.resolveSibling(log.getFileName() + ".1"), StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            // a log still held open (Windows) is simply overwritten
        }
    }

    /** The jar this class was loaded from: the install's archmage-bridge.jar, next to server/. */
    private Path ownJar() {
        try {
            Path jar = Path.of(Launcher.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            if (Files.isRegularFile(jar)) {
                return jar.toAbsolutePath();
            }
        } catch (URISyntaxException | RuntimeException e) {
            log("Could not locate the launcher jar: " + e);
        }
        // jpackage's launcher sets jpackage.app-path to the native launcher; the jar is in its app/ directory
        String appPath = System.getProperty("jpackage.app-path");
        if (appPath != null) {
            Path launcher = Path.of(appPath).toAbsolutePath();
            for (Path candidate : List.of(
                    launcher.resolveSibling("app"),                                  // Windows
                    launcher.getParent().resolveSibling("lib").resolve("app"),        // Linux
                    launcher.getParent().resolveSibling("app"))) {                    // macOS (Contents/app)
                Path jar = candidate.resolve("archmage-bridge.jar");
                if (Files.isRegularFile(jar)) {
                    return jar;
                }
            }
        }
        throw new LaunchFailure("Archmage's files are incomplete (archmage-bridge.jar not found).\n\n"
                + "Download Archmage again and extract the whole archive.", null);
    }

    /**
     * The per-user data directory: {@code %LOCALAPPDATA%\Archmage}, {@code ~/Library/Application Support/Archmage},
     * or {@code $XDG_DATA_HOME/Archmage} ({@code ~/.local/share/Archmage}).
     */
    private Path dataDirectory() {
        String override = env.get("ARCHMAGE_DATA_DIR");
        if (override != null && !override.isBlank()) {
            return Path.of(override).toAbsolutePath();
        }
        Path userHome = Path.of(System.getProperty("user.home"));
        return switch (Os.current()) {
            case WINDOWS -> {
                String local = env.get("LOCALAPPDATA");
                yield (local != null && !local.isBlank() ? Path.of(local) : userHome.resolve("AppData").resolve("Local"))
                        .resolve("Archmage");
            }
            case MAC -> userHome.resolve("Library").resolve("Application Support").resolve("Archmage");
            case LINUX -> {
                String xdg = env.get("XDG_DATA_HOME");
                yield (xdg != null && Path.of(xdg).isAbsolute() ? Path.of(xdg)
                        : userHome.resolve(".local").resolve("share")).resolve("Archmage");
            }
        };
    }

    /**
     * Linux: keeps an application-menu entry ({@code $XDG_DATA_HOME/applications/archmage.desktop}) pointing at this
     * install, so Archmage shows up in the desktop's app menu after its first start. A .desktop file cannot point at
     * a relative path, which is why the one in the download only works where the desktop supplies its location. The
     * entry's TryExec hides it again once this folder is deleted. Best effort: errors are only logged.
     */
    private void linuxMenuEntry() {
        String appPath = System.getProperty("jpackage.app-path");
        if (appPath == null || "1".equals(env.get("ARCHMAGE_NO_MENU_ENTRY"))) {
            return; // not started from the release launcher
        }
        try {
            Path exe = Path.of(appPath).toRealPath();
            Path icon = exe.getParent().resolveSibling("lib").resolve("Archmage.png");
            String xdg = env.get("XDG_DATA_HOME");
            Path apps = (xdg != null && Path.of(xdg).isAbsolute() ? Path.of(xdg)
                    : Path.of(System.getProperty("user.home"), ".local", "share")).resolve("applications");
            String entry = "[Desktop Entry]\n"
                    + "Type=Application\n"
                    + "Name=Archmage\n"
                    + "GenericName=Card Game\n"
                    + "Comment=Play Magic with friends in your browser\n"
                    + "Exec=" + desktopExecQuote(exe.toString()) + "\n"
                    + "TryExec=" + desktopString(exe.toString()) + "\n"
                    + (Files.isRegularFile(icon) ? "Icon=" + desktopString(icon.toString()) + "\n" : "")
                    + "Terminal=false\n"
                    + "Categories=Game;CardGame;\n"
                    + "StartupNotify=false\n";
            Path file = apps.resolve("archmage.desktop");
            if (Files.isRegularFile(file) && Files.readString(file).equals(entry)) {
                return;
            }
            Files.createDirectories(apps);
            Files.writeString(file, entry, StandardCharsets.UTF_8);
            log("Application menu entry: " + file);
        } catch (IOException | RuntimeException e) {
            log("Could not write the application menu entry: " + e);
        }
    }

    /** A desktop entry string value: backslashes escaped, no line breaks. */
    private static String desktopString(String value) {
        return value.replace("\\", "\\\\").replace("\n", " ");
    }

    /** One Exec argument: double-quoted with its reserved characters escaped, then escaped as a string value. */
    private static String desktopExecQuote(String argument) {
        StringBuilder quoted = new StringBuilder("\"");
        for (char c : argument.toCharArray()) {
            if (c == '"' || c == '`' || c == '$' || c == '\\') {
                quoted.append('\\');
            }
            quoted.append(c == '%' ? "%%" : String.valueOf(c));
        }
        return desktopString(quoted.append('"').toString());
    }

    private int port() {
        String value = env.get("ARCHMAGE_PORT");
        if (value == null || value.isBlank()) {
            return DEFAULT_PORT;
        }
        try {
            int port = Integer.parseInt(value.trim());
            if (port > 0 && port < 65536) {
                return port;
            }
        } catch (NumberFormatException e) {
            // reported below
        }
        throw new LaunchFailure("ARCHMAGE_PORT is not a port number: " + value, null);
    }

    private void log(String line) {
        System.err.println(line);
        if (launcherLog != null) {
            try {
                Files.writeString(launcherLog, line + "\n", StandardCharsets.UTF_8, StandardOpenOption.APPEND);
            } catch (IOException e) {
                // stderr has it
            }
        }
    }

    private void fail(String message, Path logFile) {
        log("ERROR: " + message);
        closeSplash();
        String text = message + (logFile != null ? "\n\nDetails are in the log:\n" + logFile : "");
        if (GraphicsEnvironment.isHeadless()) {
            return;
        }
        try {
            nativeLookAndFeel();
            Object[] options = logFile != null ? new Object[]{"Show log", "Close"} : new Object[]{"Close"};
            int choice = JOptionPane.showOptionDialog(null, text, "Archmage", JOptionPane.DEFAULT_OPTION,
                    JOptionPane.ERROR_MESSAGE, null, options, options[options.length - 1]);
            if (logFile != null && choice == 0) {
                Browser.open(logFile.toUri().toString());
            }
        } catch (RuntimeException | LinkageError e) {
            System.err.println("Could not show the error dialog: " + e);
        }
    }

    private void message(String text) {
        log(text);
        if (!GraphicsEnvironment.isHeadless()) {
            try {
                nativeLookAndFeel();
                JOptionPane.showMessageDialog(null, text, "Archmage", JOptionPane.INFORMATION_MESSAGE);
            } catch (RuntimeException | LinkageError e) {
                System.err.println("Could not show the message: " + e);
            }
        }
    }

    /** Dialogs in the OS's own look (Windows, macOS, GTK) rather than Swing's. */
    private static void nativeLookAndFeel() {
        try {
            UIManager.setLookAndFeel(UIManager.getSystemLookAndFeelClassName());
        } catch (ReflectiveOperationException | UnsupportedLookAndFeelException | RuntimeException e) {
            // Swing's default look
        }
    }

    private static void closeSplash() {
        try {
            SplashScreen splash = SplashScreen.getSplashScreen();
            if (splash != null && splash.isVisible()) {
                splash.close();
            }
        } catch (RuntimeException | LinkageError e) {
            // no splash
        }
    }

    /** What answers on the bridge port. */
    enum Health {
        /** an Archmage bridge ({@code /api/health} says so) */
        OURS,
        /** nothing listens */
        FREE,
        /** something else answers HTTP */
        FOREIGN,
        /** something accepts connections but gives no usable answer in time */
        NO_ANSWER;

        static Health check(int port, int timeoutMillis) {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) URI.create("http://127.0.0.1:" + port + "/api/health").toURL()
                        .openConnection(Proxy.NO_PROXY);
                connection.setConnectTimeout(timeoutMillis);
                connection.setReadTimeout(timeoutMillis);
                connection.setUseCaches(false);
                int status = connection.getResponseCode();
                if (status != 200) {
                    return FOREIGN;
                }
                try (InputStream in = connection.getInputStream()) {
                    String body = new String(in.readNBytes(4096), StandardCharsets.UTF_8);
                    return body.replace(" ", "").contains("\"app\":\"archmage\"") ? OURS : FOREIGN;
                }
            } catch (ConnectException e) {
                return FREE;
            } catch (IOException | RuntimeException e) {
                return NO_ANSWER;
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        }
    }

    /** A start-up problem the user can act on: shown as is, with the log to look at. */
    private static final class LaunchFailure extends RuntimeException {
        private final transient Path logFile;

        LaunchFailure(String message, Path logFile) {
            super(message);
            this.logFile = logFile;
        }
    }
}
