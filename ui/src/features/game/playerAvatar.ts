/**
 * The picture a player shows (PlayerPlate, the game's end): your own uploaded one from this browser, another
 * player's own when the server is hosted with Archmage (customImages), else their built-in avatar. Null: none, the
 * caller shows their initial or tint.
 */
import { useEffect, useState } from 'react';
import type { PlayerView } from '@/bridge/types';
import { avatarUrl, isAvatarId } from '@/components/mtg/avatars';
import { sharedAvatarUrl, useCustomImages } from '@/state/customImages';
import { usePrefs } from '@/state/prefs';

export function usePlayerAvatar(player: Pick<PlayerView, 'name' | 'userData'>, isMe: boolean): string | null {
  const chosen = usePrefs((s) => s.customAvatar);
  const own = useCustomImages((s) => (isMe ? s.avatar.find((p) => p.id === chosen)?.url : undefined));
  const shared = useLoadedPicture(isMe ? null : sharedAvatarUrl(player.name));
  const builtIn = player.userData?.avatarId;
  return own ?? shared ?? (isAvatarId(builtIn) ? avatarUrl(builtIn) : null);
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
