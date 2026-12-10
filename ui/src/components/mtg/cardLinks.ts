/** Card link plumbing (see CardLink.tsx): who shows a hovered card, and cards looked up by name. */
import { createContext } from 'react';
import { bridgeApi } from '@/bridge/client';
import type { CardView } from '@/bridge/types';

/** "LINK": a card link in text; "CARD" / "CARD_DUNGEON": a choice hint naming a card or a dungeon */
export type CardLinkKind = 'LINK' | 'CARD' | 'CARD_DUNGEON';

export interface CardLinkHost {
  /** a game object by id */
  find: (objectId: string) => CardView | null;
  /** shows a hovered card, or hides it (null); with an anchor, straight above it (as over a raised hand card) */
  show: (card: CardView | null, anchor?: Element | null) => void;
  /** a middle click: pins the card's preview open, or unpins it when it is the one pinned */
  pin: (card: CardView, anchor?: Element | null) => void;
}

export const CardLinkContext = createContext<CardLinkHost | null>(null);

/**
 * Links in here show their card straight above themselves (the prompt banner, at the screen's foot), or above the
 * element given (the banner's question: over its whole block, not over the line below a name).
 */
export const CardLinksAbove = createContext<boolean | { current: HTMLElement | null }>(false);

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
