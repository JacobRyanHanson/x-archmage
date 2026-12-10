/**
 * Match banner + the game menu: every player-popup action from the old client (§4.1) in one place, grouped.
 */
import clsx from 'clsx';
import {
  CirclePause,
  Flag,
  Hand,
  Layers,
  LogOut,
  Palette,
  Menu,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  SkipForward,
  StepBack,
  StepForward,
  Square,
  Trash2,
  Undo,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PlayerView } from '@/bridge/types';
import {
  DropdownCheck,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
  DropdownSub,
  DropdownTile,
} from '@/components/ui/menu';
import { Button, ConfirmDialog, Tooltip } from '@/components/ui/primitives';
import type { GameSession } from '@/state/games';
import { openPreferences } from '@/features/settings/preferences-store';
import { openFreeEditor } from '@/features/deckeditor/editor-store';
import { shortcutOf, useHotkeysShown } from '@/state/hotkeys';
import { usePrefs } from '@/state/prefs';
import { rememberGamePref } from '@/state/session';
import {
  nextPlay,
  playerAction,
  previousPlay,
  quitMatch,
  skipForward,
  stopReplay,
  stopWatching,
} from './actions';
import { showDefeat } from './earlyEnd';
import { turnText } from './model';
import { useRemember } from './remember';
import { OpponentSwitch, type OpponentView } from './OpponentSwitch';
import { PhaseStrip } from './PhaseStrip';
import { useTableSurfaces } from './table-backgrounds';
import { useTable } from './table-store';

type Confirm = { title: string; body: string; action: string; run: () => void } | null;

export function GameTopBar({
  session,
  me,
  others,
  view,
  controls,
  onClose,
}: {
  session: GameSession;
  me: PlayerView | null;
  others: PlayerView[];
  /** multiplayer: the switch choosing whose board the table shows, in place of the "A vs B vs C" title */
  view?: OpponentView;
  /** the table's view controls (fold hand / board, zoom), shown just left of the game menu */
  controls?: React.ReactNode;
  onClose: () => void;
}) {
  const game = session.game!;
  const [confirm, setConfirm] = useState<Confirm>(null);
  const myTurn = me && game.activePlayerId === me.playerId;
  const status =
    session.mode === 'replay' ? 'Replay' : session.mode === 'watch' ? 'Watching' : turnText(game, !!myTurn);

  return (
    <header className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-b border-line bg-bg-1/80 px-3 backdrop-blur">
      <div className="flex min-w-0 items-center gap-3">
        {view ? (
          <OpponentSwitch others={others} view={view} />
        ) : (
          <span className="truncate font-display text-sm font-semibold tracking-wide text-fg">
            {[me, ...others]
              .filter(Boolean)
              .map((p) => p!.name)
              .join(' vs ')}
          </span>
        )}
        <span className="h-4 w-px shrink-0 bg-line-strong" />
        <span className="shrink-0 text-xs whitespace-nowrap text-fg-2">
          Turn <span className="tabular text-fg">{game.turn}</span>
          {status ? ` · ${status}` : null}
        </span>
      </div>
      {/* the step track stays centred in its own column, so it can never run into the title or the menu */}
      <PhaseStrip game={game} me={session.mode === 'play' ? me : null} />
      <div className="flex min-w-0 items-center justify-end gap-3">
        {controls ? <div className="flex shrink-0 items-center gap-1.5">{controls}</div> : null}
        {session.mode === 'replay' ? (
          <ReplayControls
            gameId={session.gameId}
            onStop={() =>
              setConfirm({
                title: 'Stop replay?',
                body: 'The replay will close.',
                action: 'Stop',
                run: () => (stopReplay(session.gameId), onClose()),
              })
            }
          />
        ) : null}
        {session.mode === 'watch' ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setConfirm({
                title: 'Stop watching?',
                body: 'You will leave this game.',
                action: 'Stop watching',
                run: () => (stopWatching(session.gameId), onClose()),
              })
            }
          >
            <LogOut className="size-4" /> Stop watching
          </Button>
        ) : null}
        {session.mode === 'play' ? (
          <PlayerMenu session={session} me={me} others={others} confirm={setConfirm} />
        ) : null}
        {session.mode === 'watch' ? (
          <WatcherMenu session={session} others={[me, ...others].filter((p): p is PlayerView => !!p)} />
        ) : null}
        <ConfirmDialog
          open={!!confirm}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm?.title}
          body={confirm?.body}
          brief
          action={confirm?.action}
          onConfirm={() => confirm?.run()}
        />
      </div>
    </header>
  );
}

function PlayerMenu({
  session,
  me,
  others,
  confirm,
}: {
  session: GameSession;
  me: PlayerView | null;
  others: PlayerView[];
  confirm: (c: Confirm) => void;
}) {
  const gameId = session.gameId;
  const game = session.game!;
  const userData = usePrefs((s) => s.userData) ?? {};
  const holding = useTable((s) => s.holdingPriority);
  const setHolding = useTable((s) => s.setHolding);
  const [allowHand, setAllowHand] = useState(me?.userData?.allowRequestShowHandCards ?? true);
  const flag = (key: string, fallback: boolean) =>
    typeof userData[key] === 'boolean' ? (userData[key] as boolean) : fallback;

  return (
    <DropdownMenu
      trigger={
        <Button size="sm" variant="ghost" aria-label="Game menu">
          <Menu className="size-4" /> Game
        </Button>
      }
    >
      <DropdownLabel>Priority</DropdownLabel>
      <DropdownCheck
        icon={<CirclePause />}
        shortcut="Ctrl + click"
        checked={holding}
        onCheckedChange={(on) => {
          setHolding(on);
          playerAction(gameId, on ? 'HOLD_PRIORITY' : 'UNHOLD_PRIORITY');
        }}
      >
        Hold priority
      </DropdownCheck>
      <DropdownSub label="Mana payment" icon={<Settings2 />}>
        <DropdownCheck
          checked={flag('manaPoolAutomatic', true)}
          onCheckedChange={(on) => {
            rememberGamePref('manaPoolAutomatic', on);
            playerAction(gameId, on ? 'MANA_AUTO_PAYMENT_ON' : 'MANA_AUTO_PAYMENT_OFF');
          }}
        >
          Pay automatically
        </DropdownCheck>
        <DropdownCheck
          checked={flag('manaPoolAutomaticRestricted', true)}
          onCheckedChange={(on) => {
            rememberGamePref('manaPoolAutomaticRestricted', on);
            playerAction(gameId, on ? 'MANA_AUTO_PAYMENT_RESTRICTED_ON' : 'MANA_AUTO_PAYMENT_RESTRICTED_OFF');
          }}
        >
          Don't auto-use mana already in the pool
        </DropdownCheck>
        <DropdownCheck
          checked={flag('useFirstManaAbility', false)}
          onCheckedChange={(on) => {
            rememberGamePref('useFirstManaAbility', on);
            playerAction(gameId, on ? 'USE_FIRST_MANA_ABILITY_ON' : 'USE_FIRST_MANA_ABILITY_OFF');
          }}
        >
          Use first mana ability when tapping lands
        </DropdownCheck>
      </DropdownSub>
      <RememberedAnswers gameId={gameId} />
      <DropdownSub label="Rollback" icon={<RotateCcw />} disabled={!game.rollbackTurnsAllowed}>
        {[
          [0, 'To the start of this turn'],
          [1, 'To the start of the previous turn'],
          [2, 'This turn and the 2 before'],
          [3, 'This turn and the 3 before'],
        ].map(([turns, label]) => (
          <DropdownItem
            key={turns}
            onSelect={() => playerAction(gameId, 'ROLLBACK_TURNS', { int: turns as number })}
          >
            {label}
          </DropdownItem>
        ))}
      </DropdownSub>
      <DropdownSeparator />
      <DropdownSub label="Hands and decks" icon={<Hand />}>
        <DropdownCheck
          checked={allowHand}
          onCheckedChange={(on) => {
            setAllowHand(on);
            rememberGamePref('allowRequestShowHandCards', on);
            playerAction(gameId, on ? 'PERMISSION_REQUESTS_ALLOWED_ON' : 'PERMISSION_REQUESTS_ALLOWED_OFF');
          }}
        >
          Allow hand requests from others
        </DropdownCheck>
        <DropdownItem onSelect={() => playerAction(gameId, 'REVOKE_PERMISSIONS_TO_SEE_HAND_CARDS')}>
          Revoke all permissions to see your hand
        </DropdownItem>
        <DropdownSeparator />
        {others.map((p) => (
          <DropdownItem
            key={p.playerId}
            onSelect={() =>
              playerAction(gameId, 'REQUEST_PERMISSION_TO_SEE_HAND_CARDS', { uuid: p.playerId })
            }
          >
            Ask to see {p.name}'s hand
          </DropdownItem>
        ))}
        <DropdownSeparator />
        {[me, ...others]
          .filter((p): p is PlayerView => !!p)
          .map((p) => {
            const allowed = p.playerId === me?.playerId || !p.isHuman;
            return (
              // the deck view shows its sideboard too, so the old "View sideboard" isn't offered
              <DropdownItem
                key={p.playerId}
                disabled={!allowed}
                onSelect={() => playerAction(gameId, 'VIEW_LIMITED_DECK', { uuid: p.playerId })}
              >
                {p.playerId === me?.playerId ? 'View my deck' : `View ${p.name}'s deck`}
              </DropdownItem>
            );
          })}
      </DropdownSub>
      <TableMenu />
      <DeckEditorItem />
      <DropdownItem icon={<SlidersHorizontal />} onSelect={openPreferences}>
        Preferences…
      </DropdownItem>
      <DropdownSeparator />
      <DropdownItem
        danger
        icon={<Flag />}
        onSelect={() =>
          confirm({
            title: 'Concede this game?',
            body: 'You will lose this game. The match continues.',
            action: 'Concede game',
            run: () => {
              playerAction(gameId, 'CONCEDE');
              showDefeat(gameId, 'conceded');
            },
          })
        }
      >
        Concede game
      </DropdownItem>
      <DropdownItem
        danger
        icon={<X />}
        onSelect={() =>
          confirm({
            title: 'Concede the match?',
            body: 'You will leave and lose the whole match.',
            action: 'Concede match',
            run: () => {
              quitMatch(gameId);
              showDefeat(gameId, 'quit');
            },
          })
        }
      >
        Concede match
      </DropdownItem>
    </DropdownMenu>
  );
}

function WatcherMenu({ session, others }: { session: GameSession; others: PlayerView[] }) {
  return (
    <DropdownMenu
      trigger={
        <Button size="sm" variant="ghost" aria-label="Game menu">
          <Menu className="size-4" />
        </Button>
      }
    >
      {others.map((p) => (
        <DropdownItem
          key={p.playerId}
          onSelect={() =>
            playerAction(session.gameId, 'REQUEST_PERMISSION_TO_SEE_HAND_CARDS', { uuid: p.playerId })
          }
        >
          Ask to see {p.name}'s hand
        </DropdownItem>
      ))}
      {others.length ? <DropdownSeparator /> : null}
      <TableMenu />
      <DeckEditorItem />
    </DropdownMenu>
  );
}

/** Replay controls (§8.3) — unreachable in the old client (G2), wired here as intended. */
function ReplayControls({ gameId, onStop }: { gameId: string; onStop: () => void }) {
  const [playing, setPlaying] = useState<number | null>(null);
  const stopAuto = () => {
    if (playing) window.clearInterval(playing);
    setPlaying(null);
  };
  // stop auto-play when the replay pane goes away, or it keeps sending nextPlay
  useEffect(() => () => void (playing && window.clearInterval(playing)), [playing]);
  return (
    <div className="flex items-center gap-0.5 rounded-full bg-bg-2 p-0.5 ring-1 ring-line">
      <Tooltip content="Previous action">
        <Button size="icon-sm" variant="ghost" aria-label="Previous" onClick={() => previousPlay(gameId)}>
          <StepBack className="size-4" />
        </Button>
      </Tooltip>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => (playing ? stopAuto() : setPlaying(window.setInterval(() => nextPlay(gameId), 1000)))}
      >
        {playing ? 'Pause' : 'Play'}
      </Button>
      <Tooltip content="Next action">
        <Button size="icon-sm" variant="ghost" aria-label="Next" onClick={() => nextPlay(gameId)}>
          <StepForward className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Skip ahead 10 actions">
        <Button size="icon-sm" variant="ghost" aria-label="Skip 10" onClick={() => skipForward(gameId, 10)}>
          <SkipForward className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content={playing ? 'Pause playback' : 'Stop the replay'}>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Stop"
          onClick={() => (playing ? stopAuto() : onStop())}
        >
          <Square className="size-3.5" />
        </Button>
      </Tooltip>
    </div>
  );
}

/** the free deck editor, as it was left; Exit (or the key again) comes back to the game */
function DeckEditorItem() {
  useHotkeysShown();
  return (
    <DropdownItem icon={<Layers />} shortcut={shortcutOf('deckEditor')} onSelect={openFreeEditor}>
      Deck editor
    </DropdownItem>
  );
}

function TableMenu() {
  const current = usePrefs((s) => s.tableBackground);
  const set = usePrefs((s) => s.set);
  const surfaces = useTableSurfaces();
  return (
    <DropdownSub label="Table" icon={<Palette />}>
      <div className="grid grid-cols-3 gap-0.5 p-0.5">
        {surfaces.map((t) => (
          <DropdownTile
            key={t.id}
            label={t.label}
            selected={t.id === current}
            onSelect={() => set('tableBackground', t.id)}
          >
            <span
              style={t.style}
              className={clsx(
                'block h-14 w-24 rounded-[5px]',
                t.className,
                t.id === current
                  ? 'shadow-[0_0_0_2px_var(--color-accent)]'
                  : 'shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
              )}
            />
          </DropdownTile>
        ))}
      </div>
    </DropdownSub>
  );
}

/**
 * The answers given for you (remember.ts), each to forget on its own: what asks, and the answer (the order of
 * replacement effects too); all of them forgotten at once at the bottom. One line each, all the same width: the
 * question is cut short first and the answer stays in view; hovering a row shows the whole of it.
 */
function RememberedAnswers({ gameId }: { gameId: string }) {
  const rules = useRemember((s) => s.rules[gameId]) ?? [];
  const forget = useRemember((s) => s.forget);
  return (
    <DropdownSub label="Remembered answers" icon={<Undo />}>
      {rules.length ? (
        <>
          <DropdownLabel>Click one to forget it</DropdownLabel>
          {rules.map((r) => {
            const question = r.question.replaceAll('{this}', r.about ?? 'it');
            return (
              <DropdownItem key={r.key} icon={<X />} onSelect={() => forget(gameId, r.key)}>
                <Tooltip
                  side="left"
                  wide
                  title={r.about ?? 'Remembered answer'}
                  content={
                    <>
                      {question} → <b className="text-fg">{r.label}</b>
                      <span className="mt-1.5 block text-fg-muted">
                        Answered for you each time. Click to forget it.
                      </span>
                    </>
                  }
                >
                  {/* reaching back over the icon to the menu's edge, so the tooltip opens beside the menu, not on it */}
                  <span className="-ml-9 flex w-[24.25rem] min-w-0 items-baseline gap-1.5 pl-9">
                    <span className="min-w-0 flex-1 truncate text-fg-2">
                      {r.about ? <span className="text-fg">{r.about}: </span> : null}
                      {question}
                    </span>
                    <span aria-hidden className="shrink-0 text-fg-muted">
                      →
                    </span>
                    <b className="max-w-[45%] shrink-0 truncate font-semibold text-fg">{r.label}</b>
                  </span>
                </Tooltip>
              </DropdownItem>
            );
          })}
        </>
      ) : (
        <DropdownLabel>None yet: switch on Remember at a prompt</DropdownLabel>
      )}
      <DropdownSeparator />
      <DropdownItem
        icon={<Trash2 />}
        disabled={!rules.length}
        onSelect={() => useRemember.getState().forgetAll(gameId)}
      >
        Forget all answers
      </DropdownItem>
    </DropdownSub>
  );
}
