package archmage.bridge;

import java.util.Locale;

/**
 * Archmage: deck file text the engine's importers don't read as it is. A .dck the XMage importer finds no cards in is
 * read as a deck list instead (CardService.importDeck); Forge's .dck (sections in brackets, {@code 4 Name|SET|art})
 * is turned into one first.
 */
final class DeckText {

    private DeckText() {
    }

    /** the text without a leading byte order mark (Windows editors write one), which the importers read as text */
    static String withoutBom(String text) {
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    /**
     * A Forge .dck as a deck list the text importer reads ({@code //sideboard} before the sideboard; the commander
     * goes to the sideboard, as XMage keeps it), or null when the text isn't one (no {@code [Main]} section).
     */
    static String forgeAsList(String text) {
        StringBuilder main = new StringBuilder();
        StringBuilder side = new StringBuilder();
        StringBuilder section = null;
        boolean sawMain = false;
        for (String raw : text.split("\\R")) {
            String line = raw.trim();
            if (line.startsWith("[") && line.endsWith("]")) {
                String name = line.substring(1, line.length() - 1).trim().toLowerCase(Locale.ENGLISH);
                sawMain |= "main".equals(name);
                section = "main".equals(name) ? main
                        : "sideboard".equals(name) || "commander".equals(name) ? side
                        : null; // metadata, planes, schemes, ...
            } else if (section != null && !line.isEmpty()) {
                int bar = line.indexOf('|');
                section.append(bar >= 0 ? line.substring(0, bar).trim() : line).append('\n');
            }
        }
        if (!sawMain) {
            return null;
        }
        return side.length() == 0 ? main.toString() : main + "//sideboard\n" + side;
    }
}
