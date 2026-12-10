import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.jar.Attributes;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;

/**
 * The bridge jar without the libraries the bundled XMage server already ships (the card sets alone are some 60 MB):
 * run by release/package.sh as {@code java release/SlimBridge.java <bridge.jar> <server dir> <out.jar>}.
 *
 * <p>A server lib jar counts as shipped twice only when every one of its files (outside META-INF) is in the bridge
 * jar with the same contents, so the bridge loads exactly the classes it did before, from the server's copy. Those
 * files leave the bridge jar and the jar's manifest names the server's copies on its Class-Path (relative to the
 * jar: the bundle keeps {@code archmage-bridge.jar} beside {@code server/}). The bridge's own META-INF (merged
 * service files, the manifest's Add-Opens) stays as it was.
 */
public final class SlimBridge {

    private SlimBridge() {
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 3) {
            System.err.println("usage: java SlimBridge.java <bridge.jar> <server dir> <out.jar>");
            System.exit(2);
        }
        Path bridge = Path.of(args[0]);
        Path server = Path.of(args[1]);
        Path out = Path.of(args[2]);

        Map<String, Long> bridgeCrc = new HashMap<>();
        Map<String, Long> bridgeSize = new HashMap<>();
        try (JarFile jar = new JarFile(bridge.toFile())) {
            for (Enumeration<JarEntry> e = jar.entries(); e.hasMoreElements(); ) {
                JarEntry entry = e.nextElement();
                if (!entry.isDirectory()) {
                    bridgeCrc.put(entry.getName(), entry.getCrc());
                    bridgeSize.put(entry.getName(), entry.getSize());
                }
            }
        }

        List<String> classPath = new ArrayList<>();
        Set<String> dropped = new HashSet<>();
        List<Path> libs;
        try (Stream<Path> files = Files.list(server.resolve("lib"))) {
            libs = files.filter(p -> p.toString().endsWith(".jar")).sorted().toList();
        }
        for (Path lib : libs) {
            List<String> names = new ArrayList<>();
            boolean all = true;
            try (JarFile jar = new JarFile(lib.toFile())) {
                for (Enumeration<JarEntry> e = jar.entries(); e.hasMoreElements() && all; ) {
                    JarEntry entry = e.nextElement();
                    String name = entry.getName();
                    if (entry.isDirectory() || name.startsWith("META-INF/")) {
                        continue;
                    }
                    Long crc = bridgeCrc.get(name);
                    all = crc != null && crc == entry.getCrc() && bridgeSize.get(name) == entry.getSize();
                    names.add(name);
                }
            }
            if (all && !names.isEmpty()) {
                classPath.add(server.getFileName() + "/lib/" + lib.getFileName());
                dropped.addAll(names);
            }
        }

        try (JarFile jar = new JarFile(bridge.toFile());
             OutputStream file = Files.newOutputStream(out)) {
            Manifest manifest = new Manifest(jar.getManifest());
            if (!classPath.isEmpty()) {
                manifest.getMainAttributes().put(Attributes.Name.CLASS_PATH, String.join(" ", classPath));
            }
            try (JarOutputStream slim = new JarOutputStream(file, manifest)) {
                for (Enumeration<JarEntry> e = jar.entries(); e.hasMoreElements(); ) {
                    JarEntry entry = e.nextElement();
                    String name = entry.getName();
                    if (name.equals(JarFile.MANIFEST_NAME) || dropped.contains(name)) {
                        continue;
                    }
                    ZipEntry copy = new ZipEntry(name);
                    copy.setTime(entry.getTime());
                    slim.putNextEntry(copy);
                    try (InputStream in = jar.getInputStream(entry)) {
                        in.transferTo(slim);
                    }
                    slim.closeEntry();
                }
            }
        }
        System.out.printf("%s: %d MB -> %d MB, %d files now loaded from the server's %d jars:%n  %s%n",
                out.getFileName(), Files.size(bridge) >> 20, Files.size(out) >> 20, dropped.size(), classPath.size(),
                String.join("\n  ", classPath));
    }
}
