package archmage.bridge.update;

/**
 * Where updating the app is, for the UI's update screen: {@code Updater.status()} and the payload of each
 * {@code updateStatus} event. Plain fields, written as JSON as they are.
 */
public final class UpdateStatus {

    /** What the updater is doing. */
    public enum State {
        /** not the installed app (a development bridge, or no version known): never updates */
        OFF,
        /** asking GitHub for the latest release */
        CHECKING,
        /** this is the latest release (or GitHub could not be asked: tried again next launch) */
        UP_TO_DATE,
        /** a newer release is ready, but a server hosted from this install runs: the UI asks to stop it first */
        HOSTING,
        /** a newer release is downloading */
        DOWNLOADING,
        /** the download is checked and unpacked, the install about to be swapped */
        INSTALLING,
        /** the app is closing so the new version can replace it and start */
        RESTARTING,
        /** Not now: this run keeps the installed version (the next launch tries again) */
        SKIPPED,
        /** could not update; the installed version carries on */
        FAILED
    }

    public final State state;
    /** the installed version (1.2.4), null when unknown */
    public final String current;
    /** the latest release's version, once known */
    public final String latest;
    /** bytes of the download received, and its size (0 when unknown) */
    public final long received;
    public final long total;
    /** what went wrong, in plain words (FAILED) */
    public final String message;
    /** the release's page, for its notes and a manual download */
    public final String releaseUrl;

    UpdateStatus(State state, String current, String latest, long received, long total, String message,
                 String releaseUrl) {
        this.state = state;
        this.current = current;
        this.latest = latest;
        this.received = received;
        this.total = total;
        this.message = message;
        this.releaseUrl = releaseUrl;
    }

    UpdateStatus with(State next) {
        return new UpdateStatus(next, current, latest, received, total, null, releaseUrl);
    }

    UpdateStatus progress(long receivedNow, long totalNow) {
        return new UpdateStatus(State.DOWNLOADING, current, latest, receivedNow, totalNow, null, releaseUrl);
    }

    UpdateStatus failed(String why) {
        return new UpdateStatus(State.FAILED, current, latest, received, total, why, releaseUrl);
    }
}
