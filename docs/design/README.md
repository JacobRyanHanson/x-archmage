# Archmage design brief

Every decision below was taken by looking at the clients people most often praise (Legends of Runeterra, Hearthstone,
MTG Arena, MTGO's 2025 overhaul, Balatro, Marvel Snap, Gwent) and the app UIs held up as best-in-class (Linear,
Raycast, Discord, Steam). It also draws on XMage's own GUI issue tracker. Sources are linked inline; the full research
notes are in [research-ux.md](research-ux.md) and [research-visual.md](research-visual.md).

## 1. Direction

**A tactile table inside a calm frame.**

- **The battlefield is lightly skeuomorphic**, like LoR and Hearthstone. Cards behave like physical objects: depth,
  lift, glows. Riot: "Everything you interact with should feel like it's a physical object."
- **Everything around the battlefield is flat and quiet**, like Linear and Raycast: lobby, deck builder, dialogs and side
  panels. Elevation comes from lighter surfaces and 1px hairlines, not shadows.
- **Card art is the only saturated thing on screen.** Chrome is near-neutral; one antique-gold accent marks primary
  actions and playable cards.
- **No ambient particles over cards, and every effect can be switched off.** Arena is criticised for effects that cover
  the board and for dimming tapped cards. XMage players pushed back on effects that cannot be disabled (#8301).

## 2. Fixing XMage's documented pain points

| XMage problem (GitHub / forums) | Archmage answer |
| --- | --- |
| Hi-DPI broken (#969, the most-discussed GUI issue) | Vector UI: CSS px plus a single UI-scale setting that follows OS DPI |
| Stacked tokens can't be picked individually (#12513, #7262) | Group identical permanents with ×N, split as soon as any member differs (tapped, combat, counters, face); click the stack to fan it out |
| Stops only changeable in preferences (#5633) | A phase strip that is always visible, with a stop toggle per step for your turn and opponents' turns, changeable mid-game |
| Popups in the top-left corner, not resizable, block the board (#12281, #12672) | A full-width prompt banner just above the hand plus non-modal panels that can be collapsed ("peek") |
| Player panels waste space (#12455) | Compact player plates: avatar ring, life, counters, zone counts |
| Graveyard/exile cover the battlefield | Zone pills on the player plate open a side drawer, never an overlay on the battlefield |
| Vague prompts (#1802) | Prompt text shown verbatim from the server (behavior parity) in a large, prominent prompt banner |
| Player targets not highlighted (#9264) | Player plates glow with the same "legal target" ring as cards |
| No visibility of "always do X" choices (#9178) | "Automations" panel listing the active auto-yields and auto-answers |
| Can't tell match state (lobby/sideboarding/waiting) | A persistent banner showing match state, e.g. "Sideboarding · Game 2 of 3" |
| Deck editor removes a card on double-click (#13709) | Explicit −/+ controls and keys; double-click adds |

## 3. Visual system (tokens in `ui/src/styles/index.css`)

- **Surfaces**: `#0C0D10 / #14161A / #1C1F24 / #262A31`, with hairlines at 8% and 14% white.
- **Text**: `#EDEAE3 / #B3AEA4 / #959086`. All pass WCAG AA (4.5:1 or better) on every surface.
- **Accent**: antique gold `#E2B356`, used for primary actions and playable cards only.
- **Semantic**: success `#4CC38A`, danger `#F26D6D`, warning `#F2994A`, info `#5AA8F0`.
- **Magic colors**, tuned for dark backgrounds: W `#F0E4C0`, U `#4FA6EE`, B `#A897C2` (desaturated violet so it stays
  visible), R `#F2694F`, G `#4DB877`, C `#B8B4AC`.
- **Type**:
  - Cinzel 600 is the display face, used only for headings, the inspector card name and match results. It is the free
    stand-in for Riot's Beaufort.
  - Inter is the UI face (Inter Display at 20px and up).
  - Geist Mono for typed text: chat commands, deck lists, key caps.
  - Life totals, P/T and timers use Inter with tabular figures (`tnum`).
- **Radii**: 6px controls, 10px panels, 14px modals, 4.5% for card corners.
- **Icons**:
  - Lucide (ISC) for chrome.
  - Andrew Gioia's Mana font (OFL font, MIT CSS) for mana symbols. Glyph shapes stay intact, so color is never the
    only signal.
  - Keyrune font (OFL) for set symbols, with our own CSS because Keyrune's CSS is GPL.

## 4. Motion

- **Chrome**: 120–200ms, `cubic-bezier(.2,0,0,1)`, no bounce.
- **Cards**:
  - Arrive with emphasized-decelerate `(.05,.7,.1,1)` over 320–400ms and leave with emphasized-accelerate
    `(.3,0,.8,.15)` over 200ms.
  - Hover lifts −12px and scales ×1.05. Selection lifts −24px and scales ×1.08.
- **Overshoot** `(.34,1.56,.64,1)` only when a counter or life total changes and when a card lands.
- **Tapping** is a 90° rotation over 200ms. Tapped cards are never dimmed.
- **Never block the game on an animation.** With `prefers-reduced-motion` or the in-app toggle, movement becomes a
  150ms cross-fade, numbers change instantly, and there is no shake.

## 5. Game table layout

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│ match · turn 7 · Your turn   [U][Up][D] [M1] [BC]…[CL]   Hand  Board  Game    │
├──────────────────────────────────────────────────────────────────┬────────────┤
│ opponent plate                                                   │ STACK      │
│   opp lands | other permanents                                   │ ZONES      │
│   opp creatures (toward center)                                  │ LOG        │
│   ──────────────── combat line ────────────────                  │ CHAT       │
│   your creatures (toward center)                                 │ HINTS      │
│   your lands | other permanents                                  │            │
├──────────────────────────────────────────────────────────────────┤            │
│ PROMPT: "Choose target creature"   [Cancel] [ To Combat ▸ ]      │ message    │
├──────────────────────────────────────────────────────────────────┼────────────┤
│ hand (playable cards ringed gold)                                │ your plate │
└──────────────────────────────────────────────────────────────────┴────────────┘
```

- **Top bar**: the match, the turn, the phase strip with its stop toggles, and the Hand, Board and Game buttons.
- **Right panel**: Stack (top first), Zones, Log, Chat and Card hints as tabs, the message box under them, and your
  player plate at its foot beside the hand. It can be minimised to a strip of icons. Opponents' plates sit on their
  side of the battlefield.
- **Prompt**: one banner across the table just above the hand, the question at the left and every button at the right
  on one line.
- **Rows** follow Arena. Creatures sit nearest the center line and lands nearest the player. Planeswalkers, battles and
  other permanents go to the right of the lands. Attackers step forward across the combat line.
- **Small cards** are art-crop tiles. The name strip and P/T badge are drawn by our UI, not baked into the card image,
  which avoids Arena's unreadable alt-art P/T. Modified P/T is green when raised and red when lowered or damaged.
- **Counters** are pill chips at the top-left of a card.
- **Inspector**: a large card preview appears after 300ms of hover (Arena/MTGO default). Holding `Q` shows it at full
  height, as in MTGO's Large Zoom.
- **The primary button names the next step** ("To Combat", "End Turn"), following MTGO's November 2025 update.
- **The pass mode is always visible** and never switches itself off silently. Arena players complain that full control
  quietly turns off.

## 6. Keyboard

The defaults are XMage's existing hotkeys, so muscle memory carries over and behavior is unchanged: F2 confirm,
F4/F5/F7/F9/F11 pass modes, F3 cancel skip. Arena-style aliases are added: `Space` confirms, `Enter` passes. Every key
can be rebound, and one shortcut sheet lists them all (`?`).
