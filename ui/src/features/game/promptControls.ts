/**
 * Keyboard entry points into the visible prompt, kept in sync with what is shown: F2/Space confirm, Enter pass,
 * Ctrl+Z undo, and `key` for the per-button keys (Esc for No/Cancel, a letter for custom answers and specials).
 */
export const promptControls: {
  confirm: () => void;
  pass: () => void;
  undo: () => void;
  key: (e: KeyboardEvent) => boolean;
} = {
  confirm: () => {},
  pass: () => {},
  undo: () => {},
  key: () => false,
};
