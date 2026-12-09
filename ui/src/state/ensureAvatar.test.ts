import { beforeEach, describe, expect, it } from 'vitest';
import { AVATAR_IDS } from '@/components/mtg/avatars';
import { ensureAvatar, usePrefs } from './prefs';

describe('ensureAvatar', () => {
  beforeEach(() => usePrefs.setState({ userData: null }));

  it('gives a new player a random built-in avatar', () => {
    ensureAvatar();
    expect(AVATAR_IDS).toContain(usePrefs.getState().userData?.avatarId);
  });

  it('keeps a chosen one and replaces one outside the built-in range', () => {
    usePrefs.setState({ userData: { avatarId: 17, other: true } });
    ensureAvatar();
    expect(usePrefs.getState().userData).toEqual({ avatarId: 17, other: true });

    usePrefs.setState({ userData: { avatarId: 51 } });
    ensureAvatar();
    expect(AVATAR_IDS).toContain(usePrefs.getState().userData?.avatarId);
  });
});
