# UX research: XMage pain points and patterns from other clients

Collected 2026-12. Sources: the magefree/mage GUI tracker (249 open GUI issues at the time), SlightlyMagic forums, Wizards
feedback forums, MTGO news posts, and guides to the Arena interface. Reddit threads on XMage's UI were sparse.

## 1. XMage pain points, roughly ranked by how much discussion they get

1. **Hi-DPI scaling is broken.** On scaled displays the UI is tiny or pixelated, and the workarounds are fragile JVM
   flags. — <https://github.com/magefree/mage/issues/969>
2. **Stacked tokens are hard to use.** Tokens in different states (attacking, transformed, different counters) are
   grouped together, so you can't pick one for attacks, blocks or targets. — #12513, #7262
3. **No in-game stop toggles.** Stops can only be changed in preferences, which leads to clicking through every step and
   misclicking past the opponent's attack step. — #5633
4. **Popups behave badly.** They open in the top-left corner, can't be resized, and the damage-assignment dialog breaks
   at large font sizes. — #12281, #12672, #13569
5. **The layout wastes space.** Player panels are too big (#12455). Users asked for creatures placed toward the opponent
   and attackers moved forward, as on MTGO (#452).
6. **Graveyard and exile are awkward.** Users want them visible without covering the battlefield, and cards selected for
   delve aren't highlighted. — <https://www.slightlymagic.net/forum/viewtopic.php?p=196490>
7. **Prompts are vague.** For example, a copied spell's "new target" prompt reads as if it changes the original. — #1802
8. **Targeting and playability cues are wrong or missing.** Player icons aren't highlighted as valid targets (#9264).
9. **Trigger ordering is painful** when many triggers fire at once (#9145). You also can't see which "always do X"
   choices you've saved (#9178).
10. **You can't tell where you are in a match** (lobby, sideboarding, or waiting). Chat and log sit in separate boxes,
    and the deck editor deletes a card on double-click (#13709).

## 2. What other clients do well

- **Battlefield (Arena).**
  - Arena puts lands in the row nearest the player, creatures toward the middle, other permanents to the right of the
    lands, and planeswalkers at the far right.
    — <https://www.hipstersofthecoast.com/2018/03/how-to-play-mtg-arena-the-in-match-screen/>
  - Arena's team says "combat feeling right consistently ranked as the priority" over showing who owns what.
    — <https://magic.wizards.com/en/news/mtg-arena/we-put-battles-on-mtg-arena-what-was-that-like>
- **Hover zoom (MTGO 2025).**
  - MTGO made hover zoom the default, with its delay tuned starting from Arena's values.
  - Large Zoom (middle mouse button or Q+hover) shows the card at nearly the full window height.
  - MTGO deliberately added no size or delay settings and tuned the defaults instead.
  - Source: <https://mtgo.com/news/frame-refactor>
- **Priority and stops.**
  - Arena has a clickable phase strip where clicking a phase sets a stop, with different colours for your turn and the
    opponent's.
  - Arena's keys: Space passes priority, Enter passes until the opponent acts, Shift+Enter passes the turn, Ctrl gives
    full control for one turn.
  - MTGO's November 2025 update changed the OK button to name the next step (for example "To Combat").
    — <https://www.mtgo.com/news/qol-nov2025>
  - Players dislike temporary full control turning itself off silently.
- **Stack and auto-yield.**
  - MTGO lets you right-click a stack item to yield until end of turn, always yield, or always answer yes/no. Saved
    choices get a yellow marker and one key clears them all. — <https://www.mtgo.com/news/combo-play-improvements>
  - Forge scopes yields to this turn, this game, or always.
  - Arena adds a "Resolve All" button when many triggers pile up.
- **Targeting and combat.**
  - Cockatrice draws arrows between cards.
  - Arena lets you hover the defending player to see which attackers are still unblocked.
- **Hand.** Arena fans the hand along the bottom edge and outlines playable cards. Cards you can play from other zones sit
  next to the hand.
- **Deck builder.**
  - Arena's search accepts Scryfall-style terms, but players ask for negation, which it doesn't support.
    — <https://mtgazone.com/advanced-search/>
  - Implement the full syntax (<https://scryfall.com/docs/syntax>).
  - Show a live mana curve, a colour-pip breakdown and a type breakdown.
  - Let players paste a decklist as text.
  - Use a remove button instead of double-click-to-delete.
- **Lobby.**
  - MTGO's 2025 additions: a Play button on each deck, Quick Play with your last deck, Play Now greyed out when the deck
    is illegal, and event labels that state the format.
  - SpellTable shows a turn indicator plus life, poison and commander damage per player.
    — <https://spelltable.wizards.com/>

## 3. Accessibility

- **Colour must never be the only signal**, and players need a high-contrast option.
  — <https://gameaccessibilityguidelines.com/basic/>
- **Every key should be rebindable.**
  — <https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107>
- **Card text should scale and backgrounds should stay quiet.** Bright battlefields strain the eyes, and players ask for
  bigger, higher-contrast mana symbols. — <https://mtgrocks.com/mtg-arena-is-still-missing-critically-needed-features/>
- **Use WCAG AA contrast**: at least 4.5:1 for text. — <https://www.w3.org/TR/WCAG21/#contrast-minimum>
- **Make visual effects and sound optional.** — <https://github.com/magefree/mage/issues/8301>
