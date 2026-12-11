/**
 * Every keyboard shortcut, configurable in Preferences → Hotkeys: the old client's Hotkeys tab (controlXxx: F2–F12),
 * its fixed keys (Space, Enter, Alt+1, Alt+E, Ctrl+Enter/Space) and the table's own (Q, P, F, H, B, Ctrl+Z), the
 * draft's F9 and the deck editor's flip. Each action has two keys (a second one where the old client had one), each
 * one key and at most one modifier; Esc is never one (it closes things). F6 (skip turn) and F8 (macro) did nothing in
 * the old client and are left out. Keys that only mean something inside one dialog (the ability picker's digits) stay
 * fixed.
 */
import {
  DEFAULT_ALT_HOTKEYS,
  DEFAULT_HOTKEYS,
  type HotkeyId,
  type HotkeyModifier,
  type KeyBinding,
} from './hotkeyDefaults';
import { usePrefs } from './prefs';

export { DEFAULT_ALT_HOTKEYS, DEFAULT_HOTKEYS, type HotkeyId, type HotkeyModifier, type KeyBinding };

/** where a key works: a key can do one thing per place, and the same key may do different things in each ('app':
 * everywhere, so its key is taken in every place) */
export type HotkeyScope = 'app' | 'game' | 'draft' | 'editor';

export interface HotkeyInfo {
  id: HotkeyId;
  label: string;
  scope: HotkeyScope;
  /** held, not pressed: it acts while the key is down */
  hold?: boolean;
}

/** what each one does, in the Preferences list's order */
export const HOTKEY_LABELS: HotkeyInfo[] = [
  { id: 'deckEditor', label: 'Open the deck editor (again to go back)', scope: 'app' },
  { id: 'confirm', label: 'Confirm "OK", "Yes" or "Done"', scope: 'game' },
  {
    id: 'pass',
    label: "Advance (pass priority), or answer the prompt's Advance / Done / Close",
    scope: 'game',
  },
  { id: 'undo', label: 'Undo (when the prompt offers it)', scope: 'game' },
  { id: 'holdPriority', label: 'Hold priority (keep acting before passing)', scope: 'game' },
  { id: 'cancelSkip', label: 'Cancel the pass (undo the keys below)', scope: 'game' },
  { id: 'nextTurn', label: 'Pass until next turn', scope: 'game' },
  { id: 'endStep', label: 'Pass until the end step', scope: 'game' },
  { id: 'mainStep', label: 'Pass until the next main phase', scope: 'game' },
  { id: 'yourTurn', label: 'Pass until your next turn', scope: 'game' },
  { id: 'skipStack', label: 'Pass until the stack resolves', scope: 'game' },
  { id: 'priorEnd', label: 'Pass until the end step before your turn', scope: 'game' },
  { id: 'firstManaAbility', label: 'Use only first mana abilities (hold)', scope: 'game', hold: true },
  { id: 'zoomPreview', label: 'Enlarge the card preview (hold)', scope: 'game', hold: true },
  { id: 'pinPreview', label: 'Pin or unpin the card preview', scope: 'game' },
  { id: 'flipPreview', label: 'Flip the card preview to its other side', scope: 'game' },
  { id: 'foldHand', label: 'Collapse or show your hand', scope: 'game' },
  { id: 'foldBoard', label: 'Collapse or show your board', scope: 'game' },
  { id: 'switchChat', label: 'Into or out of the chat box', scope: 'game' },
  { id: 'draftShowHidden', label: 'Show all hidden picks', scope: 'draft' },
  { id: 'editorFlipPreview', label: 'Flip the card preview to its other side', scope: 'editor' },
];

export const SCOPE_LABELS: Record<HotkeyScope, string> = {
  app: 'Anywhere',
  game: 'Game',
  draft: 'Draft',
  editor: 'Deck editor',
};

const scopeOf = (id: HotkeyId) => HOTKEY_LABELS.find((h) => h.id === id)!.scope;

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
  if (MODIFIER_KEYS.has(e.key) || e.key === 'Escape' || e.key === 'Unidentified') return null;
  return { key: normalizeKey(e.key), mod: modifierOf(e) };
}

/** an action's keys: [first, second], each as set in Preferences (or its default) */
export function bindings(id: HotkeyId): [KeyBinding | null, KeyBinding | null] {
  const { hotkeys, hotkeysAlt } = usePrefs.getState();
  const first = hotkeys?.[id];
  const second = hotkeysAlt?.[id];
  return [
    first === undefined ? DEFAULT_HOTKEYS[id] : first,
    second === undefined ? DEFAULT_ALT_HOTKEYS[id] : second,
  ];
}

/** the key shown for an action: its first, else its second */
export function binding(id: HotkeyId): KeyBinding | null {
  const [first, second] = bindings(id);
  return first ?? second;
}

const same = (b: KeyBinding | null, e: KeyboardEvent) =>
  !!b && normalizeKey(e.key) === b.key && modifierOf(e) === b.mod;

export function matches(id: HotkeyId, e: KeyboardEvent): boolean {
  return bindings(id).some((b) => same(b, e));
}

/** a held action ends: its key, or the modifier it is held with, comes up */
export function released(id: HotkeyId, e: KeyboardEvent): boolean {
  const modKey = { ctrl: ['Control', 'Meta'], alt: ['Alt'], shift: ['Shift'] } as const;
  return bindings(id).some(
    (b) =>
      !!b &&
      (normalizeKey(e.key) === b.key || (!!b.mod && (modKey[b.mod] as readonly string[]).includes(e.key))),
  );
}

/** the action a key press is bound to in a place, if any */
export function boundTo(e: KeyboardEvent, scope: HotkeyScope = 'game'): HotkeyId | null {
  return HOTKEY_LABELS.find((h) => h.scope === scope && matches(h.id, e))?.id ?? null;
}

const MOD_TEXT: Record<HotkeyModifier, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };
const KEY_TEXT: Record<string, string> = { ' ': 'Space' };

export function bindingText(b: KeyBinding | null | undefined): string {
  if (!b) return 'None';
  return `${b.mod ? `${MOD_TEXT[b.mod]} + ` : ''}${KEY_TEXT[b.key] ?? b.key}`;
}

export const hotkeyText = (id: HotkeyId) => bindingText(binding(id));

/** re-renders a component that shows keys when they change in Preferences */
export function useHotkeysShown() {
  usePrefs((s) => s.hotkeys);
  usePrefs((s) => s.hotkeysAlt);
}

/** the key to show beside an action's button or menu item, or nothing when it has none */
export function shortcutOf(id: HotkeyId): string | undefined {
  const b = binding(id);
  return b ? bindingText(b) : undefined;
}

/** every action's keys, as Preferences edits them */
export interface HotkeySet {
  first: Record<HotkeyId, KeyBinding | null>;
  second: Record<HotkeyId, KeyBinding | null>;
}

const SLOTS = ['first', 'second'] as const;
export type HotkeySlot = (typeof SLOTS)[number];

/**
 * A new key for one of an action's two places: any other key on the same combination in the same place (another
 * action's, or this action's other one) loses it (KeyBindButton.applyNewKeycode).
 */
export function rebind(all: HotkeySet, id: HotkeyId, slot: HotkeySlot, next: KeyBinding | null): HotkeySet {
  const out: HotkeySet = { first: { ...all.first }, second: { ...all.second } };
  if (next)
    for (const s of SLOTS)
      for (const other of Object.keys(out[s]) as HotkeyId[]) {
        if (other === id && s === slot) continue;
        const shared = scopeOf(other) === scopeOf(id) || scopeOf(other) === 'app' || scopeOf(id) === 'app';
        if (!shared) continue;
        if (out[s][other]?.key === next.key && out[s][other]?.mod === next.mod) out[s][other] = null;
      }
  out[slot][id] = next;
  return out;
}

/** the keys of every action as they are now (defaults filled in) */
export function currentHotkeys(): HotkeySet {
  const { hotkeys, hotkeysAlt } = usePrefs.getState();
  return { first: { ...DEFAULT_HOTKEYS, ...hotkeys }, second: { ...DEFAULT_ALT_HOTKEYS, ...hotkeysAlt } };
}
