package mage.server.util;

import mage.util.ThreadUtils;
import mage.util.XmageThreadFactory;
import mage.utils.StreamUtils;
import org.apache.log4j.Logger;

import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardWatchEventKinds;
import java.nio.file.WatchEvent;
import java.nio.file.WatchKey;
import java.nio.file.WatchService;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReadWriteLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;

/**
 * Handles server messages (Messages of the Day). Archmage: reloads the messages file when it changes (a file watch,
 * it was read again every minute) and tells the change listener; the stats line is made when the messages are read.
 *
 * @author nantuko, JayDi85
 */
public enum ServerMessagesUtil {
    instance;

    private static final Logger LOGGER = Logger.getLogger(ServerMessagesUtil.class);
    private static final String SERVER_MSG_TXT_FILE = "server.msg.txt";

    private final List<String> newsMessages = new ArrayList<>();
    private final ReadWriteLock lock = new ReentrantReadWriteLock();
    private volatile Runnable changeListener; // Archmage: told when the messages file changed
    private static boolean ignore = false;

    private static long startDate;
    private static int maxUsersOnline = 0;
    private static final AtomicInteger gamesStarted = new AtomicInteger(0);
    private static final AtomicInteger gamesEnded = new AtomicInteger(0);
    private static final AtomicInteger tournamentsStarted = new AtomicInteger(0);
    private static final AtomicInteger tournamentsEnded = new AtomicInteger(0);
    private static final AtomicInteger lostConnection = new AtomicInteger(0); // bad connections only
    private static final AtomicInteger reconnects = new AtomicInteger(0);

    ServerMessagesUtil() {
        // Archmage: read at once, then again whenever the file changes (it was read every minute); on the watch's
        // thread, as the static fields (the logger too) are set only after this constructor
        new XmageThreadFactory(ThreadUtils.THREAD_PREFIX_SERVICE_NEWS_REFRESH).newThread(this::watchMessagesFile).start();
    }

    public List<String> getMessages() {
        final Lock r = lock.readLock();
        r.lock();
        try {
            List<String> res = new ArrayList<>(this.newsMessages);
            // Archmage: the stats as they are now (they were the ones of the last reload, up to a minute old)
            res.add(getServerStatsMessage());
            return res;
        } finally {
            r.unlock();
        }
    }

    /** Archmage: told (on the file watch's thread) each time the messages file changes what it says */
    public void setChangeListener(Runnable listener) {
        this.changeListener = listener;
    }

    /** @return true when the messages changed */
    private boolean reloadMessages() {
        LOGGER.debug("Reading server messages...");
        List<String> updatedMessages = new ArrayList<>(readFromFile());

        final Lock w = lock.writeLock();
        w.lock();
        try {
            if (this.newsMessages.equals(updatedMessages)) {
                return false;
            }
            this.newsMessages.clear();
            this.newsMessages.addAll(updatedMessages);
            return true;
        } finally {
            w.unlock();
        }
    }

    /**
     * Archmage: reloads the messages when the file is written, created or deleted (it was read every minute), and
     * tells the change listener when they changed. Runs on its own daemon thread for the server's life.
     */
    private void watchMessagesFile() {
        Path file = new File(SERVER_MSG_TXT_FILE).getAbsoluteFile().toPath();
        Path dir = file.getParent();
        try (WatchService watcher = dir.getFileSystem().newWatchService()) {
            dir.register(watcher, StandardWatchEventKinds.ENTRY_CREATE, StandardWatchEventKinds.ENTRY_MODIFY,
                    StandardWatchEventKinds.ENTRY_DELETE);
            reloadMessages();
            while (true) {
                WatchKey key = watcher.take();
                boolean messagesFile = false;
                for (WatchEvent<?> event : key.pollEvents()) {
                    if (event.kind() == StandardWatchEventKinds.OVERFLOW || file.getFileName().equals(event.context())) {
                        messagesFile = true;
                    }
                }
                boolean valid = key.reset();
                if (messagesFile && reloadMessages()) {
                    Runnable listener = changeListener;
                    if (listener != null) {
                        try {
                            listener.run();
                        } catch (RuntimeException e) {
                            LOGGER.error("Server messages change listener error: " + e, e);
                        }
                    }
                }
                if (!valid) {
                    LOGGER.warn("Server messages folder is gone, its changes are not read anymore: " + dir);
                    return;
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            LOGGER.error("Can't watch the server messages file, its changes are not read: " + file + " - " + e, e);
            reloadMessages();
        }
    }

    private List<String> readFromFile() {
        if (ignore) {
            return Collections.emptyList();
        }

        InputStream is = null;
        File file = new File(SERVER_MSG_TXT_FILE);
        if (!file.exists() || !file.canRead()) {
            // warn user about miss messages file, except dev environment
            if (!file.getAbsolutePath().contains("engine" + File.separator + "server")) {
                LOGGER.warn("Can't find server messages file: " + file.getAbsolutePath());
            }
        } else {
            try {
                is = Files.newInputStream(file.toPath());
                ignore = false;
            } catch (Exception e) {
                // don't read file anymore on any error
                LOGGER.error("Can't read server messages file: " + file.getAbsolutePath() + " - " + e.getMessage(), e);
                ignore = true;
            }
        }

        if (is == null) {
            return Collections.emptyList();
        }

        List<String> newMessages = new ArrayList<>();
        try (Scanner scanner = new Scanner(is)) {
            while (scanner.hasNextLine()) {
                String message = scanner.nextLine().trim();
                if (message.startsWith("//") || message.isEmpty()) {
                    continue;
                }
                newMessages.add(message.trim());
            }
        } catch (Exception e) {
            LOGGER.error("Can't read message from server messages file: " + e.getMessage(), e);
        } finally {
            StreamUtils.closeQuietly(is);
        }
        return newMessages;
    }

    private String getServerStatsMessage() {
        long current = System.currentTimeMillis();
        long hours = startDate <= 0 ? 0 : ((current - startDate) / (1000 * 60 * 60));
        String updated = new Date().toInstant().atOffset(ZoneOffset.UTC).toLocalDateTime().format(DateTimeFormatter.ofPattern("HH:mm:ss"));
        return String.format("Server uptime: %d hours; max online: %d; active games: %d of %d, tourneys: %d of %d; stats from %s",
                hours,
                maxUsersOnline,
                gamesStarted.get() - gamesEnded.get(),
                gamesStarted.get(),
                tournamentsStarted.get() - tournamentsEnded.get(),
                tournamentsStarted.get(),
                updated
        );
    }

    public void setStartDate(long milliseconds) {
        startDate = milliseconds;
    }

    public void setMaxUsersOnline(int newOnline) {
        maxUsersOnline = newOnline;
    }

    public void incGamesStarted() {
        gamesStarted.incrementAndGet();
    }

    public void incGamesEnded() {
        gamesEnded.incrementAndGet();
    }

    public void incTournamentsStarted() {
        tournamentsStarted.incrementAndGet();
    }

    public void incTournamentsEnded() {
        tournamentsEnded.incrementAndGet();
    }

    public void incReconnects() {
        reconnects.incrementAndGet();
    }

    public void incLostConnection() {
        lostConnection.incrementAndGet();
    }

}
