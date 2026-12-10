/**
 * The game table (design brief §5): opponents on top, you at the bottom (your player card a banner under your
 * board), the combat line between; the stack, log and chat on the right; the prompt as a banner just above your hand, which runs
 * along the bottom edge. Rendering only; all game decisions come from the server.
 */
import clsx from 'clsx';
import { ChevronsDown, ChevronsUp, Focus, LayoutGrid, ZoomIn } from 'lucide-react';
import { ContextItem, ContextMenu } from '@/components/ui/menu';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CardView, PlayerView } from '@/bridge/types';
import { CardLinkContext, type CardLinkHost } from '@/components/mtg/cardLinks';
import { useApp } from '@/state/app';
import { useGames, type GameSession } from '@/state/games';
import { Button, Tooltip } from '@/components/ui/primitives';
import { usePrefs } from '@/state/prefs';
import { shortcutOf, useHotkeysShown, type HotkeyId } from '@/state/hotkeys';
import { playerAction } from './actions';
import { Battlefield } from './Battlefield';
import type { TileContext } from './cards';
import { CombatArrows } from './CombatArrows';
import { showDefeat } from './earlyEnd';
import { GameTopBar } from './GameTopBar';
import { COLLAPSED_HEIGHT, Hand, HAND_HEIGHT_CSS } from './Hand';
import { useGameHotkeys } from './hotkeys';
import { Inspector } from './Inspector';
import {
  FOLDED_BOARD_HEIGHT,
  MIN_BOARD_HEIGHT,
  MIN_CARD_LINE_HEIGHT,
  MIN_MY_BOARD_HEIGHT,
  MIN_PLATE_HEIGHT,
} from './layout';
import { combatIdsOf, findCard, highlighting, seating } from './model';
import { PlayerMenu } from './PlayerMenu';
import { PlayerPlate } from './PlayerPlate';
import { KeyHint } from '@/components/ui/KeyHint';
import { PromptBar } from './PromptBar';
import { ChoiceBanner } from './ChoiceBanner';
import { SidePanel } from './SidePanel';
import { tableSurface } from './table-backgrounds';
import { useTable } from './table-store';
import { observeSize } from './resize';
import { ZoneWindows } from './ZoneWindows';

/** the opponents' area: its padding above the panes, and the gap between them */
const OPPONENTS_PAD_TOP = 12;
const PANE_GAP = 8;
/** the padding above and below your board */
const MY_BOARD_PAD_Y = 8;

/** the game the table's view state (useTable) belongs to: it starts afresh only for another game */
let tableGame: string | null = null;

export function GameScreen({ gameId, onClose }: { gameId: string; onClose: () => void }) {
  const session = useGames((s) => s.games[gameId]);
  // back from the deck editor or the lobby, the table is as you left it (side panel tab, hidden cards, focus)
  useEffect(() => {
    if (tableGame === gameId) return;
    tableGame = gameId;
    useTable.getState().reset();
  }, [gameId]);
  if (!session) return null;
  if (!session.game) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-fg-muted">
        <span className="animate-pulse">Shuffling up…</span>
      </div>
    );
  }
  return <GameTable session={session} onClose={onClose} />;
}

export function GameTable({ session, onClose }: { session: GameSession; onClose: () => void }) {
  const game = session.game!;
  const tableBackground = usePrefs((st) => st.tableBackground);
  const handCollapsed = usePrefs((st) => st.handCollapsed);
  const boardCollapsed = usePrefs((st) => st.boardCollapsed);
  // only what highlighting reads: a new chat line or prompt alone redraws no card
  const { options, targets, showPlayable } = session;
  const hl = useMemo(
    () => highlighting({ game, options, targets, showPlayable }),
    [game, options, targets, showPlayable],
  );
  const { me, others } = useMemo(() => seating(game, session.playerId), [game, session.playerId]);
  const combatIds = useMemo(() => combatIdsOf(game), [game]);
  const attackedIds = useMemo(() => new Set((game.combat ?? []).map((g) => g.defenderId)), [game.combat]);
  const chatInput = useRef<HTMLInputElement>(null);
  const isPlayer = session.mode === 'play';
  // card links in the log, chat, prompts and dialogs show their card in the inspector
  const latest = useRef(game);
  useLayoutEffect(() => {
    latest.current = game;
  }, [game]);
  const cardLinks = useMemo<CardLinkHost>(() => {
    let shown: CardView | null = null;
    return {
      find: (id) => findCard(latest.current, id),
      show: (card, anchor) => {
        if (card) useTable.getState().inspect(card, { anchor });
        else if (shown) useTable.getState().release(shown);
        shown = card;
      },
      pin: (card, anchor) => useTable.getState().togglePin(card, { anchor }),
    };
  }, []);

  // optimistic skip state ends when the server's next PlayerView arrives (§5.4)
  useEffect(() => useTable.getState().setPendingSkip(null), [game]);
  // GAME_SELECT resets the local hold-priority flag without telling the server (§2.5 step 3)
  useEffect(() => {
    if (session.feedback?.mode === 'SELECT') useTable.getState().setHolding(false);
  }, [session.feedback?.messageId, session.feedback?.mode]);

  /**
   * Every board gets at least the height that shows all its cards at a readable size (Battlefield reports it), and
   * every opponent their plate too; spare room is shared out, and when it doesn't all fit the table scrolls as
   * one page (no board ever scrolls on its own).
   */
  const [needs, setNeeds] = useState<Record<string, number>>({});
  // one stable reporter per key, so boards and plates don't re-subscribe on every render
  const [reporters] = useState(() => new Map<string, (px: number) => void>());
  const reportNeed = (key: string) => {
    let report = reporters.get(key);
    if (!report) {
      report = (px: number) => setNeeds((n) => (n[key] === px ? n : { ...n, [key]: px }));
      reporters.set(key, report);
    }
    return report;
  };
  // a pane is its banner over its board
  const paneNeed = (playerId: string) =>
    (needs[`plate:${playerId}`] ?? 0) + Math.max(MIN_BOARD_HEIGHT, needs[`board:${playerId}`] ?? 0);
  /**
   * multiplayer: whose board fills the opponents' area — everyone, or one opponent alone (a view choice only, from the
   * right-click menu on their banner; Esc goes back to everyone)
   */
  const focus = useTable((s) => s.opponentFocus);
  const setFocus = useTable((s) => s.setOpponentFocus);
  const focused = focus ? others.find((p) => p.playerId === focus) : undefined;
  const shown = focused ? [focused] : others;
  const columns = shown.length <= 3 ? shown.length : Math.ceil(shown.length / 2);
  const paneRows = Array.from({ length: Math.ceil(shown.length / Math.max(columns, 1)) }, (_, r) =>
    Math.max(...shown.slice(r * columns, (r + 1) * columns).map((p) => paneNeed(p.playerId))),
  );
  const opponentsMin =
    OPPONENTS_PAD_TOP + paneRows.reduce((a, b) => a + b, 0) + Math.max(paneRows.length - 1, 0) * PANE_GAP;
  const myNeed = me ? (needs[`board:${me.playerId}`] ?? 0) : 0;
  /** the least the opponents' area keeps beside your board: the top banner and a line of readable cards */
  const opponentsFloor =
    OPPONENTS_PAD_TOP +
    Math.max(MIN_PLATE_HEIGHT, ...others.map((p) => needs[`plate:${p.playerId}`] ?? 0)) +
    MIN_CARD_LINE_HEIGHT;
  // before the panes that read it (opponentPane)
  const sides = useMemo(() => {
    const attacking = new Set<string>();
    const blocking = new Set<string>();
    for (const group of game.combat ?? []) {
      Object.keys(group.attackers ?? {}).forEach((id) => attacking.add(id));
      Object.keys(group.blockers ?? {}).forEach((id) => blocking.add(id));
    }
    const marks = (id: string) => hl.marks(id, 'BATTLEFIELD');
    const mine: TileContext = { gameId: session.gameId, marks, attacking, blocking, forward: 1 };
    const theirs: TileContext = { ...mine, forward: -1 };
    return { mine, theirs };
  }, [game.combat, hl, session.gameId]);

  const opponentPane = (player: PlayerView) => (
    <OpponentPane
      key={player.playerId}
      active={player.isActive}
      priority={player.hasPriority}
      attacked={attackedIds.has(player.playerId)}
      left={player.hasLeft}
      menu={
        <PlayerMenu playerId={player.playerId} whose={`${player.name}'s`}>
          {/* right-click a player's banner: show them alone (Esc: everyone again) */}
          {others.length > 1 ? (
            focused?.playerId === player.playerId ? (
              <ContextItem icon={<LayoutGrid />} shortcut="Esc" onSelect={() => setFocus(null)}>
                Show every opponent
              </ContextItem>
            ) : (
              <ContextItem icon={<Focus />} onSelect={() => setFocus(player.playerId)}>
                Show only {player.name}
              </ContextItem>
            )
          ) : null}
        </PlayerMenu>
      }
      header={
        <PlayerPlate gameId={session.gameId} game={game} player={player} isMe={false} hl={hl} compact />
      }
      onPlateHeight={reportNeed(`plate:${player.playerId}`)}
    >
      <Battlefield
        player={player}
        hl={hl}
        ctx={sides.theirs}
        combatIds={combatIds}
        side="theirs"
        onNeedHeight={reportNeed(`board:${player.playerId}`)}
      />
    </OpponentPane>
  );

  // leave first, then forget the game: where to go (a tournament's game back to its panel) is read from the game
  const close = useCallback(() => {
    onClose();
    useGames.getState().close(session.gameId);
  }, [session.gameId, onClose]);

  // a game you played ends in the Victory / Defeat window (END_GAME_INFO, GameEndDialog); out of a game that goes on
  // (a free-for-all you conceded or lost), Defeat shows at once (showDefeat). Closing it keeps the table: the
  // prompt then says how it ended, with Leave table. Watching or a replay keeps the prompt's Close and its 8 s timer.
  const lost = isPlayer && !!me?.hasLeft && session.feedback?.mode !== 'END';
  useEffect(() => {
    if (lost) showDefeat(session.gameId, 'lost'); // nothing if Defeat showed already (Concede)
  }, [lost, session.gameId]);
  // out of the game (or conceding): a choice left open is stale, the prompt bar takes its place
  const out = useApp((s) => isPlayer && (!!me?.hasLeft || !!s.endedEarly[session.gameId]));

  useGameHotkeys(session, me, chatInput);
  /** the arrows' reach: the table below the top bar, side panel included (stack items) */
  const [arrowsRoot, setArrowsRoot] = useState<HTMLDivElement | null>(null);
  const boardZoom = usePrefs((st) => st.boardZoom);
  const table = useRef<HTMLDivElement>(null);
  useTableZoom(table, boardZoom);

  const myBoard = me ? (
    <Battlefield
      player={me}
      hl={hl}
      ctx={sides.mine}
      combatIds={combatIds}
      side="mine"
      onNeedHeight={reportNeed(`board:${me.playerId}`)}
    />
  ) : null;

  // your board's fold button, beside the hand's in the top bar
  const boardFold = (
    <FoldButton
      folded={boardCollapsed}
      label={boardCollapsed ? 'Show your board' : 'Collapse your board'}
      hint="Your board shrinks to one short row (scroll it to see the rest), giving the opponents more room."
      text="Board"
      hotkey="foldBoard"
      onToggle={() => usePrefs.getState().set('boardCollapsed', !boardCollapsed)}
    />
  );

  // the view controls, in the top bar beside the game menu: fold your hand, fold your board, and the
  // battlefield zoom while it isn't 100% (click to reset)
  const viewControls = (
    <>
      <FoldButton
        folded={handCollapsed}
        label={handCollapsed ? 'Show hand' : 'Collapse hand'}
        hint="Only the top of each card shows; hover a card to see all of it."
        text="Hand"
        hotkey="foldHand"
        onToggle={() => usePrefs.getState().set('handCollapsed', !handCollapsed)}
      />
      {me ? boardFold : null}
      {boardZoom !== 1 ? <ZoomReset zoom={boardZoom} /> : null}
    </>
  );

  return (
    <CardLinkContext.Provider value={cardLinks}>
      <div className="h-full">
        <div
          ref={table}
          className={clsx('flex h-full min-h-0 flex-col', tableSurface(tableBackground).className)}
          onPointerDownCapture={(e) => {
            // Ctrl/Cmd+click holds priority before the click is sent (§4.2, HOLD_PRIORITY on press)
            if (isPlayer && (e.ctrlKey || e.metaKey) && !useTable.getState().holdingPriority) {
              useTable.getState().setHolding(true);
              playerAction(session.gameId, 'HOLD_PRIORITY');
            }
          }}
        >
          <GameTopBar session={session} me={me} others={others} controls={viewControls} onClose={close} />
          <div ref={setArrowsRoot} className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                {/* opponents: one pane each (a banner over their board), the same in a duel and in multiplayer. Every
              board gets the height that shows all its cards at a readable size; when that's more than there is,
              this area scrolls as a whole (never one board on its own), and your board below never scrolls away */}
                <ScrollArea style={{ flex: shown.length > 3 ? 2.3 : shown.length > 1 ? 1.6 : 1 }}>
                  <div
                    className="grid flex-1 px-3"
                    style={{
                      paddingTop: OPPONENTS_PAD_TOP,
                      gap: PANE_GAP,
                      minHeight: opponentsMin,
                      gridTemplateColumns: `repeat(${Math.max(columns, 1)}, minmax(0, 1fr))`,
                      // each row at least as tall as its fullest pane; spare room shared out
                      gridTemplateRows: paneRows.map((px) => `minmax(${px}px, 1fr)`).join(' '),
                    }}
                  >
                    {shown.map((player) => opponentPane(player))}
                  </div>
                </ScrollArea>

                {/* you: as tall as your board needs, leaving the opponents at least a banner and a line of cards.
              Collapsed, it keeps one short line and scrolls to show the rest of your board. Your player card is the
              banner below it */}
                <div
                  className={clsx('relative flex px-3', boardCollapsed ? 'shrink-0' : 'min-h-0 flex-1')}
                  style={{
                    paddingTop: MY_BOARD_PAD_Y,
                    paddingBottom: MY_BOARD_PAD_Y,
                    ...(boardCollapsed
                      ? { height: FOLDED_BOARD_HEIGHT }
                      : {
                          minHeight: `min(${Math.max(MIN_MY_BOARD_HEIGHT, myNeed + 2 * MY_BOARD_PAD_Y)}px, calc(100% - ${opponentsFloor}px))`,
                        }),
                  }}
                >
                  {!me ? (
                    <div className="flex-1" />
                  ) : (
                    // scrolls like the opponents' area when it is shorter than your board (always so when folded)
                    <ScrollArea style={{ flex: 1, minWidth: 0 }}>
                      <div className="flex flex-1" style={{ minHeight: myNeed }}>
                        {myBoard}
                      </div>
                    </ScrollArea>
                  )}
                </div>

                {/* your player card: a banner under your board, like the opponents' over theirs */}
                {me ? (
                  <ContextMenu
                    trigger={
                      <div className="shrink-0 border-t border-line/60 px-3 py-2">
                        <PlayerPlate
                          gameId={session.gameId}
                          game={game}
                          player={me}
                          isMe={me.playerId === session.playerId}
                          hl={hl}
                          compact
                        />
                      </div>
                    }
                  >
                    <PlayerMenu
                      playerId={me.playerId}
                      whose={me.playerId === session.playerId ? 'your' : `${me.name}'s`}
                    />
                  </ContextMenu>
                ) : null}
                <ZoneWindows game={game} isPlayer={isPlayer} />
                <CombatArrows game={game} root={arrowsRoot} />
                <Inspector game={game} />
              </main>
              {/* what the game asks, a banner across the table just above your hand: it takes its own room (the boards
              make way, nothing is covered) */}
              {/* the server's choices are asked in it too; choosing cards keeps the prompt's own Done / Cancel */}
              {session.dialog && session.dialog.kind !== 'targetCards' && !out ? (
                <ChoiceBanner session={session} />
              ) : (
                <PromptBar session={session} me={isPlayer ? me : null} onCloseGame={close} />
              )}
              {/* your hand: always the table's bottom edge, at one height whatever the prompt shows */}
              <div
                className="relative z-[25] shrink-0 border-t border-line-strong bg-bg-1/70"
                // a folded hand's cards run on below the strip: cut them at the window's bottom edge, never above
                style={handCollapsed ? { clipPath: 'inset(-100vh -100vw 0 -100vw)' } : undefined}
              >
                <div
                  // a whole number of pixels tall, so the hand (at the window's foot) starts on a whole pixel
                  className="relative"
                  style={{ height: handCollapsed ? COLLAPSED_HEIGHT : HAND_HEIGHT_CSS }}
                >
                  <Hand
                    gameId={session.gameId}
                    game={game}
                    isPlayer={isPlayer}
                    hl={hl}
                    collapsed={handCollapsed}
                  />
                </div>
              </div>
            </div>
            <SidePanel session={session} hl={hl} chatInput={chatInput} />
          </div>
        </div>
      </div>
    </CardLinkContext.Provider>
  );
}

/** One opponent in multiplayer: a banner across the top, their battlefield below; the frame says who is acting or attacked. */
function OpponentPane({
  header,
  children,
  active,
  priority,
  attacked,
  left,
  menu,
  onPlateHeight,
}: {
  header: ReactNode;
  /** what right-clicking the banner offers (none: the browser's own menu) */
  menu?: ReactNode;
  children: ReactNode;
  active: boolean;
  priority: boolean;
  attacked: boolean;
  left: boolean;
  onPlateHeight: (px: number) => void;
}) {
  return (
    <section
      className={clsx(
        'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg transition-[box-shadow,background-color,opacity] duration-[var(--dur-base)]',
        attacked
          ? 'bg-danger/[0.06] shadow-[inset_0_0_0_1px_rgb(242_109_109/0.55)]'
          : active
            ? 'bg-bg-2/60 shadow-[inset_0_0_0_1px_rgb(226_179_86/0.45)]'
            : priority
              ? 'bg-bg-1/60 shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
              : 'bg-bg-1/40 shadow-[inset_0_0_0_1px_var(--color-line)]',
        left && 'opacity-45 grayscale',
      )}
    >
      <ContextMenu
        disabled={!menu}
        trigger={
          <div className="shrink-0">
            <Measured className="border-b border-line/60 px-3 py-2" onHeight={onPlateHeight}>
              {header}
            </Measured>
          </div>
        }
      >
        {menu}
      </ContextMenu>
      {children}
    </section>
  );
}

/** A box that reports its content's natural height (its first child plus its own padding), even while clipped. */
function Measured({
  className,
  onHeight,
  children,
}: {
  className: string;
  onHeight: (px: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const child = el?.firstElementChild;
    if (!el || !child) return;
    const pad = () => {
      const style = getComputedStyle(el);
      return parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    };
    // layout px (offsetHeight), not screen px: the table may be zoomed
    const report = () => onHeight((child as HTMLElement).offsetHeight + pad());
    report();
    return observeSize(child, report);
  }, [onHeight]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * The opponents' area when it scrolls: no scrollbar (it looked heavy on the table); instead the edge with more
 * beyond it fades out, so it reads as "keeps going".
 */
function ScrollArea({ style, children }: { style?: React.CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ above: false, below: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const above = el.scrollTop > 1;
      const below = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      setMore((m) => (m.above === above && m.below === below ? m : { above, below }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  const fade = 28;
  const mask = `linear-gradient(to bottom, ${more.above ? 'transparent' : 'black'} 0, black ${fade}px, black calc(100% - ${fade}px), ${more.below ? 'transparent' : 'black'} 100%)`;
  return (
    <div
      ref={ref}
      className="flex min-h-0 [scrollbar-width:none] flex-col overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden"
      style={{ ...style, maskImage: mask, WebkitMaskImage: mask }}
    >
      {children}
    </div>
  );
}

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2;

/**
 * Ctrl + scroll (and a trackpad pinch, which browsers send as one) anywhere in the game zooms the battlefields,
 * like the browser's Ctrl +/− for the cards only (Battlefield applies it); player cards, banners, the hand and the
 * panels keep their size.
 *
 * Laying every board out again on each wheel step is slow, so a gesture is previewed: each board scales smoothly
 * about its middle, where the cards sit (a transform through --board-preview: no layout, composited). Once the wheel
 * rests the zoom itself is applied, laid out once, and fades in over the preview. Steps of 5%; the raw value is
 * kept so slow trackpad scrolls still add up.
 */
function useTableZoom(table: React.RefObject<HTMLDivElement | null>, zoom: number) {
  useEffect(() => {
    const el = table.current;
    if (!el) return;
    let raw = 0;
    let gesture = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const committed = usePrefs.getState().boardZoom;
      if (!gesture) {
        gesture = true;
        raw = committed;
        el.style.setProperty('--board-preview-ease', ZOOM_EASE);
        // each board stays inside its own area while it scales (never over the player stats)
        el.style.setProperty('--board-preview-clip', 'clip');
      }
      raw = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, raw * Math.exp(-e.deltaY * 0.0015)));
      el.style.setProperty('--board-preview', String(raw / committed));
      clearTimeout(settle);
      settle = setTimeout(() => {
        gesture = false;
        const next = Math.round(raw * 20) / 20;
        if (next !== usePrefs.getState().boardZoom) usePrefs.getState().set('boardZoom', next);
        else clearPreview(el);
      }, ZOOM_SETTLE_MS);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      clearTimeout(settle);
    };
  }, [table]);
  // the new zoom is laid out: drop the preview in the same frame and fade the boards in over it, so the switch
  // from the scaled preview to the real layout (which can rearrange the cards) reads as one smooth step
  const first = useRef(true);
  useLayoutEffect(() => {
    const el = table.current;
    if (!el) return;
    if (first.current) {
      first.current = false;
      return;
    }
    // the boards stay clipped a little longer: the cards land at the new size a frame or two before their boards
    // have grown to hold them, and unclipped they would flash over the player stats
    clearPreview(el, false);
    const unclip = window.setTimeout(() => {
      // unless the next gesture has already begun (it wants the clip too)
      if (!el.style.getPropertyValue('--board-preview')) el.style.removeProperty('--board-preview-clip');
    }, ZOOM_UNCLIP_MS);
    for (const board of el.querySelectorAll('section[data-board]'))
      board.animate([{ opacity: 0.4 }, { opacity: 1 }], {
        duration: 180,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
      });
    return () => window.clearTimeout(unclip);
  }, [zoom, table]);
}

const ZOOM_EASE = '140ms cubic-bezier(0.2, 0, 0, 1)';
/** how long the wheel must rest before the zoom is applied */
const ZOOM_SETTLE_MS = 160;
/** how long after a zoom lands the boards stay clipped (their heights catch up with the cards meanwhile) */
const ZOOM_UNCLIP_MS = 300;

/** ends a zoom gesture's preview (and its clip too, unless `unclip` is false) */
function clearPreview(el: HTMLElement, unclip = true) {
  el.style.removeProperty('--board-preview');
  el.style.removeProperty('--board-preview-ease');
  if (unclip) el.style.removeProperty('--board-preview-clip');
}

/** Shown while the table is zoomed: the zoom level; clicking it goes back to the fitted size. */
function ZoomReset({ zoom }: { zoom: number }) {
  return (
    <Tooltip title="Table zoom" content="Ctrl + scroll to zoom the battlefields. Click to reset.">
      <button
        type="button"
        aria-label={`Table zoom ${Math.round(zoom * 100)}%, reset`}
        onClick={() => usePrefs.getState().set('boardZoom', 1)}
        className="tabular flex h-8 items-center gap-1.5 rounded-lg bg-bg-2/90 px-2.5 text-[13px] font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)] backdrop-blur-sm transition-colors hover:bg-bg-3 hover:text-fg [&>svg]:size-4"
      >
        <ZoomIn />
        {Math.round(zoom * 100)}%
      </button>
    </Tooltip>
  );
}

/** Folds part of the table away (the hand, your board) and back: an icon with its shortcut, like the other buttons. */
function FoldButton({
  folded,
  label,
  text,
  hint,
  hotkey,
  onToggle,
}: {
  folded: boolean;
  label: string;
  /** the short name on the button */
  text: string;
  hint: string;
  hotkey: HotkeyId;
  onToggle: () => void;
}) {
  useHotkeysShown(); // the keys shown follow Preferences
  const keyName = shortcutOf(hotkey);
  return (
    <Tooltip title={label} content={folded && keyName ? `Press ${keyName} to open it again.` : hint}>
      {/* the top bar's own buttons' look (the Game menu's) */}
      <Button size="sm" variant="ghost" aria-label={label} aria-pressed={folded} onClick={onToggle}>
        {folded ? <ChevronsUp className="size-4" /> : <ChevronsDown className="size-4" />}
        {text}
        {keyName ? <KeyHint keyName={keyName} onGold={false} /> : null}
      </Button>
    </Tooltip>
  );
}
