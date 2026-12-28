package archmage.bridge;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class DeckTextTest {

    @Test
    void dropsALeadingByteOrderMark() {
        assertEquals("1 [M10:146] Lightning Bolt", DeckText.withoutBom("\uFEFF1 [M10:146] Lightning Bolt"));
        assertEquals("1 Shock", DeckText.withoutBom("1 Shock"));
    }

    @Test
    void readsAForgeDeckAsAList() {
        String forge = "[metadata]\r\nName=Goblins\r\n[Commander]\r\n1 Krenko, Mob Boss|M13|1\r\n"
                + "[Main]\r\n4 Lightning Bolt|M10\r\n\r\n20 Mountain\r\n[Sideboard]\r\n2 Shock|M19\r\n";
        assertEquals("4 Lightning Bolt\n20 Mountain\n//sideboard\n1 Krenko, Mob Boss\n2 Shock\n",
                DeckText.forgeAsList(forge));
        assertEquals("4 Lightning Bolt\n", DeckText.forgeAsList("[main]\n4 Lightning Bolt|M10"));
    }

    @Test
    void anythingElseIsNotForge() {
        assertNull(DeckText.forgeAsList("4 [M10:146] Lightning Bolt\nSB: 1 [M19:156] Shock\n"));
        assertNull(DeckText.forgeAsList("4 Lightning Bolt\n20 Mountain\n"));
    }
}
