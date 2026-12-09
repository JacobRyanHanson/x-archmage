/** The hotkeys' ids and defaults (no imports: the prefs store and the hotkey helpers both need them). */
export type HotkeyId =
  | 'confirm'
  | 'cancelSkip'
  | 'nextTurn'
  | 'endStep'
  | 'mainStep'
  | 'yourTurn'
  | 'skipStack'
  | 'priorEnd'
  | 'switchChat';

export type HotkeyModifier = 'ctrl' | 'alt' | 'shift';

export interface KeyBinding {
  /** KeyboardEvent.key, letters upper-cased */
  key: string;
  mod: HotkeyModifier | null;
}

export const DEFAULT_HOTKEYS: Record<HotkeyId, KeyBinding | null> = {
  confirm: { key: 'F2', mod: null },
  cancelSkip: { key: 'F3', mod: null },
  nextTurn: { key: 'F4', mod: null },
  endStep: { key: 'F5', mod: null },
  mainStep: { key: 'F7', mod: null },
  yourTurn: { key: 'F9', mod: null },
  skipStack: { key: 'F10', mod: null },
  priorEnd: { key: 'F11', mod: null },
  switchChat: { key: 'F12', mod: null },
};
