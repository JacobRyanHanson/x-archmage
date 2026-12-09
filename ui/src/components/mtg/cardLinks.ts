/** Card link plumbing (see CardLink.tsx): who shows a hovered card, and cards looked up by name. */
import { createContext } from 'react';
import { bridgeApi } from '@/bridge/client';
import type { CardView } from '@/bridge/types';

/** "LINK": a card link in text; "CARD" / "CARD_DUNGEON": a choice hint naming a card or a dungeon */
export type CardLinkKind = 'LINK' | 'CARD' | 'CARD_DUNGEON';

export interface CardLinkHost {
  /** a game object by id */
  find: (objectId: string) => CardView | null;
  /** shows a hovered card, or hides it (null) */
  show: (card: CardView | null) => void;
}

export const CardLinkContext = createContext<CardLinkHost | null>(null);

const named = new Map<string, Promise<CardView | null>>();

/** The card the bridge builds for a name, looked up once per name. */
export function namedCard(name: string, kind: CardLinkKind = 'LINK'): Promise<CardView | null> {
  const key = `${kind}|${name}`;
  let found = named.get(key);
  if (!found) {
    found = bridgeApi<CardView | null>('namedCardView', name, kind).catch(() => {
      named.delete(key);
      return null;
    });
    named.set(key, found);
  }
  return found;
}

/** XMage's CardUtil.urlEncode (Java's URLEncoder) */
export function urlDecode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}
