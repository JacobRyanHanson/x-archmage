package archmage.bridge;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.Locale;
import java.util.Optional;
import java.util.stream.Stream;

/** What the launcher, the host and the updater need to know about this computer and its files. */
public final class Platform {

    private Platform() {
    }

    /** The desktop OS families the release supports (anything else is treated as Linux). */
    public enum Os {
        WINDOWS, MAC, LINUX;

        public static Os current() {
            String name = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            if (name.startsWith("windows")) {
                return WINDOWS;
            }
            return name.startsWith("mac") || name.contains("darwin") ? MAC : LINUX;
        }
    }

    /** Where a child process's input comes from when it should have none. */
    public static File nullFile() {
        return new File(Os.current() == Os.WINDOWS ? "NUL" : "/dev/null");
    }

    /** The first of these programs that can be run. */
    public static Optional<String> firstExecutable(String... candidates) {
        return Stream.of(candidates).filter(c -> Files.isExecutable(Path.of(c))).findFirst();
    }

    /** setsid, which starts a child in a session of its own so it outlives ours (Linux). */
    public static Optional<String> setsid() {
        return firstExecutable("/usr/bin/setsid", "/bin/setsid");
    }

    /** Deletes a folder and everything in it; nothing when it doesn't exist. */
    public static void deleteTree(Path dir) throws IOException {
        if (!Files.exists(dir)) {
            return;
        }
        try (Stream<Path> walk = Files.walk(dir)) {
            for (Path path : walk.sorted(Comparator.reverseOrder()).toList()) {
                Files.delete(path);
            }
        }
    }
}
