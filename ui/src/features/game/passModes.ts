/** Pass-priority modes (§4.1, §5.4): action, hotkey and the PlayerView flag that shows it is active. */
import type { PlayerAction, PlayerView } from '@/bridge/types';
import type { HotkeyId } from '@/state/hotkeys';
import type { SkipMode } from './table-store';

export interface PassMode {
  mode: SkipMode;
  action: PlayerAction;
  /** its configurable key (Preferences → Hotkeys) */
  hotkey: HotkeyId;
  label: string;
  short: string;
  active: (player: PlayerView) => boolean;
}

export const PASS_MODES: PassMode[] = [
  {
    mode: 'nextTurn',
    action: 'PASS_PRIORITY_UNTIL_NEXT_TURN',
    hotkey: 'nextTurn',
    label: 'Pass until next turn',
    short: 'Next turn',
    active: (p) => p.passedTurn,
  },
  {
    mode: 'endStep',
    action: 'PASS_PRIORITY_UNTIL_TURN_END_STEP',
    hotkey: 'endStep',
    label: 'Pass until the end step',
    short: 'End step',
    active: (p) => p.passedUntilEndOfTurn,
  },
  {
    mode: 'main',
    action: 'PASS_PRIORITY_UNTIL_NEXT_MAIN_PHASE',
    hotkey: 'mainStep',
    label: 'Pass until the next main phase',
    short: 'Next main phase',
    active: (p) => p.passedUntilNextMain,
  },
  {
    mode: 'stack',
    action: 'PASS_PRIORITY_UNTIL_STACK_RESOLVED',
    hotkey: 'skipStack',
    label: 'Pass until the stack resolves',
    short: 'Stack resolves',
    active: (p) => p.passedUntilStackResolved,
  },
  {
    mode: 'endBeforeYourTurn',
    action: 'PASS_PRIORITY_UNTIL_END_STEP_BEFORE_MY_NEXT_TURN',
    hotkey: 'priorEnd',
    label: 'Pass until the end step before your turn',
    short: 'Before your turn',
    active: (p) => p.passedUntilEndStepBeforeMyTurn,
  },
  {
    mode: 'yourTurn',
    action: 'PASS_PRIORITY_UNTIL_MY_NEXT_TURN',
    hotkey: 'yourTurn',
    label: 'Pass until your next turn',
    short: 'Your next turn',
    active: (p) => p.passedAllTurns,
  },
];

export function activePassMode(player: PlayerView | null): PassMode | null {
  if (!player) return null;
  return PASS_MODES.find((m) => m.active(player)) ?? null;
}
