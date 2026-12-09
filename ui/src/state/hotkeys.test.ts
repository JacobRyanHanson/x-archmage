import { beforeEach, describe, expect, it } from 'vitest';
import {
  bindingFrom,
  bindingText,
  boundTo,
  DEFAULT_ALT_HOTKEYS,
  DEFAULT_HOTKEYS,
  matches,
  rebind,
  released,
} from './hotkeys';
import { usePrefs } from './prefs';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;
const defaults = { first: DEFAULT_HOTKEYS, second: DEFAULT_ALT_HOTKEYS };

describe('hotkeys (Preferences - Hotkeys)', () => {
  beforeEach(() => usePrefs.setState({ hotkeys: DEFAULT_HOTKEYS, hotkeysAlt: DEFAULT_ALT_HOTKEYS }));

  it('defaults to F2-F12 (no F6, no F8) and needs the exact modifier', () => {
    expect(boundTo(key('F2'))).toBe('confirm');
    expect(boundTo(key('F3'))).toBe('cancelSkip');
    expect(boundTo(key('F6'))).toBeNull();
    expect(boundTo(key('F8'))).toBeNull();
    expect(boundTo(key('F4', { ctrlKey: true }))).toBeNull();
  });

  it('every action answers to either of its two keys', () => {
    expect(matches('confirm', key(' '))).toBe(true);
    expect(matches('zoomPreview', key('q'))).toBe(true);
    expect(matches('zoomPreview', key('e', { altKey: true }))).toBe(true);
    expect(matches('pinPreview', key('p'))).toBe(true);
    expect(matches('flipPreview', key('f'))).toBe(true);
    expect(released('zoomPreview', key('Alt'))).toBe(true);
  });

  it('takes one key and one modifier, never Esc or a modifier alone; letters ignore case', () => {
    expect(bindingFrom(key('Escape'))).toBeNull();
    expect(bindingFrom(key(' '))).toEqual({ key: ' ', mod: null });
    expect(bindingText({ key: ' ', mod: null })).toBe('Space');
    expect(bindingFrom(key('Shift', { shiftKey: true }))).toBeNull();
    expect(bindingFrom(key('p', { altKey: true }))).toEqual({ key: 'P', mod: 'alt' });
    expect(bindingText({ key: 'P', mod: 'alt' })).toBe('Alt + P');
    expect(bindingText(null)).toBe('None');
  });

  it('a combination moves to its new action, leaving the old one without a key', () => {
    const next = rebind(defaults, 'nextTurn', 'second', { key: 'F2', mod: null });
    expect(next.second.nextTurn).toEqual({ key: 'F2', mod: null });
    expect(next.first.confirm).toBeNull();
    usePrefs.setState({ hotkeys: next.first, hotkeysAlt: next.second });
    expect(boundTo(key('F2'))).toBe('nextTurn');
    expect(boundTo(key('F4'))).toBe('nextTurn'); // its first key stays
  });

  it('the same key may do different things in the game and the deck editor', () => {
    const next = rebind(defaults, 'flipPreview', 'first', { key: 'F', mod: null });
    expect(next.first.editorFlipPreview).toEqual({ key: 'F', mod: null });
  });
});
