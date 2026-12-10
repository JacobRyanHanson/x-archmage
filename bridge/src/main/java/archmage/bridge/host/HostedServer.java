package archmage.bridge.host;

import org.apache.log4j.Logger;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.management.ManagementFactory;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * The XMage server process: started with the bridge's own java from the hosted working directory, its console output
 * in {@code server.log} (watched for the startup milestones), its pid and ports in {@code server.pid}. It runs in a
 * session of its own (where the system has {@code setsid}), so it outlives the bridge: a restarted bridge takes it
 * over ({@link #adopt}) with its games, rather than starting another.
 */
public final class HostedServer {

    private static final Logger LOGGER = Logger.getLogger(HostedServer.class);

    /** the server's own reflection needs (the dev server's opens.txt): JBoss serialization on a modern JDK */
    static final List<String> ADD_OPENS = List.of(
            "java.base/java.io", "java.base/java.lang", "java.base/java.util", "java.base/java.lang.reflect",
            "java.base/java.util.concurrent", "java.base/java.net", "java.base/java.text");

    static final String STARTED = "Started MAGE server";
    /** RepositoryUtil's database stats on an empty card database: CardScanner fills it next */
    static final String BUILDING_CARDS = " - cards: updating";
    static final String NOT_STARTED = "Unable to start MAGE server";
    static final String FAILED = "Failed to start server";

    private static final Duration STOP_WAIT = Duration.ofSeconds(8);
    private static final int TAIL_LINES = 12;
    /** after a startup error, how long to keep reading the log for its details */
    private static final Duration FAILURE_GRACE = Duration.ofSeconds(1);

    /** What the server's log says as it starts. */
    public interface Listener {
        /** the card database is being built (the first start) */
        void preparingCards();

        /** the server listens */
        void started();

        /** the server reported a startup failure, or the process ended; {@code tail} is the end of its log */
        void ended(boolean failedToStart, int exitCode, String tail);
    }

    private final Path work;
    private final List<String> command;
    /** the server; the {@link Process} too when this bridge started it (it has the exit code) */
    private ProcessHandle process;
    private Process spawned;
    private volatile boolean stopping;

    public HostedServer(Path work, List<String> command) {
        this.work = work;
        this.command = command;
    }

    /**
     * {@code [setsid] java <opens> -Xmx… -Dfile.encoding=UTF-8 -Dremoting.bind_by_host=false -jar
     * <dist>/lib/mage-server-*.jar}; setsid (Linux) puts it in its own session, out of reach of a signal meant for the
     * bridge's (a terminal's Ctrl+C). Windows and macOS keep a child running when its parent ends anyway.
     */
    public static List<String> command(Path java, Path serverJar, long maxHeapMb) {
        return command(java, serverJar, maxHeapMb, SETSID);
    }

    static List<String> command(Path java, Path serverJar, long maxHeapMb, Path setsid) {
        List<String> command = new ArrayList<>();
        if (setsid != null) {
            command.add(setsid.toString());
        }
        command.add(java.toString());
        for (String open : ADD_OPENS) {
            command.add("--add-opens");
            command.add(open + "=ALL-UNNAMED");
        }
        command.add("-Xmx" + maxHeapMb + "m");
        command.add("-Dfile.encoding=UTF-8");
        command.add("-Dsun.jnu.encoding=UTF-8");
        // a server bound to 0.0.0.0 advertises its callback address as an IP rather than the host name (which other
        // computers can't resolve); Archmage clients connect to the address they dialled anyway (ControlSocketFactory)
        command.add("-Dremoting.bind_by_host=false");
        command.add("-jar");
        command.add(serverJar.toString());
        return command;
    }

    private static final Path SETSID = Stream.of("/usr/bin/setsid", "/bin/setsid")
            .map(Path::of).filter(Files::isExecutable).findFirst().orElse(null);

    /** The bridge's own java (a bundled runtime in releases; javaw.exe stays javaw.exe, so no console window opens). */
    public static Path java() {
        Optional<String> own = ProcessHandle.current().info().command();
        if (own.isPresent() && Files.isRegularFile(Path.of(own.get()))) {
            return Path.of(own.get());
        }
        boolean windows = System.getProperty("os.name", "").toLowerCase().startsWith("windows");
        return Path.of(System.getProperty("java.home"), "bin", windows ? "javaw.exe" : "java");
    }

    /** 2 GB on a computer with 8 GB or more (AI opponents are hungry), else 1 GB. */
    public static long maxHeapMb() {
        try {
            com.sun.management.OperatingSystemMXBean os =
                    (com.sun.management.OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
            return os.getTotalMemorySize() >= 8L * 1024 * 1024 * 1024 ? 2048 : 1024;
        } catch (RuntimeException | LinkageError e) {
            return 1024;
        }
    }

    public Path logFile() {
        return work.resolve("server.log");
    }

    private Path pidFile() {
        return work.resolve("server.pid");
    }

    /** The ports of the server a previous bridge left running, if one is still there and its pid file says. */
    public Optional<int[]> leftoverPorts() {
        if (leftover().isEmpty()) {
            return Optional.empty();
        }
        try {
            List<String> lines = Files.readAllLines(pidFile(), StandardCharsets.UTF_8);
            return lines.size() > 3
                    ? Optional.of(new int[]{Integer.parseInt(lines.get(2).trim()), Integer.parseInt(lines.get(3).trim())})
                    : Optional.empty();
        } catch (IOException | RuntimeException e) {
            return Optional.empty();
        }
    }

    /**
     * Takes over the server a previous bridge left running ({@link #leftoverPorts} said it is there): its log is read
     * from the start, so the listener hears it started (or is still starting) as on a start of our own.
     */
    public synchronized boolean adopt(Listener listener) {
        Optional<ProcessHandle> leftover = leftover();
        if (leftover.isEmpty()) {
            return false;
        }
        stopping = false;
        process = leftover.get();
        spawned = null;
        LOGGER.info("Took over the hosted server an earlier run left (pid " + process.pid() + ")");
        watchLog(process, null, listener);
        return true;
    }

    /** Stops a server a previous bridge left running (its pid file names it, with its start time). */
    public void stopLeftover() {
        Optional<ProcessHandle> leftover = leftover();
        if (leftover.isPresent()) {
            LOGGER.info("Stopping the hosted server left by an earlier run (pid " + leftover.get().pid() + ")");
            destroyTree(leftover.get());
        }
        try {
            Files.deleteIfExists(pidFile());
        } catch (IOException ignored) {
            // written again on start
        }
    }

    /** The process the pid file names, if it is still the same process (same start time, a java mage-server). */
    Optional<ProcessHandle> leftover() {
        try {
            if (!Files.isRegularFile(pidFile())) {
                return Optional.empty();
            }
            List<String> lines = Files.readAllLines(pidFile(), StandardCharsets.UTF_8);
            long pid = Long.parseLong(lines.get(0).trim());
            Optional<Instant> started = lines.size() > 1 && !lines.get(1).isBlank()
                    ? Optional.of(Instant.ofEpochMilli(Long.parseLong(lines.get(1).trim()))) : Optional.empty();
            return ProcessHandle.of(pid).filter(ProcessHandle::isAlive).filter(p -> isSame(p, started));
        } catch (IOException | RuntimeException e) {
            return Optional.empty();
        }
    }

    private static boolean isSame(ProcessHandle process, Optional<Instant> started) {
        Optional<Instant> actual = process.info().startInstant();
        if (started.isPresent() && actual.isPresent()) {
            return Math.abs(actual.get().toEpochMilli() - started.get().toEpochMilli()) < 1000;
        }
        return process.info().commandLine().map(c -> c.contains("mage-server")).orElse(false);
    }

    /** Starts the server on these ports (for the pid file) and watches its log on a daemon thread. */
    public synchronized void start(Listener listener, int port, int secondaryPort) throws IOException {
        Files.createDirectories(work);
        Path log = logFile();
        ProcessBuilder builder = new ProcessBuilder(command)
                .directory(work.toFile())
                .redirectErrorStream(true)
                .redirectOutput(ProcessBuilder.Redirect.to(log.toFile()))
                .redirectInput(ProcessBuilder.Redirect.PIPE);
        stopping = false;
        spawned = builder.start();
        spawned.getOutputStream().close();
        process = spawned.toHandle();
        String startInstant = process.info().startInstant().map(i -> String.valueOf(i.toEpochMilli())).orElse("");
        Files.writeString(pidFile(), process.pid() + "\n" + startInstant + "\n" + port + "\n" + secondaryPort + "\n",
                StandardCharsets.UTF_8);
        LOGGER.info("Hosted server started (pid " + process.pid() + "): " + String.join(" ", command));
        watchLog(process, spawned, listener);
    }

    private void watchLog(ProcessHandle watched, Process exitCode, Listener listener) {
        Thread watcher = new Thread(() -> watch(watched, exitCode, logFile(), listener), "archmage-host-log");
        watcher.setDaemon(true);
        watcher.start();
    }

    public synchronized boolean isAlive() {
        return process != null && process.isAlive();
    }

    /** Leaves the server running (the bridge is ending, not hosting): the next bridge takes it over. */
    public synchronized void detach() {
        stopping = true;
        process = null;
        spawned = null;
    }

    /** Stops the server and everything it started, waiting a little for a clean exit. */
    public void stop() {
        ProcessHandle running;
        synchronized (this) {
            stopping = true;
            running = process;
            process = null;
            spawned = null;
        }
        if (running != null) {
            destroyTree(running);
        }
        try {
            Files.deleteIfExists(pidFile());
        } catch (IOException ignored) {
            // the next start checks the process behind it anyway
        }
    }

    private static void destroyTree(ProcessHandle root) {
        List<ProcessHandle> all = new ArrayList<>();
        root.descendants().forEach(all::add);
        all.add(root);
        all.forEach(ProcessHandle::destroy);
        for (ProcessHandle p : all) {
            try {
                p.onExit().get(STOP_WAIT.toMillis(), TimeUnit.MILLISECONDS);
            } catch (Exception e) {
                p.destroyForcibly();
            }
        }
    }

    /** Follows the log as the process writes it, line by line, until the process has ended and the log is read. */
    private void watch(ProcessHandle watched, Process exitCode, Path log, Listener listener) {
        Deque<String> tail = new ArrayDeque<>();
        boolean started = false;
        boolean failed = false;
        long failedAt = 0;
        try (InputStream in = Files.newInputStream(log)) {
            ByteArrayOutputStream line = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            while (true) {
                int read = in.read(buffer);
                if (read < 0) {
                    if (!watched.isAlive()) {
                        // the last bytes were written before it exited: one more read takes them
                        int last = in.read(buffer);
                        if (last <= 0) {
                            break;
                        }
                        read = last;
                    } else if (failed && System.nanoTime() - failedAt > FAILURE_GRACE.toNanos()) {
                        break; // a server that couldn't start may linger: its error (and stack) is in, report it
                    } else if (started) {
                        // up and running: nothing more to look for until it ends, so no more following the log; once
                        // it has ended, the rest is read for its last lines
                        try {
                            watched.onExit().get();
                        } catch (java.util.concurrent.ExecutionException e) {
                            // ended all the same
                        }
                        continue;
                    } else {
                        Thread.sleep(200); // starting: the log is followed until it says how that went
                        continue;
                    }
                }
                for (int i = 0; i < read; i++) {
                    if (buffer[i] != '\n') {
                        line.write(buffer[i]);
                        continue;
                    }
                    String text = line.toString(StandardCharsets.UTF_8);
                    line.reset();
                    tail.addLast(text.stripTrailing());
                    if (tail.size() > TAIL_LINES) {
                        tail.removeFirst();
                    }
                    if (!started && text.contains(BUILDING_CARDS)) {
                        listener.preparingCards();
                    } else if (!started && text.contains(STARTED)) {
                        started = true;
                        listener.started();
                    } else if (!started && (text.contains(NOT_STARTED) || text.contains(FAILED))) {
                        failed = true;
                        failedAt = System.nanoTime();
                    }
                }
            }
        } catch (IOException e) {
            LOGGER.warn("Couldn't follow the hosted server's log: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return;
        }
        int exit = -1;
        if (!failed) {
            try {
                if (exitCode != null) {
                    exit = exitCode.waitFor();
                } else {
                    watched.onExit().get();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (java.util.concurrent.ExecutionException e) {
                // ended all the same
            }
        }
        if (!stopping) {
            listener.ended(failed || !started, exit, String.join("\n", tail));
        }
    }
}
