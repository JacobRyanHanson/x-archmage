package archmage.bridge.host;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The XMage server distribution Archmage ships ({@code <archmage.home>/server}, or {@code archmage.serverDist} in
 * development) and the hosted server's own working directory made from it ({@code <data dir>/server}): its
 * {@code config/config.xml} is the distribution's with only {@code serverAddress}, {@code port},
 * {@code secondaryBindPort} and {@code maxUserNameLength} changed, and a copy of its {@code plugins/} (the server
 * loads them from its working directory: PluginUtil's {@code new File("plugins")}).
 */
public final class ServerFiles {

    public static final String HOME_PROPERTY = "archmage.home";
    public static final String DIST_PROPERTY = "archmage.serverDist";

    private static final Pattern SERVER_JAR = Pattern.compile("mage-server-.*\\.jar");
    private static final Pattern COMMENT = Pattern.compile("(?s)<!--.*?-->");
    private static final Pattern SERVER_ELEMENT = Pattern.compile("<server\\b[^>]*>");

    /** A located distribution: its directory and the server jar in its {@code lib/}. */
    public record Distribution(Path dir, Path serverJar) {

        /** Changes whenever the distribution does (an update): the plugins are copied again then. */
        public String stamp() throws IOException {
            return serverJar.getFileName() + " " + Files.size(serverJar) + " " + Files.getLastModifiedTime(serverJar).toMillis();
        }
    }

    private ServerFiles() {
    }

    /** The distribution from the system properties; an explanation when there is none. */
    public static Distribution locate() throws IOException {
        String home = System.getProperty(HOME_PROPERTY);
        String dist = System.getProperty(DIST_PROPERTY);
        Path dir;
        if (home != null && !home.isBlank()) {
            dir = Path.of(home, "server");
        } else if (dist != null && !dist.isBlank()) {
            dir = Path.of(dist);
        } else {
            throw new IOException("This copy of Archmage has no XMage server to host (set " + HOME_PROPERTY + " or "
                    + DIST_PROPERTY + ").");
        }
        return locate(dir.toAbsolutePath().normalize());
    }

    static Distribution locate(Path dir) throws IOException {
        Path lib = dir.resolve("lib");
        if (!Files.isDirectory(lib) || !Files.isRegularFile(dir.resolve("config").resolve("config.xml"))) {
            throw new IOException("The XMage server files are missing from " + dir + ".");
        }
        Optional<Path> jar;
        try (Stream<Path> files = Files.list(lib)) {
            jar = files.filter(p -> SERVER_JAR.matcher(p.getFileName().toString()).matches())
                    .max(Comparator.comparing(p -> p.getFileName().toString()));
        }
        if (jar.isEmpty()) {
            throw new IOException("The XMage server jar (mage-server-*.jar) is missing from " + lib + ".");
        }
        return new Distribution(dir, jar.get());
    }

    /**
     * Makes {@code work} ready to run the server from: config (regenerated each start), plugins (copied again when the
     * distribution changed) and the server message file.
     */
    public static void prepare(Distribution dist, Path work, int port, int secondaryPort) throws IOException {
        Path config = work.resolve("config");
        Files.createDirectories(config);
        try (Stream<Path> files = Files.list(dist.dir().resolve("config"))) {
            for (Path file : files.filter(Files::isRegularFile).collect(Collectors.toList())) {
                if (!file.getFileName().toString().equals("config.xml")) {
                    Files.copy(file, config.resolve(file.getFileName()), StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
        String template = Files.readString(dist.dir().resolve("config").resolve("config.xml"), StandardCharsets.UTF_8);
        Files.writeString(config.resolve("config.xml"), hostedConfig(template, port, secondaryPort), StandardCharsets.UTF_8);

        Path stampFile = work.resolve("plugins").resolve(".archmage-dist");
        String stamp = dist.stamp();
        String current = Files.isRegularFile(stampFile) ? Files.readString(stampFile, StandardCharsets.UTF_8).trim() : "";
        if (!stamp.equals(current)) {
            deleteTree(work.resolve("plugins"));
            copyTree(dist.dir().resolve("plugins"), work.resolve("plugins"));
            Files.writeString(stampFile, stamp + "\n", StandardCharsets.UTF_8);
        }
        Path messages = dist.dir().resolve("server.msg.txt");
        if (Files.isRegularFile(messages) && !Files.exists(work.resolve("server.msg.txt"))) {
            Files.copy(messages, work.resolve("server.msg.txt"));
        }
    }

    /**
     * The distribution's config.xml with the {@code <server>} element's {@code serverAddress} set to 0.0.0.0 (every
     * interface), its {@code port} and {@code secondaryBindPort} set, and user names allowed up to
     * {@value #MAX_USER_NAME_LENGTH} characters (the distribution's 14 cuts off ordinary names); everything else as
     * it was.
     */
    static final int MAX_USER_NAME_LENGTH = 30;

    static String hostedConfig(String template, int port, int secondaryPort) throws IOException {
        Matcher element = SERVER_ELEMENT.matcher(template);
        List<int[]> comments = COMMENT.matcher(template).results()
                .map(r -> new int[]{r.start(), r.end()}).collect(Collectors.toList());
        while (element.find()) {
            int at = element.start();
            if (comments.stream().anyMatch(c -> at >= c[0] && at < c[1])) {
                continue;
            }
            String tag = element.group();
            tag = withAttribute(tag, "serverAddress", "0.0.0.0");
            tag = withAttribute(tag, "port", String.valueOf(port));
            tag = withAttribute(tag, "secondaryBindPort", String.valueOf(secondaryPort));
            tag = withAttribute(tag, "maxUserNameLength", String.valueOf(MAX_USER_NAME_LENGTH));
            return template.substring(0, element.start()) + tag + template.substring(element.end());
        }
        throw new IOException("The server's config.xml has no <server> element.");
    }

    private static String withAttribute(String tag, String name, String value) {
        Matcher attribute = Pattern.compile("(\\s)" + name + "\\s*=\\s*\"[^\"]*\"").matcher(tag);
        if (attribute.find()) {
            return tag.substring(0, attribute.start()) + attribute.group(1) + name + "=\"" + value + "\""
                    + tag.substring(attribute.end());
        }
        int end = tag.endsWith("/>") ? tag.length() - 2 : tag.length() - 1;
        return tag.substring(0, end).stripTrailing() + " " + name + "=\"" + value + "\"" + tag.substring(end);
    }

    private static void copyTree(Path from, Path to) throws IOException {
        Files.createDirectories(to);
        if (!Files.isDirectory(from)) {
            return;
        }
        try (Stream<Path> files = Files.walk(from)) {
            for (Path source : files.collect(Collectors.toList())) {
                Path target = to.resolve(from.relativize(source).toString());
                if (Files.isDirectory(source)) {
                    Files.createDirectories(target);
                } else {
                    Files.copy(source, target, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
    }

    private static void deleteTree(Path dir) throws IOException {
        if (!Files.exists(dir)) {
            return;
        }
        try (Stream<Path> files = Files.walk(dir)) {
            for (Path path : files.sorted(Comparator.reverseOrder()).collect(Collectors.toList())) {
                Files.delete(path);
            }
        }
    }
}
