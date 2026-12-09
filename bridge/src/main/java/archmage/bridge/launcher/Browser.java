package archmage.bridge.launcher;

import java.awt.Desktop;
import java.awt.GraphicsEnvironment;
import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/** Opens a URL in the user's default browser, on any desktop OS. */
public final class Browser {

    private Browser() {
    }

    /**
     * Tries the platform's own opener and {@link Desktop#browse}, in the order most reliable for the OS (on Linux,
     * {@code xdg-open} first: Desktop needs GTK and can fail quietly). Returns false if nothing could open it.
     */
    public static boolean open(String url) {
        List<List<String>> commands = new ArrayList<>();
        Os os = Os.current();
        switch (os) {
            case WINDOWS -> commands.add(List.of("rundll32", "url.dll,FileProtocolHandler", url));
            case MAC -> commands.add(List.of("/usr/bin/open", url));
            default -> {
                commands.add(List.of("xdg-open", url));
                commands.add(List.of("gio", "open", url));
                commands.add(List.of("sensible-browser", url));
            }
        }
        if (os == Os.LINUX && run(commands)) {
            return true;
        }
        if (desktopBrowse(url)) {
            return true;
        }
        return os != Os.LINUX && run(commands);
    }

    private static boolean desktopBrowse(String url) {
        try {
            if (!GraphicsEnvironment.isHeadless() && Desktop.isDesktopSupported()
                    && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(URI.create(url));
                return true;
            }
        } catch (IOException | RuntimeException | LinkageError e) {
            System.err.println("Desktop.browse failed: " + e);
        }
        return false;
    }

    /** The first command that starts and does not fail within a few seconds (an opener may keep running). */
    private static boolean run(List<List<String>> commands) {
        for (List<String> command : commands) {
            try {
                Process process = new ProcessBuilder(command)
                        .redirectInput(ProcessBuilder.Redirect.from(Os.nullFile()))
                        .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start();
                if (!process.waitFor(5, TimeUnit.SECONDS) || process.exitValue() == 0) {
                    return true;
                }
                System.err.println(String.join(" ", command) + " exited with " + process.exitValue());
            } catch (IOException e) {
                // not installed: try the next one
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    /** The desktop OS families the release supports. */
    enum Os {
        WINDOWS, MAC, LINUX;

        static Os current() {
            String name = System.getProperty("os.name", "").toLowerCase();
            if (name.startsWith("windows")) {
                return WINDOWS;
            }
            return name.startsWith("mac") || name.contains("darwin") ? MAC : LINUX;
        }

        static File nullFile() {
            return new File(current() == WINDOWS ? "NUL" : "/dev/null");
        }
    }
}
