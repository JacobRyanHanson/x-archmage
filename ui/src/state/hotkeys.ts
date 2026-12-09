/**
 * The configurable game hotkeys (the old "Game - Hotkeys" tab, controlXxx + controlXxx_modifier): one key and at
 * most one modifier each, Esc and Space never (KeyBindButton). F6 (skip turn) and F8 (macro) did nothing in the
 * old client and are left out.
 */
import { DEFAULT_HOTKEYS, type HotkeyId, type HotkeyModifier, type KeyBinding } from './hotkeyDefaults';
import { usePrefs } from './prefs';

export { DEFAULT_HOTKEYS, type HotkeyId, type HotkeyModifier, type KeyBinding };

/** what each one does, in the Preferences list's order */
export const HOTKEY_LABELS: { id: HotkeyId; label: string }[] = [
  { id: 'confirm', label: 'Confirm "OK", "Yes" or "Done"' },
  { id: 'cancelSkip', label: 'Cancel the pass (undo the keys below)' },
  { id: 'nextTurn', label: 'Pass until next turn' },
  { id: 'endStep', label: 'Pass until the end step' },
  { id: 'mainStep', label: 'Pass until the next main phase' },
  { id: 'yourTurn', label: 'Pass until your next turn' },
  { id: 'skipStack', label: 'Pass until the stack resolves' },
  { id: 'priorEnd', label: 'Pass until the end step before your turn' },
  { id: 'switchChat', label: 'Into or out of the chat box' },
];

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

function normalizeKey(key: string): string {
  return key.length === 1 ? key.toUpperCase() : key;
}

function modifierOf(
  e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): HotkeyModifier | null {
  if (e.ctrlKey || e.metaKey) return 'ctrl';
  if (e.altKey) return 'alt';
  if (e.shiftKey) return 'shift';
  return null;
}

/** the binding a key press makes in the Preferences control, or null if it can't be one */
export function bindingFrom(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): KeyBinding | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === 'Escape' || e.key === ' ' || e.key === 'Unidentified')
    return null;
  return { key: normalizeKey(e.key), mod: modifierOf(e) };
}

export function binding(id: HotkeyId): KeyBinding | null {
  const set = usePrefs.getState().hotkeys?.[id];
  return set === undefined ? DEFAULT_HOTKEYS[id] : set;
}

export function matches(id: HotkeyId, e: KeyboardEvent): boolean {
  const b = binding(id);
  return !!b && normalizeKey(e.key) === b.key && modifierOf(e) === b.mod;
}

/** the id a key press is bound to, if any */
export function boundTo(e: KeyboardEvent): HotkeyId | null {
  return HOTKEY_LABELS.find(({ id }) => matches(id, e))?.id ?? null;
}

const MOD_TEXT: Record<HotkeyModifier, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };

export function bindingText(b: KeyBinding | null | undefined): string {
  if (!b) return 'None';
  return `${b.mod ? `${MOD_TEXT[b.mod]} + ` : ''}${b.key}`;
}

export const hotkeyText = (id: HotkeyId) => bindingText(binding(id));

/** a new key for one action: any other action on the same combination loses it (KeyBindButton.applyNewKeycode) */
export function rebind(
  all: Record<HotkeyId, KeyBinding | null>,
  id: HotkeyId,
  next: KeyBinding | null,
): Record<HotkeyId, KeyBinding | null> {
  const out = { ...all };
  if (next)
    for (const other of Object.keys(out) as HotkeyId[])
      if (other !== id && out[other]?.key === next.key && out[other]?.mod === next.mod) out[other] = null;
  out[id] = next;
  return out;
}
