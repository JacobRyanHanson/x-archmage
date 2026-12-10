/**
 * Turn structure at a glance: five phases, thirteen steps, the current step lit. Steps where the server can stop
 * for you carry a stop pin; clicking toggles that stop for this side's turns (your turn vs opponents' turns) and
 * sends the full UserData, exactly as saving the old preferences did (§7).
 */
import clsx from 'clsx';
import {
  BookOpen,
  Eraser,
  Flag,
  FlagOff,
  Flame,
  Moon,
  RotateCcw,
  Shield,
  Sunrise,
  Swords,
  WandSparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { GameView, PlayerView } from '@/bridge/types';
import { STEP_HELP } from '@/components/mtg/glossary';
import { Tooltip } from '@/components/ui/primitives';
import { setStepStop, type StopStep } from '@/state/session';
import { STEPS } from './model';

const STOPPABLE: Partial<Record<(typeof STEPS)[number]['step'], StopStep>> = {
  UPKEEP: 'upkeep',
  DRAW: 'draw',
  PRECOMBAT_MAIN: 'main1',
  BEGIN_COMBAT: 'beforeCombat',
  END_COMBAT: 'endOfCombat',
  POSTCOMBAT_MAIN: 'main2',
  END_TURN: 'endOfTurn',
};

/** a glyph per step, shown left of its abbreviation */
const STEP_ICONS: Record<(typeof STEPS)[number]['step'], LucideIcon> = {
  UNTAP: RotateCcw,
  UPKEEP: Sunrise,
  DRAW: BookOpen,
  PRECOMBAT_MAIN: WandSparkles,
  BEGIN_COMBAT: Flag,
  DECLARE_ATTACKERS: Swords,
  DECLARE_BLOCKERS: Shield,
  FIRST_COMBAT_DAMAGE: Zap,
  COMBAT_DAMAGE: Flame,
  END_COMBAT: FlagOff,
  POSTCOMBAT_MAIN: WandSparkles,
  END_TURN: Moon,
  CLEANUP: Eraser,
};

const PHASES = [
  { label: 'Beginning', steps: ['UNTAP', 'UPKEEP', 'DRAW'] },
  { label: 'Main', steps: ['PRECOMBAT_MAIN'] },
  {
    label: 'Combat',
    steps: [
      'BEGIN_COMBAT',
      'DECLARE_ATTACKERS',
      'DECLARE_BLOCKERS',
      'FIRST_COMBAT_DAMAGE',
      'COMBAT_DAMAGE',
      'END_COMBAT',
    ],
  },
  { label: 'Main', steps: ['POSTCOMBAT_MAIN'] },
  { label: 'Ending', steps: ['END_TURN', 'CLEANUP'] },
] as const;

/** In the top bar: no turn counter (the bar says it), and the phase names are in the tooltips. */
export function PhaseStrip({ game, me }: { game: GameView; me: PlayerView | null }) {
  const myTurn = !!me && game.activePlayerId === me.playerId;
  const turnKey = myTurn ? 'yourTurn' : 'opponentTurn';
  const stops = me?.userData?.userSkipPrioritySteps?.[turnKey] as Record<string, boolean> | undefined;
  const currentIndex = STEPS.findIndex((s) => s.step === game.step);

  return (
    <nav aria-label="Turn steps" className="flex items-end gap-2.5">
      {PHASES.map((phase, p) => (
        <div key={p} className="flex flex-col gap-1" role="group" aria-label={`${phase.label} phase`}>
          <div className="flex gap-0.5">
            {phase.steps.map((step) => {
              const info = STEPS.find((s) => s.step === step)!;
              const index = STEPS.indexOf(info);
              const current = index === currentIndex;
              const past = currentIndex >= 0 && index < currentIndex;
              const stopKey = STOPPABLE[step];
              const Icon = STEP_ICONS[step];
              const stopped = stopKey ? (stops?.[stopKey] ?? false) : false;
              const content = (
                <button
                  type="button"
                  // not `disabled`: it still explains itself, and why it can't be set, on hover
                  aria-disabled={!stopKey || !me || undefined}
                  onClick={() => stopKey && me && void setStepStop(turnKey, stopKey, !stopped)}
                  aria-pressed={stopKey ? stopped : undefined}
                  aria-current={current ? 'step' : undefined}
                  className={clsx(
                    'relative flex h-7 min-w-8 items-center justify-center rounded-[5px] px-1.5 text-[11px] font-semibold transition-[background-color,color,box-shadow] duration-[var(--dur-base)]',
                    current
                      ? game.phase === 'COMBAT' || !myTurn
                        ? 'bg-bg-3 text-bg-0'
                        : 'bg-bg-3 text-on-accent'
                      : past
                        ? 'text-fg-muted/55'
                        : 'bg-bg-3 text-fg-2',
                    stopKey && me ? 'cursor-pointer hover:text-fg' : 'cursor-default',
                  )}
                >
                  {current ? (
                    // one highlight that glides from step to step instead of jumping
                    <motion.span
                      layoutId="phase-current"
                      transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                      className={clsx(
                        'absolute inset-0 rounded-[5px]',
                        // combat is red on any turn; otherwise gold on your turn, silver on someone else's
                        game.phase === 'COMBAT'
                          ? 'bg-danger shadow-[0_0_14px_rgb(242_109_109/0.45)]'
                          : myTurn
                            ? 'bg-accent shadow-[0_0_14px_rgb(226_179_86/0.4)]'
                            : 'bg-fg-2 shadow-[0_0_14px_rgb(237_234_227/0.25)]',
                      )}
                    />
                  ) : null}
                  <span className="relative flex items-center gap-1">
                    <Icon aria-hidden className="size-3 shrink-0 opacity-80" strokeWidth={2.25} />
                    {info.abbr}
                  </span>
                  {stopKey ? (
                    <span
                      className={clsx(
                        'absolute -top-1 left-1/2 z-10 size-1.5 -translate-x-1/2 rounded-full ring-2 transition-colors',
                        current ? 'ring-transparent' : 'ring-bg-1',
                        stopped ? 'bg-info' : 'bg-bg-4',
                      )}
                    />
                  ) : null}
                </button>
              );
              return (
                <Tooltip
                  key={step}
                  title={`${info.short} · ${phase.label} phase`}
                  content={
                    <>
                      {STEP_HELP[step]}
                      {stopKey && me ? (
                        <span className="mt-1.5 block text-fg-muted">
                          {stopped ? 'Stops here' : 'Auto-passes'} on {myTurn ? 'your' : "opponents'"} turns.
                          Click to change.
                        </span>
                      ) : (
                        <span className="mt-1.5 block text-fg-muted">
                          {me
                            ? 'This step has no stop to set.'
                            : "You're watching, so there are no stops to set."}
                        </span>
                      )}
                    </>
                  }
                >
                  {content}
                </Tooltip>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
