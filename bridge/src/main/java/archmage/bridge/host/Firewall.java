package archmage.bridge.host;

import org.apache.log4j.Logger;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * Lets the hosted server's ports in through this computer's firewall, asking the OS for elevation where it needs it:
 * <ul>
 * <li>Windows: an inbound TCP rule "Archmage server" for both ports, added by an elevated {@code netsh} (UAC);</li>
 * <li>Linux: {@code ufw allow} or {@code firewall-cmd --add-port} (runtime and permanent) through {@code pkexec}, when
 *     ufw or firewalld is active; nothing otherwise;</li>
 * <li>macOS: when the application firewall is on, {@code socketfilterfw --add/--unblockapp} for the server's java,
 *     through an administrator prompt.</li>
 * </ul>
 * A declined prompt isn't fatal: the outcome says what to do instead. In test mode ({@code apply} false) it only
 * reads the firewall's state and says what it would have run. The scripts in {@code release/scripts} do the same by hand.
 */
public final class Firewall {

    private static final Logger LOGGER = Logger.getLogger(Firewall.class);

    public static final String RULE_NAME = "Archmage server";
    static final String SOCKETFILTERFW = "/usr/libexec/ApplicationFirewall/socketfilterfw";
    private static final Duration CHECK_TIMEOUT = Duration.ofSeconds(15);
    /** long enough for someone to read the prompt and type a password */
    private static final Duration PROMPT_TIMEOUT = Duration.ofMinutes(3);
    /** ERROR_CANCELLED, which the Windows script returns when UAC is declined */
    static final int WINDOWS_CANCELLED = 1223;

    public enum Os {
        WINDOWS, LINUX, MAC, OTHER;

        public static Os current() {
            String name = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            if (name.startsWith("windows")) {
                return WINDOWS;
            }
            if (name.startsWith("mac")) {
                return MAC;
            }
            if (name.contains("linux")) {
                return LINUX;
            }
            return OTHER;
        }
    }

    /** How the firewall step went: a step state, its message, and advice when something is left to do. */
    public record Outcome(String state, String message, String advice) {
    }

    /** Hooks the outcome-in-progress messages ("waiting for your permission") back to the host panel. */
    public interface Progress {
        void update(String message);
    }

    private final Os os;
    private final CommandRunner runner;
    private final Predicate<Path> exists;
    private final FileReader files;
    private final Path stateDir;
    private final boolean apply;

    /** Reads a small file as text; injected for tests. */
    @FunctionalInterface
    public interface FileReader {
        String read(Path path) throws IOException;
    }

    public Firewall(Os os, CommandRunner runner, Predicate<Path> exists, FileReader files, Path stateDir, boolean apply) {
        this.os = os;
        this.runner = runner;
        this.exists = exists;
        this.files = files;
        this.stateDir = stateDir;
        this.apply = apply;
    }

    public static Firewall system(Path stateDir, boolean apply) {
        return new Firewall(Os.current(), CommandRunner.SYSTEM, Files::exists,
                path -> Files.readString(path, StandardCharsets.UTF_8), stateDir, apply);
    }

    /** Opens {@code port} and {@code secondaryPort} (TCP, inbound) for the server run by {@code java}. */
    public Outcome allow(int port, int secondaryPort, Path java, Progress progress) {
        try {
            switch (os) {
                case WINDOWS:
                    return windows(port, secondaryPort, progress);
                case LINUX:
                    return linux(port, secondaryPort, progress);
                case MAC:
                    return mac(java, progress);
                default:
                    return new Outcome("skipped", "Archmage doesn't know this system's firewall; nothing was changed.",
                            "If friends can't connect, allow incoming TCP connections on ports " + port + " and "
                                    + secondaryPort + " in your firewall.");
            }
        } catch (IOException e) {
            LOGGER.warn("Firewall step failed", e);
            return new Outcome("warning", "Couldn't check the firewall: " + e.getMessage(),
                    manualAdvice(port, secondaryPort));
        }
    }

    // ------------------------------------------------------------------ Windows

    private Outcome windows(int port, int secondaryPort, Progress progress) throws IOException {
        if (windowsRuleCovers(port, secondaryPort)) {
            return new Outcome("ok", "Windows Defender Firewall already lets ports " + port + " and " + secondaryPort + " in.", null);
        }
        Path script = stateDir.resolve("open-ports.cmd");
        String text = windowsScript(port, secondaryPort);
        if (!apply) {
            return new Outcome("skipped", "Test mode: would add the inbound rule \"" + RULE_NAME + "\" for TCP "
                    + port + " and " + secondaryPort + " (as administrator); left the firewall unchanged.", null);
        }
        Files.createDirectories(stateDir);
        Files.writeString(script, text, StandardCharsets.US_ASCII);
        progress.update("Waiting for your permission: choose Yes in the Windows prompt to let friends in through the firewall.");
        CommandRunner.Result result = runner.run(windowsElevate(script), PROMPT_TIMEOUT);
        if (windowsRuleCovers(port, secondaryPort)) {
            return new Outcome("ok", "Allowed TCP ports " + port + " and " + secondaryPort + " through Windows Defender Firewall.",
                    "If Windows asks whether Java may communicate on networks, choose Allow.");
        }
        boolean declined = result.exit() == WINDOWS_CANCELLED || result.output().contains("canceled by the user");
        return new Outcome("warning", declined
                ? "The firewall wasn't changed: the permission prompt was declined."
                : "Couldn't add the firewall rule (" + firstLine(result.output()) + ").",
                "Windows Defender Firewall may block friends. Host again and accept the prompt, or run"
                        + " open-ports-windows.cmd from the Archmage folder. If Windows asks whether Java may"
                        + " communicate on networks, choose Allow.");
    }

    /** {@code netsh advfirewall firewall show rule}: the rule is there and names both ports. */
    boolean windowsRuleCovers(int port, int secondaryPort) throws IOException {
        CommandRunner.Result shown = runner.run(List.of("netsh", "advfirewall", "firewall", "show", "rule",
                "name=" + RULE_NAME), CHECK_TIMEOUT);
        return shown.ok() && mentionsPort(shown.output(), port) && mentionsPort(shown.output(), secondaryPort);
    }

    private static boolean mentionsPort(String output, int port) {
        return Pattern.compile("(?<![0-9])" + port + "(?![0-9])").matcher(output).find();
    }

    /** The commands the elevated script runs: the old rule (other ports) out, the new one in. */
    static String windowsScript(int port, int secondaryPort) {
        return "@echo off\r\n"
                + "rem Archmage: lets friends on other computers reach the server you host (TCP " + port + " and "
                + secondaryPort + ").\r\n"
                + "netsh advfirewall firewall delete rule name=\"" + RULE_NAME + "\" >nul 2>&1\r\n"
                + "netsh advfirewall firewall add rule name=\"" + RULE_NAME + "\" dir=in action=allow protocol=TCP"
                + " localport=" + port + "," + secondaryPort + " profile=any"
                + " description=\"Archmage: friends joining the server you host\"\r\n"
                + "exit /b %errorlevel%\r\n";
    }

    /** PowerShell runs the script elevated (UAC) and waits; its exit code comes back, or 1223 when declined. */
    static List<String> windowsElevate(Path script) {
        String path = script.toAbsolutePath().toString().replace("'", "''");
        String command = "try { $p = Start-Process -FilePath '" + path + "' -Verb RunAs -Wait -PassThru -WindowStyle Hidden;"
                + " exit $p.ExitCode } catch { Write-Output $_.Exception.Message; exit " + WINDOWS_CANCELLED + " }";
        String encoded = Base64.getEncoder().encodeToString(command.getBytes(StandardCharsets.UTF_16LE));
        return List.of("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                "-EncodedCommand", encoded);
    }

    // ------------------------------------------------------------------ Linux

    private Outcome linux(int port, int secondaryPort, Progress progress) throws IOException {
        Path ufw = firstExisting(List.of(Path.of("/usr/sbin/ufw"), Path.of("/sbin/ufw")));
        boolean ufwActive = ufw != null && ufwEnabled();
        boolean firewalldActive = !ufwActive && firewalldRunning();
        if (!ufwActive && !firewalldActive) {
            return new Outcome("ok", "No firewall is active on this computer (ufw or firewalld): nothing to change.", null);
        }
        String name = ufwActive ? "ufw" : "firewalld";
        String marker = name + " " + port + " " + secondaryPort;
        if (ufwActive && marker.equals(readMarker())) {
            return new Outcome("ok", "ufw already lets ports " + port + " and " + secondaryPort + " in.", null);
        }
        if (firewalldActive && firewalldAllows(port) && firewalldAllows(secondaryPort)) {
            return new Outcome("ok", "firewalld already lets ports " + port + " and " + secondaryPort + " in.", null);
        }
        List<String> command = linuxCommand(ufwActive ? ufw.toString() : null, port, secondaryPort);
        if (!apply) {
            return new Outcome("skipped", "Test mode: " + name + " is active; would run " + String.join(" ", command)
                    + "; left the firewall unchanged.", null);
        }
        Path pkexec = firstExisting(List.of(Path.of("/usr/bin/pkexec"), Path.of("/bin/pkexec")));
        String manual = linuxManual(ufwActive, port, secondaryPort);
        if (pkexec == null) {
            return new Outcome("warning", name + " is active, and Archmage can't ask for your password here (no pkexec).",
                    "Friends may be blocked. In a terminal, run: " + manual);
        }
        progress.update("Waiting for your password, to let friends in through " + name + ".");
        CommandRunner.Result result = runner.run(command, PROMPT_TIMEOUT);
        if (result.ok()) {
            writeMarker(marker);
            return new Outcome("ok", "Allowed TCP ports " + port + " and " + secondaryPort + " through " + name + ".", null);
        }
        boolean declined = result.exit() == 126 || result.exit() == 127;
        return new Outcome("warning", declined
                ? "The firewall wasn't changed: the password prompt was declined."
                : "Couldn't change " + name + " (" + firstLine(result.output()) + ").",
                "Friends may be blocked by " + name + ". Host again and enter your password, or run"
                        + " open-ports-linux.sh from the Archmage folder, or in a terminal: " + manual);
    }

    /** One pkexec prompt for both ports: {@code ufw} when given, else firewalld (now and after a restart). */
    static List<String> linuxCommand(String ufw, int port, int secondaryPort) {
        String script;
        if (ufw != null) {
            script = ufw + " allow " + port + "/tcp comment Archmage && " + ufw + " allow " + secondaryPort
                    + "/tcp comment Archmage";
        } else {
            String ports = "--add-port=" + port + "/tcp --add-port=" + secondaryPort + "/tcp";
            script = "firewall-cmd " + ports + " && firewall-cmd --permanent " + ports;
        }
        return List.of("pkexec", "/bin/sh", "-c", script);
    }

    private static String linuxManual(boolean ufw, int port, int secondaryPort) {
        return ufw
                ? "sudo ufw allow " + port + "/tcp && sudo ufw allow " + secondaryPort + "/tcp"
                : "sudo firewall-cmd --add-port=" + port + "/tcp --add-port=" + secondaryPort + "/tcp && sudo firewall-cmd"
                + " --permanent --add-port=" + port + "/tcp --add-port=" + secondaryPort + "/tcp";
    }

    /** {@code /etc/ufw/ufw.conf} (readable by anyone) says whether ufw is enabled; {@code ufw status} needs root. */
    private boolean ufwEnabled() {
        try {
            return Pattern.compile("(?m)^\\s*ENABLED\\s*=\\s*yes\\s*$").matcher(files.read(Path.of("/etc/ufw/ufw.conf"))).find();
        } catch (IOException e) {
            return false;
        }
    }

    private boolean firewalldRunning() {
        try {
            CommandRunner.Result state = runner.run(List.of("firewall-cmd", "--state"), CHECK_TIMEOUT);
            return state.ok() && state.output().trim().startsWith("running");
        } catch (IOException e) {
            return false; // no firewall-cmd
        }
    }

    private boolean firewalldAllows(int port) {
        try {
            CommandRunner.Result query = runner.run(List.of("firewall-cmd", "--query-port=" + port + "/tcp"), CHECK_TIMEOUT);
            return query.ok() && query.output().trim().startsWith("yes");
        } catch (IOException e) {
            return false;
        }
    }

    private String readMarker() {
        try {
            return files.read(stateDir.resolve("firewall-allowed")).trim();
        } catch (IOException e) {
            return "";
        }
    }

    private void writeMarker(String marker) {
        try {
            Files.createDirectories(stateDir);
            Files.writeString(stateDir.resolve("firewall-allowed"), marker + "\n", StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.warn("Couldn't remember the firewall change: " + e.getMessage());
        }
    }

    // ------------------------------------------------------------------ macOS

    private Outcome mac(Path java, Progress progress) throws IOException {
        CommandRunner.Result global = runner.run(List.of(SOCKETFILTERFW, "--getglobalstate"), CHECK_TIMEOUT);
        String state = global.output().toLowerCase(Locale.ROOT);
        if (!global.ok() || !state.contains("enabled")) {
            return new Outcome("ok", "The macOS firewall is off: nothing to change.", null);
        }
        CommandRunner.Result blockAll = runner.run(List.of(SOCKETFILTERFW, "--getblockall"), CHECK_TIMEOUT);
        if (blockAll.output().toLowerCase(Locale.ROOT).contains("enabled")) {
            return new Outcome("warning", "The macOS firewall blocks all incoming connections.",
                    "Friends can't connect while it does. In System Settings > Network > Firewall > Options, turn off"
                            + " \"Block all incoming connections\".");
        }
        CommandRunner.Result app = runner.run(List.of(SOCKETFILTERFW, "--getappblocked", java.toString()), CHECK_TIMEOUT);
        if (app.output().toLowerCase(Locale.ROOT).contains("permitted")) {
            return new Outcome("ok", "The macOS firewall already lets the server in.", null);
        }
        List<String> command = macCommand(java);
        if (!apply) {
            return new Outcome("skipped", "Test mode: the macOS firewall is on; would allow " + java
                    + " (as administrator); left the firewall unchanged.", null);
        }
        progress.update("Waiting for your password, to let friends in through the macOS firewall.");
        CommandRunner.Result result = runner.run(command, PROMPT_TIMEOUT);
        if (result.ok()) {
            return new Outcome("ok", "Allowed the server through the macOS firewall.", null);
        }
        boolean declined = result.output().contains("-128") || result.output().toLowerCase(Locale.ROOT).contains("cancel");
        return new Outcome("warning", declined
                ? "The firewall wasn't changed: the password prompt was declined."
                : "Couldn't change the macOS firewall (" + firstLine(result.output()) + ").",
                "When macOS asks whether \"java\" may accept incoming network connections, click Allow. Or run"
                        + " open-ports-macos.command from the Archmage folder.");
    }

    /** osascript's administrator prompt runs socketfilterfw --add and --unblockapp for {@code java}. */
    static List<String> macCommand(Path java) {
        String quoted = "'" + java.toString().replace("'", "'\\''") + "'";
        String shell = SOCKETFILTERFW + " --add " + quoted + " && " + SOCKETFILTERFW + " --unblockapp " + quoted;
        String apple = "do shell script \"" + shell.replace("\\", "\\\\").replace("\"", "\\\"")
                + "\" with administrator privileges";
        return List.of("osascript", "-e", apple);
    }

    // ------------------------------------------------------------------ helpers

    private Path firstExisting(List<Path> candidates) {
        for (Path candidate : candidates) {
            if (exists.test(candidate)) {
                return candidate;
            }
        }
        return null;
    }

    private static String firstLine(String output) {
        String trimmed = output == null ? "" : output.trim();
        if (trimmed.isEmpty()) {
            return "no details";
        }
        int newline = trimmed.indexOf('\n');
        return newline < 0 ? trimmed : trimmed.substring(0, newline).trim();
    }

    private static String manualAdvice(int port, int secondaryPort) {
        return "If friends can't connect, allow incoming TCP connections on ports " + port + " and " + secondaryPort
                + " in your firewall.";
    }

}
