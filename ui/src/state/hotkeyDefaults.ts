/** The hotkeys' ids and defaults (no imports: the prefs store and the hotkey helpers both need them). */
export type HotkeyId =
  // the game: the old client's Hotkeys tab (controlXxx)
  | 'confirm'
  | 'cancelSkip'
  | 'nextTurn'
  | 'endStep'
  | 'mainStep'
  | 'yourTurn'
  | 'skipStack'
  | 'priorEnd'
  | 'switchChat'
  // the game: the old client's fixed keys, and the table's own
  | 'pass'
  | 'undo'
  | 'holdPriority'
  | 'firstManaAbility'
  | 'zoomPreview'
  | 'pinPreview'
  | 'flipPreview'
  | 'foldHand'
  | 'foldBoard'
  | 'deckEditor'
  // the draft
  | 'draftShowHidden'
  // the deck editor
  | 'editorFlipPreview';

export type HotkeyModifier = 'ctrl' | 'alt' | 'shift';

export interface KeyBinding {
  /** KeyboardEvent.key, letters upper-cased */
  key: string;
  mod: HotkeyModifier | null;
}

const k = (key: string, mod: HotkeyModifier | null = null): KeyBinding => ({ key, mod });

/** each action's first key */
export const DEFAULT_HOTKEYS: Record<HotkeyId, KeyBinding | null> = {
  confirm: k('F2'),
  cancelSkip: k('F3'),
  nextTurn: k('F4'),
  endStep: k('F5'),
  mainStep: k('F7'),
  yourTurn: k('F9'),
  skipStack: k('F10'),
  priorEnd: k('F11'),
  switchChat: k('F12'),
  pass: k('Enter'),
  undo: k('Z', 'ctrl'),
  holdPriority: k('Enter', 'ctrl'),
  firstManaAbility: k('1', 'alt'),
  zoomPreview: k('Q'),
  pinPreview: k('P'),
  flipPreview: k('F'),
  foldHand: k('H'),
  foldBoard: k('B'),
  deckEditor: k('D', 'ctrl'),
  draftShowHidden: k('F9'),
  editorFlipPreview: k('F'),
};

/** each action's second key: the old client's other key for it where it had one */
export const DEFAULT_ALT_HOTKEYS: Record<HotkeyId, KeyBinding | null> = {
  ...(Object.fromEntries(Object.keys(DEFAULT_HOTKEYS).map((id) => [id, null])) as Record<
    HotkeyId,
    KeyBinding | null
  >),
  confirm: k(' '),
  holdPriority: k(' ', 'ctrl'),
  zoomPreview: k('E', 'alt'),
};
