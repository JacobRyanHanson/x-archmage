import { avatarUrl, isAvatarId } from './avatars';
import { useEffect, useState } from 'react';
import { sharedAvatarUrl, useCustomImages } from '@/state/customImages';
import { usePrefs } from '@/state/prefs';

/**
 * The picture a player shows (PlayerPlate, the game's end, the lobby): your own uploaded one from this browser, another
 * player's own when the server is hosted with Archmage (customImages), else their built-in avatar (yours from your
 * preferences; the server doesn't tell the lobby anyone else's). Null: none, the caller shows its own stand-in.
 */
export function usePlayerAvatar(
  player: { name: string; userData?: { avatarId?: unknown } | null },
  isMe: boolean,
) {
  return useAvatar(player.name, isMe, player.userData?.avatarId);
}

export function useAvatar(name: string, isMe: boolean, builtIn?: unknown): string | null {
  const chosen = usePrefs((s) => s.customAvatar);
  const myBuiltIn = usePrefs((s) => (isMe ? s.userData?.avatarId : undefined));
  const own = useCustomImages((s) => (isMe ? s.avatar.find((p) => p.id === chosen)?.url : undefined));
  const shared = useLoadedPicture(isMe || !name ? null : sharedAvatarUrl(name));
  const id = builtIn ?? myBuiltIn;
  return own ?? shared ?? (isAvatarId(id) ? avatarUrl(id) : null);
}

/** `url` once it has loaded (null until then, and when it fails: a player without a shared picture) */
function useLoadedPicture(url: string | null): string | null {
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => setLoaded(url);
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [url]);
  return loaded === url ? loaded : null;
}
