import { beforeEach, describe, expect, it } from 'vitest';
import { bindingFrom, bindingText, boundTo, DEFAULT_HOTKEYS, rebind } from './hotkeys';
import { usePrefs } from './prefs';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

describe('hotkeys (Game - Hotkeys tab, KeyBindButton)', () => {
  beforeEach(() => usePrefs.setState({ hotkeys: DEFAULT_HOTKEYS }));

  it('defaults to F2-F12 (no F6, no F8) and needs the exact modifier', () => {
    expect(boundTo(key('F2'))).toBe('confirm');
    expect(boundTo(key('F3'))).toBe('cancelSkip');
    expect(boundTo(key('F6'))).toBeNull();
    expect(boundTo(key('F8'))).toBeNull();
    expect(boundTo(key('F4', { ctrlKey: true }))).toBeNull();
  });

  it('takes one key and one modifier, never Esc, Space or a modifier alone; letters ignore case', () => {
    expect(bindingFrom(key('Escape'))).toBeNull();
    expect(bindingFrom(key(' '))).toBeNull();
    expect(bindingFrom(key('Shift', { shiftKey: true }))).toBeNull();
    expect(bindingFrom(key('p', { altKey: true }))).toEqual({ key: 'P', mod: 'alt' });
    expect(bindingText({ key: 'P', mod: 'alt' })).toBe('Alt + P');
    expect(bindingText(null)).toBe('None');
  });

  it('a combination moves to its new action, leaving the old one without a key', () => {
    const next = rebind(DEFAULT_HOTKEYS, 'nextTurn', { key: 'F2', mod: null });
    expect(next.nextTurn).toEqual({ key: 'F2', mod: null });
    expect(next.confirm).toBeNull();
    usePrefs.setState({ hotkeys: next });
    expect(boundTo(key('F2'))).toBe('nextTurn');
    expect(boundTo(key('F4'))).toBeNull();
  });
});
