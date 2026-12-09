package archmage.bridge.host;

/** {@code HostService.start}'s options; a missing port keeps the last one used (17171 and 17179 at first). */
public record HostOptions(Integer port, Integer secondaryPort) {
}
