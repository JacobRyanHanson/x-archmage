package archmage.bridge.host;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FirewallTest {

    private static final Path JAVA = Path.of("/Applications/Archmage.app/Contents/runtime/bin/java");

    @TempDir
    Path state;

    private final List<String> ran = new ArrayList<>();
    private final List<String> progress = new ArrayList<>();
    private final Map<Path, String> files = new HashMap<>();
    /** the answer to each command, by the command joined with spaces */
    private Function<String, CommandRunner.Result> answers = c -> new CommandRunner.Result(1, "");

    private Firewall firewall(Firewall.Os os, Set<String> existing, boolean apply) {
        CommandRunner runner = (command, timeout) -> {
            String joined = String.join(" ", command);
            ran.add(joined);
            return answers.apply(joined);
        };
        return new Firewall(os, runner, p -> existing.contains(p.toString()), path -> {
            String text = files.get(path);
            if (text == null) {
                text = Files.exists(path) ? Files.readString(path, StandardCharsets.UTF_8) : null;
            }
            if (text == null) {
                throw new NoSuchFileException(path.toString());
            }
            return text;
        }, state, apply);
    }

    private static final List<Integer> PORTS = List.of(17171, 17179, 17172);

    private Firewall.Outcome allow(Firewall firewall) {
        return firewall.allow(PORTS, JAVA, progress::add);
    }

    private static CommandRunner.Result result(int exit, String output) {
        return new CommandRunner.Result(exit, output);
    }

    // ------------------------------------------------------------------ Windows

    @Test
    void windowsWithTheRuleInPlaceChangesNothing() {
        answers = c -> c.startsWith("netsh") ? result(0, "Rule Name: Archmage server\nLocalPort: 17171,17179,17172\n") : result(1, "");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.WINDOWS, Set.of(), true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(ran).containsExactly("netsh advfirewall firewall show rule name=Archmage server");
    }

    @Test
    void windowsAddsTheRuleElevatedAndChecksAgain() throws IOException {
        int[] shows = {0};
        answers = c -> {
            if (c.startsWith("netsh")) {
                return ++shows[0] == 1 ? result(1, "No rules match the specified criteria.")
                        : result(0, "LocalPort: 17171,17179,17172");
            }
            return result(0, "");
        };

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.WINDOWS, Set.of(), true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(ran).hasSize(3);
        assertThat(ran.get(1)).startsWith("powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ");
        String script = new String(Base64.getDecoder().decode(ran.get(1).substring(ran.get(1).lastIndexOf(' ') + 1)),
                StandardCharsets.UTF_16LE);
        assertThat(script).contains("Start-Process -FilePath '" + state.resolve("open-ports.cmd").toAbsolutePath() + "' -Verb RunAs -Wait");
        assertThat(Files.readString(state.resolve("open-ports.cmd"))).contains(
                "netsh advfirewall firewall add rule name=\"Archmage server\" dir=in action=allow protocol=TCP"
                        + " localport=17171,17179,17172 profile=any");
        assertThat(progress).singleElement().asString().contains("Windows prompt");
    }

    @Test
    void windowsRuleForOtherPortsIsReplaced() {
        answers = c -> c.startsWith("netsh") ? result(0, "LocalPort: 17271,17279") : result(0, "");

        allow(firewall(Firewall.Os.WINDOWS, Set.of(), true));

        assertThat(ran).anyMatch(c -> c.startsWith("powershell.exe"));
        assertThat(Firewall.windowsScript(PORTS)).contains("delete rule name=\"Archmage server\"");
    }

    @Test
    void windowsDeclinedPromptIsAWarningWithWhatToDo() {
        answers = c -> c.startsWith("netsh") ? result(1, "No rules match") : result(1223, "The operation was canceled by the user.");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.WINDOWS, Set.of(), true));

        assertThat(outcome.state()).isEqualTo("warning");
        assertThat(outcome.message()).contains("declined");
        assertThat(outcome.advice()).contains("open-ports-windows.cmd");
    }

    @Test
    void windowsTestModeOnlyLooks() {
        Firewall.Outcome outcome = allow(firewall(Firewall.Os.WINDOWS, Set.of(), false));

        assertThat(outcome.state()).isEqualTo("skipped");
        assertThat(ran).containsExactly("netsh advfirewall firewall show rule name=Archmage server");
        assertThat(state.resolve("open-ports.cmd")).doesNotExist();
    }

    // ------------------------------------------------------------------ Linux

    @Test
    void linuxWithoutAnActiveFirewallHasNothingToDo() {
        files.put(Path.of("/etc/ufw/ufw.conf"), "ENABLED=no\n");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.LINUX, Set.of("/usr/sbin/ufw", "/usr/bin/pkexec"), true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(outcome.message()).contains("nothing to change");
        assertThat(ran).containsExactly("firewall-cmd --state");
    }

    @Test
    void linuxUfwAllowsBothPortsInOnePkexecPromptOnce() {
        files.put(Path.of("/etc/ufw/ufw.conf"), "# comment\nENABLED=yes\nLOGLEVEL=low\n");
        answers = c -> result(0, "Rule added");
        Set<String> existing = Set.of("/usr/sbin/ufw", "/usr/bin/pkexec");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.LINUX, existing, true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(ran).containsExactly("pkexec /bin/sh -c /usr/sbin/ufw allow 17171/tcp comment Archmage"
                + " && /usr/sbin/ufw allow 17179/tcp comment Archmage && /usr/sbin/ufw allow 17172/tcp comment Archmage");

        ran.clear();
        assertThat(allow(firewall(Firewall.Os.LINUX, existing, true)).message()).contains("already");
        assertThat(ran).isEmpty();
    }

    @Test
    void linuxDeclinedPasswordIsAWarningWithTheCommand() {
        files.put(Path.of("/etc/ufw/ufw.conf"), "ENABLED=yes\n");
        answers = c -> result(126, "Error executing command as another user: Request dismissed");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.LINUX, Set.of("/usr/sbin/ufw", "/usr/bin/pkexec"), true));

        assertThat(outcome.state()).isEqualTo("warning");
        assertThat(outcome.message()).contains("declined");
        assertThat(outcome.advice()).contains("sudo ufw allow 17171/tcp && sudo ufw allow 17179/tcp && sudo ufw allow 17172/tcp");
    }

    @Test
    void linuxFirewalldAddsRuntimeAndPermanentPorts() {
        answers = c -> c.equals("firewall-cmd --state") ? result(0, "running\n")
                : c.startsWith("firewall-cmd --query-port") ? result(1, "no\n") : result(0, "success");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.LINUX, Set.of("/usr/bin/pkexec"), true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(ran).last().isEqualTo("pkexec /bin/sh -c firewall-cmd --add-port=17171/tcp --add-port=17179/tcp --add-port=17172/tcp"
                + " && firewall-cmd --permanent --add-port=17171/tcp --add-port=17179/tcp --add-port=17172/tcp");
    }

    @Test
    void linuxFirewalldAlreadyAllowingThePortsChangesNothing() {
        answers = c -> c.equals("firewall-cmd --state") ? result(0, "running") : result(0, "yes");

        assertThat(allow(firewall(Firewall.Os.LINUX, Set.of("/usr/bin/pkexec"), true)).message()).contains("already");
        assertThat(ran).noneMatch(c -> c.startsWith("pkexec"));
    }

    @Test
    void linuxTestModeSaysWhatItWouldRun() {
        files.put(Path.of("/etc/ufw/ufw.conf"), "ENABLED=yes\n");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.LINUX, Set.of("/usr/sbin/ufw", "/usr/bin/pkexec"), false));

        assertThat(outcome.state()).isEqualTo("skipped");
        assertThat(outcome.message()).contains("would run pkexec");
        assertThat(ran).isEmpty();
    }

    // ------------------------------------------------------------------ macOS

    @Test
    void macWithTheFirewallOffHasNothingToDo() {
        answers = c -> result(0, "Firewall is disabled. (State = 0)");

        assertThat(allow(firewall(Firewall.Os.MAC, Set.of(), true)).state()).isEqualTo("ok");
        assertThat(ran).containsExactly(Firewall.SOCKETFILTERFW + " --getglobalstate");
    }

    @Test
    void macAllowsTheServersJavaThroughAnAdministratorPrompt() {
        answers = c -> {
            if (c.endsWith("--getglobalstate")) {
                return result(0, "Firewall is enabled. (State = 1)");
            }
            if (c.endsWith("--getblockall")) {
                return result(0, "Firewall has block all state set to disabled.");
            }
            if (c.contains("--getappblocked")) {
                return result(0, "The application is not part of the firewall");
            }
            return result(0, "");
        };

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.MAC, Set.of(), true));

        assertThat(outcome.state()).isEqualTo("ok");
        assertThat(ran).last().isEqualTo("osascript -e do shell script \"" + Firewall.SOCKETFILTERFW + " --add '" + JAVA
                + "' && " + Firewall.SOCKETFILTERFW + " --unblockapp '" + JAVA + "'\" with administrator privileges");
    }

    @Test
    void macDeclinedPromptSaysToClickAllow() {
        answers = c -> c.endsWith("--getglobalstate") ? result(0, "Firewall is enabled. (State = 1)")
                : c.startsWith("osascript") ? result(1, "execution error: User canceled. (-128)") : result(0, "");

        Firewall.Outcome outcome = allow(firewall(Firewall.Os.MAC, Set.of(), true));

        assertThat(outcome.state()).isEqualTo("warning");
        assertThat(outcome.advice()).contains("click Allow");
    }

    @Test
    void macQuotesAPathWithAQuote() {
        assertThat(Firewall.macCommand(Path.of("/Users/o'neil/java")).get(2))
                .contains("--add '/Users/o'\\\\''neil/java'");
    }
}
