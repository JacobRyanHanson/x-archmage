import type { CardView, SimpleCardView } from '@/bridge/types';
import { lookupPrinting, setNumberKey } from '@/state/catalog';
import { colorFlags } from './manaColors';

/** SimpleCardView carries only set + number; the old client completed it from the local card DB (convertSimple). */
export function cardFromSimple(card: SimpleCardView): CardView {
  const printing = lookupPrinting(card.expansionSetCode, card.cardNumber);
  return {
    ...(card as unknown as CardView),
    name: printing?.name ?? '',
    displayName: printing?.name ?? '',
    imageFileName: '',
    imageNumber: 0,
    rules: printing?.rules ?? [],
    manaCostLeftStr: printing ? [printing.manaCost] : [],
    // the catalog spells types as printed ("Creature"); CardView carries the enum names ("CREATURE")
    cardTypes: (printing?.types ?? []).map((t) => t.toUpperCase()) as CardView['cardTypes'],
    power: printing?.power ?? '',
    toughness: printing?.toughness ?? '',
    // only the fallback's frame tint reads it
    color: colorFlags(printing?.colors ?? '') as CardView['color'],
  };
}

const printings = new Map<string, CardView>();

/**
 * A printing (set + number) as a card to draw, made once per printing: the same object on every render, so memoised
 * card images stay put. One made before the catalog knew the printing is made again once it does.
 */
export function cardFromPrinting(set: string, number: string): CardView {
  const key = setNumberKey(set, number);
  let view = printings.get(key);
  if (!view || !view.name) {
    view = cardFromSimple({ id: key, expansionSetCode: set, cardNumber: number } as SimpleCardView);
    printings.set(key, view);
  }
  return view;
}
