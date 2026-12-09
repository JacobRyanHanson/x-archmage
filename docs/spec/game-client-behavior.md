# XMage in-game client behavior spec (old Swing client → web UI contract)

> **Paths.** Source references use upstream XMage's layout at the commit in `UPSTREAM`. In this repo the engine modules live under `engine/`: `Mage/` → `engine/core/`, `Mage.Common/` → `engine/common/`, `Mage.Server/` → `engine/server/`, `Mage.Server.Plugins/Mage.X.Y/` → `engine/server-plugins/x-y/` (kebab-case), `Mage.Sets/` → `engine/sets/`, `Mage.Tests/` → `engine/tests/`, `Utils/` → `tools/cards/`. `Mage.Client/` was removed; read it in upstream.

Status: reference spec, derived from reading the old Swing client source. Any behavior here that the new UI changes will change what the server sees.

## 0. Conventions and paths

Old client source root (read-only): `Mage.Client/src/main/java/` from upstream XMage. References in this document are relative to it:

| Short prefix | Full path |
|---|---|
| `client/` | `Mage.Client/src/main/java/mage/client/` |
| `arcane/` | `Mage.Client/src/main/java/org/mage/card/arcane/` |

Server and engine references point into this repo (`x-archmage`):

| Short name | Path |
|---|---|
| `HumanPlayer` | `Mage.Server.Plugins/Mage.Player.Human/src/mage/player/human/HumanPlayer.java` |
| `GameController` | `Mage.Server/src/main/java/mage/server/game/GameController.java` |
| `GameSessionPlayer` | `Mage.Server/src/main/java/mage/server/game/GameSessionPlayer.java` |
| `PlayerImpl` | `Mage/src/main/java/mage/players/PlayerImpl.java` |
| `GameImpl` | `Mage/src/main/java/mage/game/GameImpl.java` |
| `PlayerQueryEvent` | `Mage/src/main/java/mage/game/events/PlayerQueryEvent.java` |
| Views | `Mage.Common/src/main/java/mage/view/*` |

Every game callback carries `objectId` = **gameId**. Client responses are always addressed by gameId.

The old client calls `mage.client.SessionHandler.*`, a thin static wrapper around `SessionImpl`. The method names below are the `SessionImpl` methods the bridge exposes 1:1:

| Method | Used for |
|---|---|
| `sendPlayerUUID(gameId, UUID)` | object, player or option pick |
| `sendPlayerBoolean(gameId, boolean)` | yes/no/ok/done/cancel |
| `sendPlayerInteger(gameId, int)` | numbers, plus "pass" in a few places |
| `sendPlayerString(gameId, String)` | choice values, `"special"`, multi-amount |
| `sendPlayerManaType(gameId, playerId, ManaType)` | mana pool click |
| `sendPlayerAction(PlayerAction, gameId, Object data)` | everything in section 4 |

Others:

- Lifecycle: `joinGame(gameId)`, `watchGame(gameId)`, `getGameChatId(gameId)`.
- Replay: `startReplay`, `stopReplay`, `nextPlay`, `previousPlay`, `skipForward(gameId, int moves)`.
- Leaving: `stopWatching(gameId)`, `quitMatch(gameId)`.
- Other: `cheatShow(gameId, playerId)`, `sendChatMessage(chatId, text)`, `updatePreferencesForServer(UserData)`.

**Data typing is load-bearing.** The server dispatches on Java runtime type:

- `PlayerResponse` has separate UUID, Boolean, Integer, String and ManaType slots.
- `sendPlayerAction` data is checked with `instanceof UUID`, `instanceof Integer` and `instanceof String`.

So the bridge must turn JSON into the exact Java type listed for each call. For example, `ROLLBACK_TURNS` needs `Integer` (not Long), and `REQUEST_PERMISSION_TO_SEE_HAND_CARDS` needs `UUID` (not String). Otherwise the server silently ignores the call.

---

## 1. Transport-level client logic

### 1.1 Callback dispatch, ordering and dropping of outdated messages

`client/remote/CallbackClientImpl.java`

- `onCallback` is `synchronized` (`:63`). Its steps, in order:
  1. Decompresses the payload.
  2. **Before** switching to the UI thread, if the payload is a `GameClientMessage`, does `firstGameData.putIfAbsent(objectId, msg)` (`:72-74`). Used for reconnect, see 1.2.
  3. Everything else runs in `SwingUtilities.invokeLater`, so callbacks are processed strictly in arrival order, one at a time.
- Every callback has a per-user-session increasing `messageId`, assigned server-side when the callback is sent.
- Each `ClientCallbackMethod` has a `ClientCallbackType` (`Mage.Common/.../interfaces/callback/ClientCallbackType.java`):

  | Type | canComeInAnyOrder | mustIgnoreOnOutdated | Methods (in-game) |
  |---|---|---|---|
  | `UPDATE` | true | **true** | GAME_UPDATE, GAME_UPDATE_AND_INFORM, REPLAY_UPDATE |
  | `TABLE_CHANGE` | false | false | START_GAME, GAME_INIT, GAME_OVER, END_GAME_INFO, WATCHGAME, REPLAY_GAME, REPLAY_INIT, REPLAY_DONE |
  | `MESSAGE` | true | false | GAME_INFORM_PERSONAL, GAME_ERROR, CHATMESSAGE, VIEW_LIMITED_DECK, VIEW_SIDEBOARD |
  | `DIALOG` | false | false | GAME_ASK, GAME_TARGET, GAME_SELECT, GAME_CHOOSE_ABILITY, GAME_CHOOSE_PILE, GAME_CHOOSE_CHOICE, GAME_PLAY_MANA, GAME_PLAY_XMANA, GAME_GET_AMOUNT, GAME_GET_MULTI_AMOUNT, USER_REQUEST_DIALOG |
  | `CLIENT_SIDE_EVENT` | true | true | GAME_REDRAW_GUI (client only) |

- **Outdated rule** (`:87-113`), skipped for `CLIENT_SIDE_EVENT`:
  - `lastAny` = the max of `lastMessages` values. `lastMessages` holds the last messageId per type, but **only** for `TABLE_CHANGE` and `DIALOG`, the types that cannot come in any order (`:110-112`). It is initialised with 0 for every type (`:48-53`) and cleared on a new connection (`:56-60`).
  - If `lastAny > callback.messageId`:
    - Types with `mustIgnoreOnOutdated` (only `UPDATE`) are **dropped**.
    - Everything else is processed anyway.
  - In effect: drop a GAME_UPDATE, GAME_UPDATE_AND_INFORM or REPLAY_UPDATE if a later TABLE_CHANGE or DIALOG message has already been handled. Never drop dialogs, game over, messages or errors.
- The new UI must reproduce this exactly. Otherwise a stale update that arrives after a dialog wipes the dialog's highlights (see 2.2: `updateGame` replaces options and targets).

### 1.2 Missing game data and reconnect

- **START_GAME** (`CallbackClientImpl.java:117-139`):
  1. Calls `gameStarted(...)`, which makes `MageFrame.showGame` create a **new** game pane every time.
  2. If `gamePanel.isMissGameData()` is true (`client/game/GamePanel.java:1774-1776`: `lastGameData.game == null || players empty`) and `firstGameData` has a message for this gameId:
     - Calls `gamePanel.init(msgId, firstMsg.getGameView(), true)`.
     - Then calls `sendPlayerUUID(gameId, UUID.randomUUID())` (`:132`).
  - The random UUID forces the server to re-send the pending request. `HumanPlayer` rejects an unknown UUID and loops back to re-fire the current priority, target or choice event.
  - The new UI should do the same after a (re)join whenever it has no game state yet.
  - In Archmage the bridge keeps each game's first game data (`firstGameData`). Once `joinGame` returns true, the UI calls `bridge.resendFirstGameData(gameId)`. The bridge sends that GameView as `GAME_INIT` to a game screen that has no game data yet, and returns `true` only when it did so (the screen had no data and first data existed, as upstream). Only then does the UI send `sendPlayerUUID(gameId, <random UUID>)`.
- **`updateGame(msgId, gv, ...)`** (`GamePanel.java:1072-1083`): if the client has no player panels yet but the GameView has players, it calls `init(msgId, gv, false)` first. This is the "reconnection" path.

### 1.3 The per-game state kept by the client (`LastGameData`)

`GamePanel.java:161-229`. Each time a GameView arrives, `keepLastGameData` (`:1778-1784`) **replaces** all five fields:

| Field | Meaning |
|---|---|
| `messageId` | id of the message that brought this GameView |
| `game` | the GameView |
| `showPlayable` | whether `canPlayObjects` is shown (see 6.2) |
| `options` | the dialog's options map, or null |
| `targets` | the selectable ids for GAME_TARGET, or null |

- There is no merging: whatever the latest callback carried is the whole state.
- `getChosenTargets()` = `options["chosenTargets"]` as `Set<UUID>`, else empty.
- `allCardsIndex` is built from:
  - myHand, myHelperEmblems, stack, all exile zones, lookedAt (CardView entries only), revealed
  - every player's battlefield, graveyard, topCard and command objects (dungeons are converted to CardView)
- It is used to resolve ids into card hints, e.g. `ChoiceHintType.GAME_OBJECT` in choice dialogs.

---

## 2. Callbacks: what is read, shown and sent

Shared helpers, used by almost every handler:

- **`updateGame(msgId, gv, showPlayable, options, targets)`** (`GamePanel.java:1072`) → `keepLastGameData` → `prepareSelectableView()` (see 6.1) → `updateGame()` (2.2).
- **`hideAll()`** (`:2184-2189`) hides the pick-target and pick-pile dialogs, the ability picker and card-zoom popups.
- **`DialogManager.fadeOut()`** closes the client-side exile and emblem viewer dialogs.

### 2.1 Summary table

| Callback | Payload class / fields read | Client handler | showPlayable | Feedback mode | User response(s) sent |
|---|---|---|---|---|---|
| START_GAME | `TableClientMessage`: currentTableId, parentTableId, gameId, playerId | `gameStarted` → `GamePanel.showGame` (`:829-871`) | – | – | `getGameChatId`, `joinGame(gameId)`; reconnect trick (1.2) |
| WATCHGAME | `TableClientMessage`: currentTableId, parentTableId (objectId = gameId) | `GamePanel.watchGame` (`:873-907`) | – | – | `getGameChatId`, `watchGame(gameId)` |
| REPLAY_GAME | objectId = gameId | `GamePanel.replayGame` (`:909-929`) | – | – | `startReplay(gameId)` |
| GAME_INIT | `GameView` | `init(msgId, gv, true)` (`:944-958`) | – | – | none |
| REPLAY_INIT | `GameView` | `init` | – | – | none |
| GAME_UPDATE | `GameView` | `updateGame(msgId, gv, true, null, null)` (`CallbackClientImpl:409-416`) | **true** | unchanged; connected dialog removed (2.2) | none |
| REPLAY_UPDATE | `GameView` | `updateGame(msgId, gv)` = showPlayable false, options and targets null | false | unchanged | none |
| GAME_UPDATE_AND_INFORM | `GameClientMessage`: gameView, message | `inform` (`:2095-2098`) | false | INFORM (no buttons) | none |
| GAME_INFORM_PERSONAL | `GameClientMessage`: message | modal `JOptionPane` "Game message" (`CallbackClientImpl:451-458`); GameView ignored | – | – | none (OK only closes it) |
| GAME_ASK | `GameClientMessage`: gameView, message, options | `ask` (`:1769-1772`) | false | QUESTION | `sendPlayerBoolean(true or false)`; auto-answer actions (5.3) |
| GAME_TARGET | `GameClientMessage`: gameView, message, cardsView1, targets, flag (= required), options | `pickTarget` (`:2060-2093`) | false | `required ? INFORM : CANCEL` | `sendPlayerUUID(id)` per click; `sendPlayerBoolean(false)` = done/cancel; trigger-order actions (4.4) |
| GAME_SELECT | `GameClientMessage`: gameView, message, options | `select` (`:2109-2154`) | **true** | SELECT | `sendPlayerUUID` (click), `sendPlayerBoolean(false)` (Done/pass), `sendPlayerString("special")`, `sendPlayerManaType`, UNDO, skip actions |
| GAME_CHOOSE_ABILITY | `AbilityPickerView`: gameView, message, choices (ordered `Map<UUID,String>`) | `pickAbility` (`:2176-2182`) | false | unchanged | `sendPlayerUUID(choiceId)` or `sendPlayerBoolean(false)` |
| GAME_CHOOSE_PILE | `GameClientMessage`: gameView, message, cardsView1, cardsView2 | `pickPile` (`:2257-2273`) | false | unchanged | `sendPlayerBoolean(true = pile 1, false = pile 2)` |
| GAME_CHOOSE_CHOICE | `GameClientMessage`: gameView, choice (`Choice`) | `getChoice` (`:2231-2255`) | false | unchanged | `sendPlayerString(value or null)` |
| GAME_PLAY_MANA | `GameClientMessage`: gameView, message, options | `playMana` (`:2156-2162`) | **true** | CANCEL | `sendPlayerUUID` (mana source), `sendPlayerBoolean(false)` (cancel), `sendPlayerString("special")`, `sendPlayerManaType` |
| GAME_PLAY_XMANA | `GameClientMessage`: gameView, message | `playXMana` (`:2164-2170`) | true | CONFIRM | `sendPlayerBoolean(true or false)`. **Never fired by the current engine** (no `firePlayXManaEvent` callers) |
| GAME_GET_AMOUNT | `GameClientMessage`: gameView, message, min, max | `getAmount` (`:2201-2213`) | false | unchanged | `sendPlayerInteger(n)` (cancel path, `sendPlayerBoolean(false)`, is unreachable) |
| GAME_GET_MULTI_AMOUNT | `GameClientMessage`: gameView, messages (`List<MultiAmountMessage>`), min, max, options | `getMultiAmount` (`:2215-2229`) | false | unchanged | `sendPlayerString("v1 v2 ...")` or `sendPlayerBoolean(false)` (cancel) |
| GAME_OVER | `GameClientMessage`: gameView, options, message | `endMessage` (`:2100-2107`) | false | END ("Close game") | none to server; Close removes the game pane |
| END_GAME_INFO | `GameEndView` | `MageFrame.showGameEndDialog` (`client/dialog/GameEndDialog.java`) | – | – | none |
| REPLAY_DONE | `String` message | `endMessage(msgId, null, null, msg)`, which **NPEs** (gotcha G1) | – | – | – |
| GAME_ERROR | `String` | error dialog "SERVER / game error" with the text plus the last 20 game-log lines (`CallbackClientImpl:268-305`) | – | – | none |
| USER_REQUEST_DIALOG | `UserRequestMessage` | `UserRequestDialog` (`client/dialog/UserRequestDialog.java`) | – | – | see 4.3 |
| VIEW_LIMITED_DECK / VIEW_SIDEBOARD | `TableClientMessage` | deck viewer (`CallbackClientImpl:472-485`) | – | – | none |
| CHATMESSAGE | `ChatMessage` | game log or chat; `MessageType.GAME` goes to the game log (`:164-206`) | – | – | – |

"unchanged": the handler does not call `prepareFeedback`. It does call `updateGame()`, which runs `feedbackPanel.updateOptions(options)` (`GamePanel.java:1318-1319`). So button **labels** can still change via `UI.*.btn.text` while the mode stays the same.

### 2.2 `updateGame()`: the redraw used by every GameView message

`GamePanel.java:1085-1323`. In order:

1. **Hands** (`:1086-1130`).
   - Watcher (`playerId == null`) with empty `watchedHands`: the hand area is hidden.
   - Otherwise `handCards` is built from:
     - `watchedHands` (map of player name → SimpleCardsView)
     - for players: `"Your hand"` → `myHand`, plus `opponentHands` (hands of players you control, e.g. Mindslaver)
   - The selected hand key falls back to "Your hand". For watchers it is the first key.
   - `hideAll()` is called **here** (hides pick dialogs and the ability picker).
   - `btnSwitchHands` is visible when there is more than one hand (players) or any hand (watchers).
   - When `opponentHands` changes between empty and non-empty, a modal message appears:
     - "You control other player's turn. Use "Switch Hand" button..."
     - "You lost control on other player's turn."
   - SimpleCardView entries are turned into full cards **client-side** (`CardsViewUtil.convertSimple`) via the local card DB, by set code and card number.
2. **Phase and turn labels**: `txtPhase` = `phase`, `txtStep` = `step`, `txtActivePlayer` = `activePlayerName`, `txtPriority` = `priorityPlayerName`, `txtTurn` = `turn`. The phase-bar highlight follows `step` (`:1507-1564`).
3. **Possible attackers and blockers** (`:1151-1180`): `options["possibleAttackers"]` / `options["possibleBlockers"]` (`List<UUID>`) → `PermanentView.setCanAttack(true)` / `setCanBlock(true)` on matching battlefield permanents (red overlay, see 6.2).
4. **Player panels**: `PlayAreaPanel.update(gv, playerView, lastGameData.targets, chosenTargets)` for each player. For the own player (`playerId`) also `skipButtons.updateFromPlayer(player)` (5.4).
5. **Open windows**:
   - Graveyard and sideboard windows are refreshed. Closed ones are forgotten.
   - **Top-library window** opens automatically whenever `player.topCard != null` (`:1209-1213`; e.g. "play with the top card revealed").
6. **Stack**: `stackObjects.loadCards(gv.stack, ...)` (`:1503-1505`), displayed top of stack first (reverse order).
7. **Exile**: for every `ExileView` in `gv.exile` (named exile zones such as "Exiled by Banisher Priest"), a non-closable window is **auto-created and shown** and refreshed (`:1250-1259`).
8. **Revealed / looked-at / companion windows** (`:1707-1736`): one window per `RevealedView` / `LookedAtView` name.
   - Companion windows close when the companion is gone.
   - Revealed and looked-at windows **stay open with their last content** until the user closes them. The server stops sending them after the next priority (`GameImpl.firePriorityEvent` clears lookedAt and revealed).
9. **Combat**: `CombatManager.showCombat(gv.combat)` if non-empty, else `hideCombat` (`:1275-1279`). See 6.4.
10. **Players who left**: their panels shrink.
11. `feedbackPanel.disableUndo(); feedbackPanel.updateOptions(lastGameData.options)` (`:1318-1319`).
    - `updateOptions(null)` (any plain GAME_UPDATE, REPLAY_UPDATE or GAME_UPDATE_AND_INFORM) **removes the "connected dialog"**, i.e. the ShowCardsDialog opened by GAME_TARGET.
    - It does **not** reset button labels or mode.

### 2.3 GAME_ASK (yes/no question)

`GamePanel.ask` (`:1769-1772`):

- `updateGame(msgId, gv, false, options, null)`
- then `prepareFeedback(QUESTION, message, "", special = false, options, needFeedback = true, phase)`

Feedback panel (section 5): left "Yes", right "No".

- `options["UI.left.btn.text"]` / `["UI.right.btn.text"]` relabel them. Mulligan sends `"Mulligan"` / `"Keep"` (`HumanPlayer:437-470`). `chooseUse` sends the card's own texts (`HumanPlayer:478-530`).
- The action semantics do not change: **left → `sendPlayerBoolean(true)`, right → `sendPlayerBoolean(false)`**. Mulligan = true, Keep = false.
- Secondary text comes from `options["secondMessage"]`.
- `options["originalId"]` (UUID; set when the ask has a source ability, `PlayerQueryEvent.askEvent:149-157`) and `options["autoAnswerMessage"]` (String, default = the message) feed the auto-answer popup (5.3).
- Server rule: any boolean answers the question.

### 2.4 GAME_TARGET (pick target, cards or triggered-ability order)

`GamePanel.pickTarget` (`:2060-2093`):

1. `updateGame(msgId, gv, false, options, targets)`. `targets` (Set<UUID>) becomes `lastGameData.targets`, so matching objects on battlefield, hands, stack, graveyards, exile, command zone, and player avatars are marked **choosable** (6.1).
2. `hideAll(); fadeOut(); clearPickTargetDialogs()` removes the previous target dialogs.
3. `options["queryType"]` (`PlayerQueryEvent.QueryType`, always present: `PlayerQueryEvent:88`):
   - `PICK_ABILITY` → the trigger-order popup menu is attached (4.4).
   - `PICK_TARGET` → normal.
4. If `cardsView1` is non-empty, a `ShowCardsDialog` opens (`client/dialog/ShowCardsDialog.java:94-130`):
   - title = message
   - **modal iff `required`**
   - cards whose id is in `options["chosenTargets"]` are marked selected (green)
   - cards whose id is in `options["possibleTargets"]` are marked choosable (yellow)
   - Other cards are shown but not highlighted, and **clicking them still sends their UUID**. The server ignores ids that are not possible targets.
   - The dialog is stored as `options["dialog"]` (client-side mutation of the options map). `FeedbackPanel.updateOptions` treats it as the "connected dialog", which is removed when the next options-less update arrives.
5. `prepareFeedback(required ? INFORM : CANCEL, message, "", gv.special, options, true, phase)`:
   - required: no buttons at first.
   - not required: right button "Cancel".
   - Then `updateOptions` applies `options["UI.right.btn.text"]`. `HumanPlayer.getOptions` (`:893-903`) sets it to `"Done"` **as soon as `target.getTargets().size() >= minTargets`**. Then a "Done" right button appears even in INFORM (required) mode. `HelperPanel.setRight` makes it visible.
   - Both "Done" and "Cancel" send `sendPlayerBoolean(false)`.
6. Responses:
   - Click an object, card in the dialog, or player avatar → `sendPlayerUUID(id)`.
   - Server (`HumanPlayer:738-822`):
     - clicking an already chosen id **un-chooses** it
     - a possible id is added
     - the dialog re-fires with an updated `chosenTargets` until the choice is complete
     - boolean = done (if enough chosen) or cancel (if not required)
7. Auto-choice is entirely server-side (`target.tryToAutoChoose`, driven by `UserData.autoTargetLevel`). The client never auto-picks targets.

Server-side variants that all arrive as GAME_TARGET:

- **Battlefield or player targets**: `cardsView` empty; `targets` = possible ids; options contain `chosenTargets`, `targetZone`, maybe `UI.right.btn.text`.
- **Cards** (library search, choose from hand, etc.: `HumanPlayer:907-990`): `cardsView` = the cards; options contain `possibleTargets`, `chosenTargets`, `targetZone`, `UI.right.btn.text`.
- **Permanents list** (`GameController:909-923`): `cardsView` = PermanentViews.
- **Select attacker to block** (`HumanPlayer:2203`, required = false): click an attacker UUID; boolean = cancel.
- **Triggered-ability order** (`HumanPlayer:1650`; `PlayerQueryEvent:192-194`):
  - message "Pick triggered ability (goes to the stack first)", required = **true**, `targets` = null, `queryType = PICK_ABILITY`.
  - `cardsView` holds `AbilityView`s.
  - The client swaps each AbilityView for its source card and sets `isAbility = true` and `ability = AbilityView` (`client/cards/CardArea.java:193-200`), so a click sends **the ability id**.
- **chooseTargetAmount** (`HumanPlayer:1089-1156`): pick a target (GAME_TARGET), then the server asks for the amount with GAME_GET_AMOUNT.

### 2.5 GAME_SELECT (priority, declare attackers or blockers)

`GamePanel.select` (`:2109-2154`):

1. `updateGame(msgId, gv, true, options, null)` → playable highlighting on.
2. `hideAll(); fadeOut(); abilityPicker.setVisible(false)`.
3. **Local only**: `holdingPriority = false` and the "Hold" label is hidden. **No UNHOLD_PRIORITY is sent**; the server resets its own flag. The menu checkbox states are reset from prefs.
4. Undo: if the own PlayerView has `statesSavedSize > 0` **and** `gv.stack` is empty → `feedbackPanel.allowUndo(...)` shows the Undo button.
5. Secondary text (client-built, before the server `secondMessage`):
   - `"Your turn"` or `"<activePlayerName>'s turn"`, then `" / " + step`
   - plus `" / priority <priorityPlayerName>"` when the priority player is not you (you control another player)
6. `prepareFeedback(SELECT, message, additionalMessage, gv.special, options + {"your_turn": true}, true, phase)` → right button "Done". The Special button shows if `options["specialButton"]` is set or `gv.special` is true.

Server meaning (`HumanPlayer:1258-1530`, priority):

- `sendPlayerBoolean` or `sendPlayerInteger` → **pass priority**. If mana is in the pool and `confirmEmptyManaPool` is set, the server asks first with a GAME_ASK.
- `sendPlayerString("special")` → special actions. A GAME_CHOOSE_CHOICE follows if any exist.
- `sendPlayerUUID(objectId)` → try to play or activate that object:
  - one usable ability → it is activated directly
  - several → GAME_CHOOSE_ABILITY
  - a face-down own card → a "look at" flow
- `sendPlayerManaType` → nothing during priority.

Messages: priority = "Play spells and abilities" (active player, main phase, empty stack) or "Play instants and activated abilities", plus " (as X)" when controlling (`GameImpl.firePriorityEvent`).

**Declare attackers** (`HumanPlayer:1842-1945`): message "Select attackers".

- `options["possibleAttackers"]` = `List<UUID>` → red attack overlay on those permanents.
- `options["specialButton"] = "All attack"` if the list is non-empty.
- Click a creature UUID → toggles it as attacker. With more than one defender, a defender-choice dialog follows.
- `"special"` → all attack.
- boolean or integer → done (validated server-side; re-asked if invalid).

**Declare blockers** (`HumanPlayer:2112-2165`): message "Select blockers".

- `options["possibleBlockers"]` = `List<UUID>`.
- Click a blocker → if more than one attacker can be blocked, a GAME_TARGET "Select attacker to block" follows (with one attacker it is auto-chosen). Clicking an existing blocker again removes it.
- boolean or integer → done.

### 2.6 GAME_PLAY_MANA

`playMana` (`:2156-2162`):

- `updateGame(..., showPlayable = true, options, null)`
- `prepareFeedback(CANCEL, message ("Pay {cost}" + controlling hint), "", gv.special, options, true, phase)`

Responses (`HumanPlayer:1678-1725`):

| User action | Sent | Server effect |
|---|---|---|
| Click a mana source (land, creature, etc.) | `sendPlayerUUID(id)` | activates its mana ability |
| Click a mana symbol in a player panel's pool | `sendPlayerManaType(gameId, thatPanelPlayerId, ManaType)` (6.5) | unlocks that mana type from the pool, **only if the playerId is your own** |
| "Special" (convoke, delve, ...) | `sendPlayerString("special")` | special mana actions |
| Cancel | `sendPlayerBoolean(false)` | cancels the payment |

### 2.7 GAME_CHOOSE_ABILITY (ability, mode or option picker)

`pickAbility` (`:2176-2182`): `updateGame(..., false, null, null)`; `hideAll`; `abilityPicker.show(apv, mousePosition)`. **The feedback panel is not changed.**

`client/components/ability/AbilityPicker.java`:

- **Items**: one per `apv.choices` entry, in map order (a `LinkedHashMap` on the server; JSON must keep the order).
  - Text = first character upper-cased, mana symbols rendered (`:113-130`).
  - The server pre-numbers abilities: `"1. rule"`, `"2. rule"` (`AbilityPickerView:23-47`).
  - Mode choice (`HumanPlayer:2548-2686`) uses `"N. text"`, or a `{P}...` prefix for paw-print modes, plus optional `"Done"` (`Modes.CHOOSE_OPTION_DONE_ID = 33e72ad6-17ae-4bfb-a097-6e7aa06b49e9`) and always `"Cancel"` (`Modes.CHOOSE_OPTION_CANCEL_ID = 0125bd0c-5610-4eba-bc80-fc6d0a7b9de6`).
- If no entry has the CANCEL id, the client appends its own **"Cancel"** item with id null.
- **Message**: `apv.message + " (single-click or hotkeys)"`, or the default "Choose spell or ability to play (single-click)" if the message is null.
- **Click** (`:338-364`):
  - id != null → `sendPlayerUUID(gameId, id)`
  - id == null (client Cancel) → `sendPlayerBoolean(gameId, false)`
  - Then the picker hides.
- **Hotkeys** (`:435-480`), bound WHEN_IN_FOCUSED_WINDOW and active only while the picker is visible:

  | Key | Action |
  |---|---|
  | `1`..`9` | picks the item whose text starts with `"N."` |
  | `Space` or `Enter` | picks the item with `CHOOSE_OPTION_DONE_ID` |
  | `Backspace` | picks `CHOOSE_OPTION_CANCEL_ID` if present; else, for the client Cancel, sends `sendPlayerBoolean(false)` (without hiding the picker) |

Server: mode chosen → returns that mode; DONE → ends; CANCEL → clears the selected modes. A boolean or unknown response → null (cancel), except for triggered abilities, which loop.

### 2.8 GAME_CHOOSE_CHOICE (list choice, replacement-effect order, card name, color, ...)

`getChoice` (`:2231-2255`) → `client/dialog/PickChoiceDialog.java` (**modal**). What it reads from `Choice`:

| Choice field | Use in the dialog |
|---|---|
| `message` | header (HTML, mana symbols); hidden if empty |
| `subMessage` | second line; hidden if empty |
| `required` | Cancel enabled iff `!required`; Esc cancels iff `!required` (`:242-247`) |
| `specialEnabled`, `specialText`, `specialHint` | a checkbox, e.g. "remember this choice" for replacement effects |
| `specialCanBeEmpty` | see OK rules below |
| `isKeyChoice()` | `keyChoices` (ordered Map key→display value) is shown; otherwise `choices` (ordered Set<String>) |
| `hintType`, `hintData` | per-item hover hints: `TEXT`, `CARD` (card name), `CARD_DUNGEON`, `GAME_OBJECT` (UUID string looked up in `allCardsIndex`); `hintData[key] = [hintTypeName, hint]` overrides per item |
| `sortEnabled`, `sortData` | sort by `sortData[key]` (Integer), ties by display value |
| `searchEnabled`, `searchText` | shows a search box with the initial text; filter = case-insensitive `value.contains(text)` (`:374-392`) |

- **OK or double-click** (`:443-477`):
  - If no row is selected and exactly one row remains after filtering, it is **auto-selected**.
  - Selected row → `choice.setChoiceByKey(key, special)` (key mode) or `setChoice(value, special)`.
  - Nothing selected but special enabled with `specialCanBeEmpty` → choice = null with the special flag.
  - Otherwise OK does nothing (the dialog stays open).
- **Cancel, Esc or window close** → `clearChoice()`.
- **Sent**:

  ```text
  prefix = choice.isChosenSpecial() ? "#" : ""
  value  = isKeyChoice ? choice.getChoiceKey() : choice.getChoice()
  sendPlayerString(gameId, value == null ? null : prefix + value)
  ```

  - Cancel therefore sends `sendPlayerString(null)`.
  - The server treats null or empty as cancel when not required, and re-asks when required (`HumanPlayer:675-731`).
  - The `#` prefix is meaningful only for replacement-effect order (`HumanPlayer:635-648`): it stores an auto-choice.
- The dialog position is remembered between choices.

### 2.9 GAME_CHOOSE_PILE

`pickPile` → `client/dialog/PickPileDialog.java` (`:57-112`; modal; previous pile dialogs are removed first).

- Shows `message` and two card lists. Clicks on cards inside it still send `sendPlayerUUID`, as for any game card; the server ignores them.
- "Pile 1" → `sendPlayerBoolean(true)`. "Pile 2" → `sendPlayerBoolean(false)`.
- Closing without picking sends nothing.

### 2.10 GAME_GET_AMOUNT

`getAmount` → `client/dialog/PickNumberDialog.java` (`:32`, `:198`).

- Spinner with range `min..max` and initial value `min`. The label reads "from min to max" ("any" when there is no max).
- Enter = OK. Cancel button **hidden**.
- OK → `sendPlayerInteger(gameId, value)`.
- The `sendPlayerBoolean(false)` cancel branch exists but is unreachable.
- Server: X announcement, `getAmount`, macro repeat count (`HumanPlayer:1760-1785`, `2229-2255`). A non-integer response is re-asked.

### 2.11 GAME_GET_MULTI_AMOUNT

`getMultiAmount` → `client/dialog/PickMultiNumberDialog.java` (`:50-170`, `:261-270`).

- `options["title"]` → window title. `options["header"]` → header HTML (mana symbols). `options["canCancel"] == true` → Cancel button visible.
- One row per `MultiAmountMessage`:
  - label = `message`; if the message is exactly `W`/`U`/`B`/`R`/`G`, it shows the mana symbol plus the colour name
  - spinner with `(defaultValue, min, max, step 1)`
- Counter "`total` out of `max`".
- OK enabled iff every value is within its own `[min, max]` and the total is within `[min, max]`.
- OK → `sendPlayerString(gameId, values joined by a single space)`, e.g. `"2 0 1"`. Cancel → `sendPlayerBoolean(false)`.
- Server (`HumanPlayer:2263-2324`) re-validates and re-asks on bad values. It accepts the boolean only if canCancel.

### 2.12 GAME_UPDATE_AND_INFORM

Sent to non-acting players, e.g. "`<step>` - Waiting for `<player>`" (`GameController.informOthers`).

- `inform` → `updateGame(msgId, gv)` with showPlayable false and options and targets **null**.
- Then `prepareFeedback(INFORM, message, "", gv.special, null, needFeedback = false, phase)`: no buttons, neutral panel colour.

### 2.13 GAME_OVER, END_GAME_INFO, GAME_ERROR

- **GAME_OVER** → `endMessage` (`:2100-2107`):
  - `updateGame(..., false, options, null)`; hideAll; fadeOut.
  - `prepareFeedback(END, message, ...)`: right button "Close game"; all arrows removed.
  - **Auto-close**: 8 s later, if the game pane is still visible, "Close game" is clicked (`FeedbackPanel.java:164-179`). Close game → `GamePanel.removeGame()`. Nothing is sent to the server.
- **END_GAME_INFO** → `GameEndDialog` shows:
  - won or lost image
  - `gameInfo` / `matchInfo` / `additionalInfo`
  - game and match durations
  - players' life
  - match result
  - It also auto-saves the game log and plays a sound.
- **GAME_ERROR** → error dialog. No response is sent.

---

## 3. Clicking things

All in-game card components are created with the gameId. The click path:

```text
arcane/CardPanel.mouseReleased (:734)
  → MageActionCallback.mouseReleased (client/plugins/adapters/MageActionCallback.java:262-296)
  → simulateCardClick (:298)
  → DefaultActionCallback.mouseClicked (client/util/DefaultActionCallback.java:13-21)
```

`DefaultActionCallback` sends:

```text
if gameId != null:
    sendPlayerUUID(gameId, card.isAbility() && card.getAbility() != null ? card.getAbility().getId() : card.getId())
```

- `mouseReleased` with `isPopupTrigger()` → nothing.
- Hand zone: a click is sent unless the card was dragged (drag threshold 20 px, `MageActionCallback:71`; hand reordering is local only).
- Any other zone → a click is sent.
- The card-click UUID is sent on **mouse release**. The hold-priority check runs on **mouse press**, so HOLD_PRIORITY goes out before the UUID (section 4.2).
- **Platform quirk**: on Linux and macOS a right-button *release* is not a popup trigger, so right-click also sends the UUID there. On Windows it does not. The intended behavior (Windows): right-click = context menu only.

| Thing clicked | Sent | Notes |
|---|---|---|
| Card in own hand | `sendPlayerUUID(card.id)` | Server maps an MDFC half to its main card (`HumanPlayer.getFixedResponseUUID:1514-1527`). |
| Card in a controlled or watched hand (SimpleCardView) | `sendPlayerUUID(card.id)` | |
| Permanent | `sendPlayerUUID(permanent.id)` | Includes tapping lands for mana during GAME_PLAY_MANA, attackers and blockers. |
| Stack object: spell | `sendPlayerUUID(spell card id)` | |
| Stack object: ability (`StackAbilityView`) | `sendPlayerUUID(stackAbility.id)` | The client shows the source card with `overrideId(stackAbility id)` and `isAbility = true` (`client/cards/Cards.java:181-197`). |
| Player avatar (or small-mode player button) | `sendPlayerUUID(gameId, playerId)` (`client/game/PlayerPanelExt.java:582, 591`) | Used for player targets; also sent outside targeting (server ignores it). |
| Mana pool symbol W/U/B/R/G/C | `sendPlayerManaType(gameId, panelPlayer.playerId, ManaType)` (`PlayerPanelExt.java:772-833, 1037-1039`) | Uses the **panel owner's** id, even on an opponent's panel; the server ignores non-own ids. |
| Card in a graveyard, exile, sideboard, top-library, revealed or looked-at window | `sendPlayerUUID(card.id)` | Same callback (cards loaded with gameId). Lets you click flashback cards, cards to choose, etc. |
| Card in a GAME_TARGET ShowCardsDialog | `sendPlayerUUID(card.id)`, or the **ability id** for triggered-ability order | |
| Card in a PickPileDialog | `sendPlayerUUID(card.id)` | The server ignores it in a pile choice. |
| Command-zone object (commander, emblem, plane, dungeon) | `sendPlayerUUID(id)` | Opened via the command-zone button → emblems dialog (`PlayerPanelExt:1050`). |
| Library counter | local: toggles the top-library window (`openTopLibraryWindow`, `GamePanel.java:1695`) | |
| Graveyard counter | local: opens the graveyard window (`:1624`) | |
| Exile counter | local: opens the exile dialog (`PlayerPanelExt:1054`) | |
| Hints button (own panel) | local hints window | |
| Cheat button (own panel, **test mode only**) | `cheatShow(gameId, playerId)` (`PlayerPanelExt:1058`) | |
| Phase bar | opens preferences, phases tab (`GamePanel.java:2946-2951`) | Local only. |
| Triggered-ability card (right-click) in the order dialog | popup menu (4.4) | |

Watchers also send card-click UUIDs. They are harmless: the server has no pending request for them.

---

## 4. PlayerAction usage (client → `sendPlayerAction(action, gameId, data)`)

### 4.1 Complete table

| PlayerAction | Data (Java type) | Trigger in the old client | File:line |
|---|---|---|---|
| PASS_PRIORITY_CANCEL_ALL_ACTIONS | null | F3, cancel-skip button, popup "F3 - Cancel active skip action" | `GamePanel.java:2938-2944`; `PlayAreaPanel.java:122-124` |
| PASS_PRIORITY_UNTIL_NEXT_TURN | null | F4, skip button, popup | `GamePanel.java:2866-2871`; `PlayAreaPanel.java:126-128` |
| PASS_PRIORITY_UNTIL_TURN_END_STEP | null | F5, skip button, popup | `GamePanel.java:2889-2895`; `PlayAreaPanel.java:130-132` |
| PASS_PRIORITY_UNTIL_NEXT_TURN_SKIP_STACK | null | **popup menu "F6 - Everything until the next turn" only**. The F6 hotkey sends nothing (G3) | `PlayAreaPanel.java:134-136` |
| PASS_PRIORITY_UNTIL_NEXT_MAIN_PHASE | null | F7, skip button, popup | `GamePanel.java:2906-2912`; `PlayAreaPanel.java:138-140` |
| PASS_PRIORITY_UNTIL_MY_NEXT_TURN | null | F9, skip button, popup | `GamePanel.java:2914-2920`; `PlayAreaPanel.java:142-144` |
| PASS_PRIORITY_UNTIL_STACK_RESOLVED | null | F10, skip button | `GamePanel.java:2922-2928` |
| PASS_PRIORITY_UNTIL_END_STEP_BEFORE_MY_NEXT_TURN | null | F11, skip button, popup | `GamePanel.java:2930-2936`; `PlayAreaPanel.java:146-148` |
| TOGGLE_RECORD_MACRO | null | F8, macro button. **Server ignores it** (`HumanPlayer:2851-2854`, `if (true) return`) | `GamePanel.java:2854-2864` |
| UNDO | null | Undo button in the feedback panel (visible only in SELECT, when own `statesSavedSize > 0` and the stack is empty) | `FeedbackPanel.java:286-288` |
| CONCEDE | null | Concede button or popup "Concede > Game" → confirm "Yes" (`CLIENT_CONCEDE_GAME`) → `MageFrame.sendUserReplay` | `GamePanel.java:2846-2852`; `PlayAreaPanel.java:339-381`; `client/MageFrame.java:1808-1866` |
| (quitMatch) | – | popup "Concede > Match" → confirm → `quitMatch(gameId)` (not a PlayerAction) | same |
| ROLLBACK_TURNS | **Integer** 0, 1, 2 or 3 | popup "Rollback": "To the start of the current turn" (0), "...previous turn" (1), "The current turn and the 2 turns before" (2), "...3 turns before" (3). Only if `gv.rollbackTurnsAllowed`, else the menu reads "Rollback, restricted". Server: must have priority; other humans get a USER_REQUEST_DIALOG | `PlayAreaPanel.java:301-337`; `GameController:563-595` |
| ADD_PERMISSION_TO_ROLLBACK_TURN | UUID (relatedUserId; ignored) | "Accept" in the server's rollback request dialog | `MageFrame.java:1860-1863`; `GameSessionPlayer:156-162` |
| DENY_PERMISSION_TO_ROLLBACK_TURN | UUID (ignored) | "Deny" in the same dialog | same |
| REQUEST_PERMISSION_TO_SEE_HAND_CARDS | **UUID** = target player's id | Player popup on another player's battlefield "Cards on hand (name) > Request permission to see the hand cards"; watcher popup "Request permission to see hand cards (name)" | `PlayAreaPanel.java:406-414, 479-481` |
| ADD_PERMISSION_TO_SEE_HAND_CARDS | **UUID** = requesting user's id (`UserRequestMessage.relatedUserId`) | "Accept" in the server's hand-request dialog. "Reject" sends nothing (null action) | `MageFrame.java:1860-1863`; `GameSessionPlayer:166-182` |
| REVOKE_PERMISSIONS_TO_SEE_HAND_CARDS | null | Own popup "Cards on hand (me) > Revoke all permission(s) to see your hand cards" | `PlayAreaPanel.java:427-433` |
| PERMISSION_REQUESTS_ALLOWED_ON / \_OFF | null | Own popup checkbox "Allow hand requests from other users" (also saves pref `KEY_GAME_ALLOW_REQUEST_SHOW_HAND_CARDS`). Initial state = own `PlayerView.userData.allowRequestHandToAll` | `PlayAreaPanel.java:415-425` |
| VIEW_LIMITED_DECK | **UUID** = panel player's id | popup "View deck (me or name)"; enabled only for yourself or a non-human player, else "..., restricted". Server answers with a VIEW_LIMITED_DECK callback | `PlayAreaPanel.java:438-448` |
| VIEW_SIDEBOARD | **UUID** = panel player's id | popup "View sideboard (...)", same restriction | `PlayAreaPanel.java:451-460` |
| MANA_AUTO_PAYMENT_ON / \_OFF | null | popup "Mana payment > Automatically" (default checked); saves pref `KEY_GAME_MANA_AUTOPAYMENT` | `PlayAreaPanel.java:231-244` |
| MANA_AUTO_PAYMENT_RESTRICTED_ON / _OFF | null | popup "Mana payment > No automatic usage for mana already in the pool" (default checked); pref `KEY_GAME_MANA_AUTOPAYMENT_ONLY_ONE` | `PlayAreaPanel.java:246-259` |
| USE_FIRST_MANA_ABILITY_ON / _OFF | null | popup "Use first mana ability when tapping lands" (default unchecked; pref `KEY_USE_FIRST_MANA_ABILITY`). **Also Alt+1 press → ON, Alt+1 release → OFF** (pref not saved; held key auto-repeat re-sends ON) | `PlayAreaPanel.java:261-274`; `GamePanel.java:2642-2684` |
| RESET_AUTO_SELECT_REPLACEMENT_EFFECTS | null | popup "Auto-answers > Replacement effects - reset all auto-answers" | `PlayAreaPanel.java:280-285` |
| TRIGGER_AUTO_ORDER_RESET_ALL | null | popup "Auto-answers > Triggered abilities - reset all auto-answers for stack order"; also the trigger-order popup "Reset all order settings..." | `PlayAreaPanel.java:287-292`; `GamePanel.java:3099-3101` |
| REQUEST_AUTO_ANSWER_RESET_ALL | null | popup "Auto-answers > Yes/no requests - reset all auto-answers"; also the yes/no popup "Reset all..." | `PlayAreaPanel.java:294-299`; `HelperPanel.java:515-517` |
| REQUEST_AUTO_ANSWER_ID_YES / _ID_NO | **String** `originalId + "#" + autoAnswerMessage` | Right-click Yes or No (QUESTION mode) → "...same text and ability" item (5.3) | `client/game/HelperPanel.java:495-504` |
| REQUEST_AUTO_ANSWER_TEXT_YES / _TEXT_NO | **String** `autoAnswerMessage` | Right-click Yes or No → "...same text" item | `HelperPanel.java:505-514` |
| TRIGGER_AUTO_ORDER_ABILITY_FIRST / _LAST | **UUID** ability id | trigger-order popup (4.4) | `GamePanel.java:3078-3085` |
| TRIGGER_AUTO_ORDER_NAME_FIRST / _LAST | **String** rule text with `{this}` replaced by the card name | trigger-order popup (4.4) | `GamePanel.java:3086-3097` |
| HOLD_PRIORITY | null | Ctrl+mouse-press (Cmd on macOS) anywhere in the game, or Ctrl+Enter/Space; also the popup checkbox "Ctrl+click - Hold Priority". Sent only on a state change | `GamePanel.java:3160-3204`; `PlayAreaPanel.java:167-175` |
| UNHOLD_PRIORITY | null | unchecking the popup "Hold Priority" checkbox while holding. The client resets its local flag on every GAME_SELECT without sending | `GamePanel.java:3194-3204` |

Client-only actions, never sent as such:

- `CLIENT_CONCEDE_GAME` → CONCEDE
- `CLIENT_CONCEDE_MATCH` → `quitMatch`
- `CLIENT_STOP_WATCHING` → `stopWatching(gameId)` and close the pane
- `CLIENT_REPLAY_ACTION` → `stopReplay(gameId)`

Not used in-game by the old client: `REQUEST_PERMISSION_TO_ROLLBACK_TURN` (server-internal).

Server effect of the pass actions (`PlayerImpl.sendPlayerAction:2751-2806`):

- Each one resets other pass modes, sets its flag, and calls `skip()`. `skip()` **immediately answers the pending request with integer 0** (`HumanPlayer:2809-2817`).
- So pressing F4 while a GAME_SELECT is pending passes priority right away. No extra boolean is needed.
- F10 does nothing if the stack is empty.
- CANCEL_ALL_ACTIONS only resets the modes.
- CONCEDE is asynchronous: `game.setConcedingPlayer`.

### 4.2 Hotkeys

Defaults are in `client/dialog/PreferencesDialog.java:3870-3895`. The modifier defaults to none. Keys are configurable as prefs `controlXxx` + `controlXxx_modifier` (`:315-326`).

| Pref key | Default | Action | Bound at |
|---|---|---|---|
| `controlConfirm` | F2 | `feedbackPanel.pressOKYesOrDone()` (5.2) | `GamePanel.java:2592-2602` |
| `controlCancelSkip` | F3 | PASS_PRIORITY_CANCEL_ALL_ACTIONS | `:2448-2456` |
| `controlNextTurn` | F4 | PASS_PRIORITY_UNTIL_NEXT_TURN | `:2475-2484` |
| `controlEndStep` | F5 | PASS_PRIORITY_UNTIL_TURN_END_STEP | `:2492-2500` |
| `controlSkipTurn` | F6 | **nothing** (`btnEndTurnSkipStackActionPerformed` only logs an error, `:2897-2904`) | `:2502-2510` |
| `controlMainStep` | F7 | PASS_PRIORITY_UNTIL_NEXT_MAIN_PHASE | `:2519-2527` |
| `controlToggleMacro` | F8 | TOGGLE_RECORD_MACRO | `:2438-2446` |
| `controlYourTurn` | F9 | PASS_PRIORITY_UNTIL_MY_NEXT_TURN | `:2536-2544` |
| `controlSkipStack` | F10 | PASS_PRIORITY_UNTIL_STACK_RESOLVED | `:2570-2578` |
| `controlPriorEnd` | F11 | PASS_PRIORITY_UNTIL_END_STEP_BEFORE_MY_NEXT_TURN | `:2553-2561` |
| `controlSwitchChat` | F12 | focus the chat input, or leave it | `:2604-2616` |
| – | Alt+E / Alt+S | enlarge the card under the mouse (local) | `:2620-2640` |
| – | Alt+1 press / release | USE_FIRST_MANA_ABILITY_ON / _OFF | `:2642-2684` |
| – | 1..9, Space/Enter, Backspace | ability picker (2.7) | `AbilityPicker.java:435-480` |
| – | Ctrl (Cmd) + click / Enter / Space | HOLD_PRIORITY | `GamePanel.java:3160-3192` |

- All hotkeys except F12 do nothing while `isUserImputActive()` (`:2884-2887`): any visible **modal** MageDialog is open (`client/dialog/MageDialog.java:81-91`), or a chat input has focus.
- Modal dialogs are: PickChoice, PickNumber, PickMultiNumber, PickPile, a ShowCardsDialog for a required target, and the user request dialog.
- Bindings are WHEN_IN_FOCUSED_WINDOW, so they also fire when the game tab is not in front (known TODO).
- Skip buttons fire on left-button release inside the button (`client/game/FirstButtonMousePressedAction.java`). Every skip action also gives local feedback right away (`activateSkipButton`, 5.4) and plays a sound.

The chat "start message" lists the hotkeys (`CallbackClientImpl.java:567-623`).

### 4.3 USER_REQUEST_DIALOG responses

`client/dialog/UserRequestDialog.java:160-190`: up to three buttons, each with `(text, PlayerAction)`.

- Clicking → `MageFrame.sendUserReplay(action, msg)` (`MageFrame.java:1808-1866`).
- A null action sends nothing.
- For any non-client action: `sendPlayerAction(action, msg.gameId, msg.relatedUserId)`.

Server-originated in-game requests:

- **Rollback**: title "Request by `<user>`"; message "Allow rollback to the start of the current turn?" / "...previous turn?" / "Allow to rollback N turns?". Buttons Accept → ADD_PERMISSION_TO_ROLLBACK_TURN, Deny → DENY_PERMISSION_TO_ROLLBACK_TURN.
- **Hand request**: "User request" / "Allow user `<b>name</b>` for this match to see your hand cards?...". Accept → ADD_PERMISSION_TO_SEE_HAND_CARDS with data = requester user id (UUID). Reject → nothing.

### 4.4 Triggered-ability order popup

`GamePanel.java:3067-3146`. Right-click a card in a `PICK_ABILITY` ShowCardsDialog:

- `abilityId` = that AbilityView's id.
- `ruleText` = `ability.getRules().get(0).replace("{this}", card.getName())`.

| Menu item | Sent (in order) |
|---|---|
| "Put this ability always first on the stack" | `sendPlayerAction(TRIGGER_AUTO_ORDER_ABILITY_FIRST, abilityId)`, then `sendPlayerUUID(abilityId)` |
| "Put this ability always last on the stack" | `sendPlayerAction(TRIGGER_AUTO_ORDER_ABILITY_LAST, abilityId)`, then `sendPlayerUUID(null)` (forces a re-ask) |
| "Put all abilities with that rule text always first on the stack" | (if ruleText) `sendPlayerAction(TRIGGER_AUTO_ORDER_NAME_FIRST, ruleText)`, then `sendPlayerUUID(abilityId)` |
| "Put all abilities with that rule text always last on the stack" | (if ruleText) `sendPlayerAction(TRIGGER_AUTO_ORDER_NAME_LAST, ruleText)`, then `sendPlayerUUID(null)` |
| "Reset all order settings for triggered abilities" | `sendPlayerAction(TRIGGER_AUTO_ORDER_RESET_ALL, null)` |

- Afterwards all pick-target and pick-pile dialogs are removed.
- The server maps the ability id to `originalId` (`HumanPlayer:2924-...`).
- The server **throws** if the String still contains `{this}`, so the replacement is mandatory.
- `sendPlayerUUID(null)` puts a null UUID into the response. The server treats it like a non-match and re-asks.

---

## 5. Feedback panel (prompt + buttons) semantics

`client/game/FeedbackPanel.java` holds the logic; its buttons are hidden. `client/game/HelperPanel.java` holds the visible buttons, which proxy to FeedbackPanel's buttons.

### 5.1 Modes

`prepareFeedback(mode, message, additionalMessage, special, options, needFeedback, phase)` (`FeedbackPanel.java:74-145`):

| Mode | Left button | Right button | Other |
|---|---|---|---|
| INFORM | – | – | |
| QUESTION | "Yes" | "No" | sets originalId and autoAnswerMessage |
| CONFIRM | "OK" | "Cancel" | |
| CANCEL | – | "Cancel" | undo disabled |
| SELECT | – | "Done" | |
| END | – | "Close game" | auto-click after 8 s |

#### Message

- Main text = `message`, HTML with mana symbols.
- Secondary text (smaller) = the client `additionalMessage`, then `options["secondMessage"]`, joined with `<br>`.

#### Special button

- If `options["specialButton"]` is present, the button shows that text (e.g. "All attack").
- Otherwise it is labelled "Special" and is visible iff `special` (= `GameView.special`, true when the controlling priority player has special actions available).

**`updateOptions(options)`** (`:181-200`) runs at the end of `prepareFeedback` **and** after every `updateGame()`:

- `options["UI.left.btn.text"]` → left label, and the button is visible iff the label is non-empty.
- `options["UI.right.btn.text"]` → right label, same rule.
- These can **make a button visible in modes that normally hide it** (e.g. "Done" in INFORM for a required target).
- `options["dialog"]` → the connected modal dialog.
- `options == null` → removes the connected dialog.

**Button actions** (`:263-288`)

| Button | Sends |
|---|---|
| Left | `sendPlayerBoolean(true)` |
| Right, END mode | no network call; `GamePanel.removeGame()` |
| Right, SELECT mode + Ctrl | `sendPlayerInteger(0)` (effectively unreachable, G4) |
| Right, every other mode | `sendPlayerBoolean(false)` |
| Special | `sendPlayerString("special")` |
| Undo | `sendPlayerAction(UNDO, null)` |

The right button also removes the connected dialog first.

Visible HelperPanel buttons call `clickButton` (`HelperPanel.java:240-247`): it hides all buttons immediately (prevents double-sends), then does `doClick` on the linked FeedbackPanel button. Undo is linked directly.

**Panel colour** while `needFeedback` (`HelperPanel.java:316-366`):

- blue in main phases, red in combat, green otherwise
- neutral when no feedback is needed
- a sound after 100 ms if the app window is inactive

### 5.2 F2 / "Confirm current request"

`pressOKYesOrDone()` (`FeedbackPanel.java:303-309`):

- If the left text is "OK" or "Yes" → left.
- Else if the right text is "OK", "Yes" or "Done" → right.
- **Button visibility is not checked**, and custom labels (Mulligan/Keep, "Myr tapping complete", ...) are not matched, so F2 does nothing for them.
- Because a label can be stale from an earlier mode (labels are not cleared when a button hides), F2 may click a hidden button. Example: in SELECT, if the last left label was "Yes", F2 → `sendPlayerBoolean(true)`, which the server treats as pass, same as Done.
- Recommended for the new UI: act on the visible affirmative button. Check whether that changes any server-visible outcome; in practice both booleans pass priority in SELECT.

### 5.3 Yes/No auto-answer popup (QUESTION mode only)

Right-click on Yes or No (`HelperPanel.java:229-238`, `493-559`). Action commands are `"QUESTION" + label`, so custom labels work too. Items:

| Popup item | Sent | Enabled when |
|---|---|---|
| "Auto-answer YES for the same TEXT and ABILITY" | `REQUEST_AUTO_ANSWER_ID_YES` with `originalId + "#" + autoAnswerMessage`, then clicks left (`sendPlayerBoolean(true)`) | `originalId != null` |
| "Auto-answer YES for the same TEXT" | `REQUEST_AUTO_ANSWER_TEXT_YES` with `autoAnswerMessage`, then clicks left | always |
| "Auto-answer NO for the same TEXT and ABILITY" | `REQUEST_AUTO_ANSWER_ID_NO` ..., then clicks right (`sendPlayerBoolean(false)`) | `originalId != null` |
| "Auto-answer NO for the same TEXT" | `REQUEST_AUTO_ANSWER_TEXT_NO` ..., then clicks right | always |
| "Reset all YES/NO auto-answers" (in both menus) | `REQUEST_AUTO_ANSWER_RESET_ALL` (null), no click | always |

Menu items are built at `HelperPanel.java:452-490`.

- The Yes button's menu only holds Yes items; the No button's menu only holds No items.
- The server's `autoAnswerMessage` already has the source name replaced by `{this}` (`HumanPlayer:487-500`). The client sends it unchanged.

### 5.4 Skip buttons

`GamePanel.java:1331-1500`. Six buttons, created at `:2312-2319`:

| Button | Hotkey | Pressed state comes from | Tooltip extra mode from own `userData.userSkipPrioritySteps` |
|---|---|---|---|
| next turn | F4 | `PlayerView.isPassedTurn` | – |
| end step | F5 | `isPassedUntilEndOfTurn` | `stopOnAllEndPhases` → "next" vs "opponent" END OF TURN |
| main | F7 | `isPassedUntilNextMain` | `stopOnAllMainPhases` |
| your turn | F9 | `isPassedAllTurns` | – |
| stack | F10 | `isPassedUntilStackResolved` | `stopOnStackNewObjects` |
| end before your turn | F11 | `isPassedUntilEndStepBeforeMyTurn` | – |

- Pressed state (highlighted border) is refreshed from the **own** PlayerView on every update.
- Clicking or a hotkey sets only that button pressed locally, before the server confirms (`activateSkipButton`, `:1456-1470`). F3 clears all.
- There is also a cancel-skip button (F3) and a macro button (F8). The macro button's border toggles locally.

---

## 6. Highlighting, targets, combat, timers, windows

### 6.1 Choosable, selected and playable marking

`prepareSelectableView` (`GamePanel.java:1786-2046`):

#### Inputs

| Input | Source |
|---|---|
| `needZone` | `options["targetZone"]` (`mage.constants.Zone`), default `ALL` |
| `needChosen` | `options["chosenTargets"]` |
| `needSelectable` | `lastGameData.targets` (GAME_TARGET only) |
| `needPlayable` | `game.canPlayObjects` (a `PlayableObjectsList`), **only when showPlayable** (GAME_UPDATE, GAME_SELECT, GAME_PLAY_MANA, GAME_PLAY_XMANA); else empty |

If all three sets are empty, it does nothing.

**Per zone**, only if `needZone` is that zone or ALL:

- **HAND**: myHand, opponentHands, watchedHands.
- **STACK**: stack objects (stack objects can be playable, e.g. Lightning Storm).
- **BATTLEFIELD**: every player's permanents.
- **GRAVEYARD**: every graveyard, plus open graveyard windows.
- **OUTSIDE**: sideboards and sideboard windows.
- **EXILE**: player exiles and exile windows.
- **COMMAND**: command objects.

For each object:

- `choosable = id ∈ needSelectable`
- `selected = id ∈ needChosen`
- `playableStats = needPlayable.getStats(id)` when it is contained

#### Not zone-filtered

- Companion and revealed windows: all three flags.
- Looked-at windows: **playable only**.
- Old (still open) windows go through `prepareSelectableWindows` (`:2024-2046`).

**Player avatars** (`PlayerPanelExt.update:426-436`):

- yellow border if `playerId ∈ targets`
- green border if in `chosenTargets` (overrides yellow)
- otherwise green if active player, red if left

**Graveyard and exile counter labels** are highlighted if any card in that zone is in `canPlayObjects` (regardless of showPlayable) or in `targets` (`PlayerPanelExt.isCardsPlayable:212-235`). The command-zone count works the same way.

**Card overlay colours** (`arcane/CardPanelRenderModeImage.java:198-216`), by priority:

1. selected = green
2. else choosable = yellow `(250,250,0,230)`
3. else playable = purple `(153,102,204,200)`
4. then `canAttack || canBlock` = red `(255,50,50,230)`, drawn on top

- "Playable" = `PlayableObjectStats.getPlayableAmount() > 0`, counted over all ability kinds.
- A small count icon appears only when `getPlayableImportantAmount() > 0`, i.e. "other" abilities (not basic mana, play land or base cast) (`arcane/MageLayer.java:335-336`).
- **The client never decides playability itself.** It uses only the server's `canPlayObjects`, which the server fills only for the player with priority, or their controller (`GameSessionPlayer.prepareGameView`).

### 6.2 What decides what is choosable in GAME_TARGET

- Battlefield, hands, stack, zones and avatars: the `targets` set in the message (`GameClientMessage.targets`), filtered by `options.targetZone`.
- Cards inside the target dialog: `options["possibleTargets"]` (yellow), `options["chosenTargets"]` (green).
- `required` (`GameClientMessage.flag`):
  - makes the dialog modal
  - feedback mode INFORM (no Cancel)
  - the "Done" right button appears only through `UI.right.btn.text` once the minimum is met
- Not required → CANCEL mode with a "Cancel" button. That button is usually relabelled "Done" immediately, because min = 0 is already satisfied.
- No client-side validation: every click is sent and the server decides.

### 6.3 Auto-selection behavior (client side)

The only client-side auto-choices:

- `PickChoiceDialog`: OK with no selection and exactly one filtered row → picks it.
- Ability picker hotkeys (numbers, Space/Enter = Done, Backspace = Cancel).
- GAME_OVER auto-close after 8 s.

All other auto behavior is server-side and driven by UserData (section 7):

- auto-target, auto-choose a single attacker to block
- auto-answers, trigger auto-order, replacement-effect memory
- mana auto-payment, pass after cast or activate

### 6.4 Combat display

`client/combat/CombatManager.java`, called with `GameView.combat` (`List<CombatGroupView>`):

- For each group, for each attacker: an arrow from the attacker to the defender.
  - The target is the player panel if `defenderId` is a player, otherwise the permanent (planeswalker or battle).
  - Red; **gray if `CombatGroupView.isBlocked()`** (`client/combat/CombatManager.java:30-31, 86`). This is the server's blocked flag, not "blockers non-empty"; a creature stays blocked even after its blocker leaves.
- For each blocker: a blue arrow from the blocker to each attacker of its group.
- Attack and block sounds play when the number of attackers or blockers grows.
- `combat` empty → arrows removed (`hideCombat`).
- During declare attackers and blockers, `possibleAttackers` / `possibleBlockers` give the red overlay (2.2 step 3).

### 6.5 Mana pool

- The panel shows the counts from `PlayerView.manaPool` (W/U/B/R/G/C).
- Clicking a symbol → `sendPlayerManaType(gameId, player.getPlayerId(), ManaType)` with WHITE/BLUE/BLACK/RED/GREEN/COLORLESS (`PlayerPanelExt.java:772-833, 1037-1039`).
- It is meaningful only during GAME_PLAY_MANA, where it unlocks that mana type in **your own** pool. It is sent from any panel and at any time; the server ignores it otherwise.

### 6.6 Priority timers

`PlayerPanelExt.java:131-176` (init) and `:379-407` (update):

- The timer exists only if `GameView.priorityTime > 0` and `!= Integer.MAX_VALUE`.
- Local countdown every 1 s: the buffer (`bufferTimeLeft`) counts down first, then the main count.
- Display: `HH:MM:SS` of `count + buffer`. Green while buffer > 0, red when count < 300 s.
- On every update:
  - `count = PlayerView.priorityTimeLeftSecs` (ignored if it equals MAX_VALUE), `buffer = bufferTimeLeft`.
  - Resume if `PlayerView.timerActive`, otherwise pause.
- The server getter `getPriorityTimeLeftSecs` already subtracts the time since the server snapshot (`currentTimeMillis - priorityTimeSavedTimeMs`). The JSON value is a point-in-time number, so count down locally from the moment of receipt.

### 6.7 Windows (local behavior)

`client/dialog/CardInfoWindowDialog.java`:

| Window | Behavior |
|---|---|
| Graveyard / sideboard / top library | user-opened (counter click); hidden on close; refreshed on updates |
| Top library | also auto-opens whenever `topCard` is non-null |
| Exile windows (named `ExileView`s) | auto-open, **not closable** |
| Companion | not closable; closes itself when gone |
| Revealed / looked-at | auto-open; closable; keep their stale content |
| Card hints | user-opened (own panel "hints" button); refreshed from the GameView |

---

## 7. UserData and UserSkipPrioritySteps

### 7.1 When it is sent

- At connect: `connection.setUserData(PreferencesDialog.getUserData())` (`client/MageFrame.java:985`).
- `SessionImpl.updatePreferencesForServer(getUserData())` is sent when:
  - preferences are saved (`PreferencesDialog.java:3129`)
  - the avatar is changed (`:4011`)
- The server copies it into every PlayerView (`PlayerView.userData`). The client reads it back for skip-button tooltips and the "allow hand requests" checkbox.
- Some popup toggles change server state **without** updating UserData:
  - mana auto-payment, restricted, use-first → separate PlayerActions
  - allow hand requests → PlayerAction + pref

### 7.2 Fields and defaults

`PreferencesDialog.getUserData()` (`:4018-4040`):

| UserData field | Source pref | Default (old client) |
|---|---|---|
| userGroup | constant | `UserGroup.PLAYER` |
| avatarId | selected avatar | (server picks if 0) |
| allowRequestShowHandCards | `gameAllowRequestShowHandCards` | true |
| confirmEmptyManaPool | `gameConfirmEmptyManaPool` | true |
| userSkipPrioritySteps | see 7.3 | |
| flagName | `KEY_CONNECT_FLAG` | `"world"` |
| askMoveToGraveOrder | `gameAskMoveToGraveOrder` | false (G9) |
| manaPoolAutomatic | `gameManaAutopayment` | true |
| manaPoolAutomaticRestricted | `gameManaAutopaymentOnlyOne` | true |
| passPriorityCast | `passPriorityCast` | **false** (G9) |
| passPriorityActivation | `passPriorityActivation` | **false** (G9) |
| autoOrderTrigger | `autoOrderTrigger` | true |
| autoTargetLevel | `autoTargetLevel` | 1 (0 = off, 1 = "non feel bad", 2 = all) |
| useSameSettingsForReplacementEffects | `useSameSettingsForSameReplacementEffects` | true |
| useFirstManaAbility | `useFirstManaAbility` | false |
| userIdStr | `System.getProperty("user.name")` | OS user name |

### 7.3 UserSkipPrioritySteps

Built by `PreferencesDialog.getUserSkipPrioritySteps()` (`:3644-3676`). Defaults come from `loadPhases` (`:3444-3498`).

Per-step "stop" checkboxes. **Checked = stop (do not auto-pass)**: `HumanPlayer.checkPassStep:1529-1536` passes when `!isPhaseStepSet(step)`.

| SkipPrioritySteps field | Your turn (pref key) | Opponent turn (pref key) | Old-client default |
|---|---|---|---|
| upkeep | `upkeepYou` | `upkeepOthers` | checked |
| draw | `drawYou` | `drawOthers` | checked |
| main1 | `mainYou` | `mainOthers` | checked |
| beforeCombat | `beforeCombatYou` | `beforeCombatOthers` | checked |
| endOfCombat | `endOfCombatYou` | `endOfCombatOthers` | checked |
| main2 | `mainTwoYou` | `mainTwoOthers` | checked |
| endOfTurn | `endOfTurnYou` | `endOfTurnOthers` | checked |

All 14 default to "on". (The engine's own `SkipPrioritySteps` defaults differ: only main1 and main2 are true. The client always sends explicit values.) Steps not in the list (untap, declare attackers/blockers, combat damage, cleanup) count as always "set" (`isPhaseStepSet` default branch → true).

| Global flag | Pref key | Old-client default | Engine class default |
|---|---|---|---|
| stopOnDeclareAttackers (setter `setStopOnDeclareAttackersDuringSkipActions`) | `stopAttack` | true | true |
| stopOnDeclareBlockersWithAnyPermanents | `stopBlockWithAny` | true | true |
| stopOnDeclareBlockersWithZeroPermanents | `stopBlockWithZero` | false | false |
| stopOnAllMainPhases | `stopOnAllMainPhases` | false | true |
| stopOnAllEndPhases | `stopOnAllEndPhases` | false | true |
| stopOnStackNewObjects | `stopOnNewStackObjects` | false | true |

The new UI must send a full `UserData` with these defaults at connect, unless the user changes them.

---

## 8. Session start, watching and replay

### 8.1 Playing (`showGame`, `GamePanel.java:829-871`)

- **Buttons**: concede, all skip buttons, cancel-skip and macro are shown. Stop-watching and switch-hands are hidden.
- **Connect**: chat connects via `getGameChatId(gameId)`, then `joinGame(gameId)`. On failure, the pane is removed.
- **Seats** (`addPlayers`, `:960-1067`): own player at the bottom left, the others clockwise.
- **Panel options**: `PlayAreaPanelOptions(isPlayer = gv.isPlayer, isHuman, playerItself, rollbackTurnsAllowed = gv.rollbackTurnsAllowed, topRow)`.
- **Popup menu**: the player version (4.1) when `gv.isPlayer`, otherwise the watcher version.
- **After `init`**: `setMenuStates` from prefs (autopay true, restricted true, first-ability false, holding false). These are local checkbox states only; nothing is sent to the server at init.

### 8.2 Watching (WATCHGAME → `watchGame`, `GamePanel.java:873-907`)

- `playerId = null`.
- **Hidden**: concede, cancel-skip, macro, all six skip buttons. **Shown**: Stop watching.
- `getGameChatId` → chat, then `watchGame(gameId)`.
- `PlayAreaPanel.setPlayingMode(false)` runs before any player exists, so it has **no effect**. Watchers still get the right-click watcher popup:
  - Stop watching → confirm → `stopWatching(gameId)`, pane closed
  - Request permission to see hand cards (name) → REQUEST_PERMISSION_TO_SEE_HAND_CARDS(playerId)
- The server sends watchers only GAME_INIT, GAME_UPDATE, GAME_UPDATE_AND_INFORM, GAME_INFORM_PERSONAL, GAME_OVER and GAME_ERROR (`Mage.Server/.../GameSessionWatcher.java`). No dialogs.
- **Hand area**: shows `watchedHands` (granted via hand requests) and is hidden when there are none. The switch-hands button appears when any watched hand exists.
- Seats: the first player is at the bottom.
- The Stop-watching button → confirm → `stopWatching(gameId)` (`GamePanel.java:2971-2977`).

### 8.3 Replay (REPLAY_GAME → `replayGame`, `GamePanel.java:909-929`)

- Started from the lobby with `replayGame(gameId)`. The server answers REPLAY_GAME; the client creates a pane and calls `startReplay(gameId)`.
- **Hidden**: concede, F4 button, switch hands, stop watching. **Still visible** (but meaningless): the other skip buttons.
- **No chat** connection.
- `pnlReplay.setVisible(true)`, but `pnlReplay` is never added to the layout, so **replay controls are not reachable** in the old client (G2).
- The intended controls (handlers at `:2979-3010`):

  | Control | Sent |
  |---|---|
  | Stop | if autoplay is running, stop it; else confirm "stop replay" → `stopReplay(gameId)` (via CLIENT_REPLAY_ACTION) |
  | Next | `nextPlay(gameId)` |
  | Previous | `previousPlay(gameId)` |
  | Play | timer calling `nextPlay` every 1 s |
  | Skip forward | `skipForward(gameId, 10)` |

- Server callbacks:
  - REPLAY_INIT (GameView) → `init`
  - REPLAY_UPDATE (GameView) → `updateGame` (no playable, no options)
  - REPLAY_DONE (String) → `endMessage(null gv)`, which NPEs (G1). Intended: show the message with a "Close" button.
- Replay GameViews have `isPlayer = false`, so the watcher popup is used. Its "Stop watching" would call `stopWatching` for a replay; this was never intended.

---

## 9. All option keys (`GameClientMessage.options` / `Map<String, Serializable>`)

| Key | Type | Set by (server) | Read by (client) | Effect |
|---|---|---|---|---|
| `UI.left.btn.text` | String | `chooseUse` trueText, mulligan "Mulligan" | `FeedbackPanel.updateOptions` | relabel and show the left button (still sends `true`) |
| `UI.right.btn.text` | String | `chooseUse` falseText, mulligan "Keep", `HumanPlayer.getOptions` "Done" when min targets met; card-specific ("Myr tapping complete", Proliferate and TimeTravel "Done") | same | relabel and show the right button (still sends `false`) |
| `secondMessage` | String | `GameImpl.addMessageToOptions` (MessageToClient second message, usually the source object name) | `FeedbackPanel.prepareFeedback` | secondary text line |
| `hintText` | String | `GameImpl.addMessageToOptions` | **not read** by the old client | – |
| `queryType` | `PlayerQueryEvent.QueryType` | `PlayerQueryEvent:88` (always) | `pickTarget`, `ShowCardsDialog` | PICK_ABILITY → trigger-order popup |
| `originalId` | UUID | `PlayerQueryEvent.askEvent` (ask with a source) | `FeedbackPanel` QUESTION | enables "...this ability" auto-answers |
| `autoAnswerMessage` | String | `HumanPlayer.chooseUse` | `FeedbackPanel` QUESTION | key text for auto-answers (default = the message) |
| `chosenTargets` | `Set<UUID>` | target choose loops | `LastGameData.getChosenTargets`, `ShowCardsDialog` | green "selected" marks |
| `possibleTargets` | `Set<UUID>` | `HumanPlayer.choose/chooseTarget(cards)` | `ShowCardsDialog` | yellow marks inside the target dialog |
| `targetZone` | `Zone` | `HumanPlayer.getOptions` | `prepareSelectableView` | restricts which zones get marked |
| `possibleAttackers` | `List<UUID>` | `selectAttackers` | `updateGame()` | red can-attack overlay |
| `possibleBlockers` | `List<UUID>` | `selectBlockers` | `updateGame()` | red can-block overlay |
| `specialButton` | String | `selectAttackers` ("All attack") | `FeedbackPanel` | Special button text and visibility (sends `"special"`) |
| `title` | String | multi-amount | `PickMultiNumberDialog` | dialog title |
| `header` | String | multi-amount | `PickMultiNumberDialog` | dialog header |
| `canCancel` | Boolean | multi-amount | `PickMultiNumberDialog` | Cancel button visible |
| `dialog` | MageDialog | **client-side only** (`pickTarget`) | `FeedbackPanel.updateOptions` | connected dialog lifecycle |
| `your_turn` | Boolean | **client-side only** (`select`) | nothing | – |

`Constants.Option` names: `POSSIBLE_ATTACKERS = "possibleAttackers"`, `POSSIBLE_BLOCKERS = "possibleBlockers"`, `SPECIAL_BUTTON = "specialButton"`, `ORIGINAL_ID = "originalId"`, `SECOND_MESSAGE = "secondMessage"`, `HINT_TEXT = "hintText"`, `AUTO_ANSWER_MESSAGE = "autoAnswerMessage"` (`Mage.Common/src/main/java/mage/constants/Constants.java:55-62`).

---

## 10. Gotchas and known defects in the old client

Decide for each one whether the new UI keeps the behavior or fixes it. Fixing changes nothing server-side unless noted.

- **G1. REPLAY_DONE crashes.** `endMessage(msgId, null, ...)` → `updateGame` → NPE on the null GameView, shown as a general error. The replay end message never appears.
- **G2. Replay controls are invisible.** `pnlReplay` is never added to the layout. The session API for replay works.
- **G3. The F6 hotkey sends nothing.** Only the battlefield popup item "F6 - Everything until the next turn" sends `PASS_PRIORITY_UNTIL_NEXT_TURN_SKIP_STACK`.
- **G4. Ctrl+Done → `sendPlayerInteger(0)` is unreachable.** The visible button calls `doClick()` from `invokeLater`, so the modifiers are 0. Done always sends `sendPlayerBoolean(false)`. The server treats both the same.
- **G5. GAME_UPDATE wipes dialog state.**
  - Each GameView message replaces `options` and `targets` entirely.
  - A plain GAME_UPDATE (options null) arriving during a GAME_TARGET removes the choosable highlights and closes the connected ShowCardsDialog (`updateOptions(null)`). `updateGame()` → `hideAll()` also hides pick-pile dialogs and the ability picker.
  - The client relies on the server not sending updates while it waits, plus the outdated rule (1.1).
  - Labels set via `UI.*.btn.text` are **not** reset by later updates.
- **G6. F2 checks label text, not visibility** (5.2). It does nothing for custom labels such as Mulligan/Keep.
- **G7. The card-click UUID is sent on mouse release.** Hold priority is detected on mouse *press*, so HOLD_PRIORITY precedes the click UUID. On Linux and macOS, right-click also sends the UUID (popup trigger on press), so right-clicking a trigger in the order dialog **also picks it**.
- **G8. Mana-pool clicks carry the panel owner's playerId.** Clicking an opponent's pool sends their id, which the server ignores.
- **G9. Effective defaults differ from what the code suggests.**
  - `getUserData` reads `passPriorityCast` and `passPriorityActivation` with default "true". But `loadPhases` runs first (from `getUserSkipPrioritySteps`) and caches "false" when the pref is unset. Effective default: **false**.
  - `askMoveToGraveOrder`: the checkbox defaults to checked, but the value sent defaults to false.
  - `stopOnAllMainPhases`, `stopOnAllEndPhases` and `stopOnStackNewObjects` are false in the client but true in the engine class defaults. Always send explicit values.
- **G10. Java types matter** for `sendPlayerAction` data and the response slots (section 0). In particular:
  - Rollback needs `Integer`.
  - The VIEW_* actions and hand requests need `UUID`.
  - Auto-answer and trigger-name actions need `String`.
  - The trigger-ability actions need `UUID`.
- **G11. "Hand" cards of other players are `SimpleCardView`** (id, setCode, cardNumber, ...). The old client builds the full card from its local card DB. The web UI needs an equivalent lookup.
  - Looked-at views may also contain SimpleCardViews.
  - `GameView.lookedAt` / `revealed` are cleared server-side after each priority. The client windows keep their last content.
- **G12. `priorityTimeLeftSecs` is computed at serialization time** from the server clock. Count down locally from receipt; do not re-derive.
- **G13. The reconnect hack** sends a random UUID to force a re-prompt (1.2). The new UI needs it, or an equivalent, when it joins mid-request.
- **G14. TOGGLE_RECORD_MACRO is a server no-op.**
- **G15. GAME_PLAY_XMANA is never sent** by the current engine. X is announced through GAME_GET_AMOUNT.
- **G16. Alt+1 sends USE_FIRST_MANA_ABILITY_ON on press and _OFF on release**, without saving the pref, and key auto-repeat re-sends ON. Holding Alt+1 while clicking a land = "use first mana ability".
- **G17. The pass PlayerActions (F4-F11) answer the pending request immediately** with integer 0 (`HumanPlayer.skip`), whatever the request is. During a target or choice prompt, an integer reaches the response loop:
  - target loops treat a non-UUID as done/cancel
  - choose-choice loops re-ask because the string is null
  - The old client blocks the hotkeys while a *modal* dialog is open, but not during non-modal prompts such as non-required targets.
- **G18. `select()` resets the hold-priority flag locally without sending UNHOLD.** The server clears its own flag after use.
- **G19. Card clicks are sent even from watchers and inside pile dialogs.** The server ignores them, so the new UI may suppress them for watchers.
- **G20. Choice cancel sends `sendPlayerString(null)`.** A special-empty choice sends `null` **without** the `#` prefix, because the null check comes first.
- **G21. The ability picker's client "Cancel" sends `sendPlayerBoolean(false)`.** Backspace on that client Cancel sends the boolean but leaves the picker visible until the next server message.
- **G22. Ordered maps must keep their order in JSON**: `AbilityPickerView.choices`, `Choice.keyChoices` / `choices`, and the `CardsView` dialog contents.
- **G23. GAME_INFORM_PERSONAL and the opponent-hand-control notices are modal message boxes.** They block other UI input until dismissed, but the callback queue keeps running (Swing nested loop).
