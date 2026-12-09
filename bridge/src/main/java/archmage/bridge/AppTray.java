package archmage.bridge;

import archmage.bridge.launcher.Browser;
import org.apache.log4j.Logger;

import java.awt.EventQueue;
import java.awt.GraphicsEnvironment;
import java.awt.Image;
import java.awt.MenuItem;
import java.awt.PopupMenu;
import java.awt.SystemTray;
import java.awt.Toolkit;
import java.awt.TrayIcon;
import java.net.URL;

/**
 * The app-mode tray (menu bar on macOS) icon: Open Archmage, Quit. Only where the desktop has a tray
 * ({@link SystemTray#isSupported()}; many Linux desktops do not), and never in a headless JVM.
 */
final class AppTray {

    private static final Logger LOGGER = Logger.getLogger(AppTray.class);

    private AppTray() {
    }

    static void install(String url) {
        try {
            if (GraphicsEnvironment.isHeadless() || !SystemTray.isSupported()) {
                LOGGER.info("No system tray on this desktop; quit from the UI or close every Archmage tab");
                return;
            }
            EventQueue.invokeLater(() -> add(url));
        } catch (RuntimeException | LinkageError e) {
            LOGGER.warn("System tray unavailable: " + e);
        }
    }

    private static void add(String url) {
        try {
            URL imageUrl = AppTray.class.getResource("/archmage/tray.png");
            if (imageUrl == null) {
                LOGGER.warn("Tray icon image missing from the jar");
                return;
            }
            Image image = Toolkit.getDefaultToolkit().getImage(imageUrl);
            PopupMenu menu = new PopupMenu();
            MenuItem open = new MenuItem("Open Archmage");
            open.addActionListener(e -> openBrowser(url));
            MenuItem quit = new MenuItem("Quit Archmage");
            quit.addActionListener(e -> AppLifecycle.quit());
            menu.add(open);
            menu.addSeparator();
            menu.add(quit);
            TrayIcon icon = new TrayIcon(image, "Archmage", menu);
            icon.setImageAutoSize(true);
            icon.addActionListener(e -> openBrowser(url)); // double-click (Windows, Linux)
            SystemTray.getSystemTray().add(icon);
        } catch (Exception | LinkageError e) {
            LOGGER.warn("Could not add the tray icon: " + e);
        }
    }

    private static void openBrowser(String url) {
        Threads.daemon("archmage-browse").newThread(() -> Browser.open(url)).start();
    }
}
