import { create } from 'zustand';
import type { CardView, GameView } from '@/bridge/types';
import { plainText } from '@/components/mtg/markup';
import type { GameDialog } from '@/state/games';
import { splitMessage } from './dialogText';
import { CHOOSE_OPTION_CANCEL_ID, CHOOSE_OPTION_DONE_ID, cardsOf, findCard } from './model';

/** "Choose mode (selected 1 of 2, min 2)": a modal spell's modes, one at a time, with how many are chosen so far */
export const MODES = /^Choose mode \(selected (\d+) of (\d+)(?:, min (\d+))?/;

/** a mode as the server numbered it in the list ("2. Target player discards a card") */
export interface ModePick {
  number: number | null;
  text: string;
}

/** the modes this client chose for the spell being cast, for the next mode choice to show (the server doesn't) */
export const useModePicks = create<{ picks: { of: string | null; modes: ModePick[] } | null }>(() => ({
  picks: null,
}));

/**
 * An ability or mode option as the server writes it, "2. (selected 1x) Draw a card": its number (the key that picks it),
 * how often it is chosen so far (a mode that may be chosen again), and its own text.
 */
export function parseOption(raw: string): { number: number | null; times: number | undefined; text: string } {
  const n = /^(\d+)\.\s*/.exec(raw);
  const rest = n ? raw.slice(n[0].length) : raw;
  const t = /^\(selected (\d+)x\)\s*/.exec(rest);
  return {
    number: n ? Number(n[1]) : null,
    times: t ? Number(t[1]) : undefined,
    text: t ? rest.slice(t[0].length) : rest,
  };
}

type Picks = ReturnType<typeof useModePicks.getState>['picks'];

/** the modes already chosen for the spell `about` (the server leaves them out of the list): our own last clicks */
export function chosenModes(picks: Picks, selected: number, about: string | null): ModePick[] {
  return selected > 0 && picks?.of === about ? picks.modes.slice(-selected) : [];
}

/** a mode chosen for the spell `about` (`selected` chosen before it), or none (the spell cancelled) */
export function notePick(selected: number, about: string | null, mode: ModePick | null): void {
  const chosen = chosenModes(useModePicks.getState().picks, selected, about);
  useModePicks.setState({ picks: mode ? { of: about, modes: [...chosen, mode] } : null });
}

/**
 * A modal spell asking for a mode when only one is left to choose and there is no Done to stop at (Cancel the only
 * other answer): that mode, to choose without asking.
 */
export function loneMode(
  dialog: GameDialog | null,
): { id: string; mode: ModePick; selected: number; about: string | null } | null {
  if (dialog?.kind !== 'ability') return null;
  const [title, about] = splitMessage(dialog.message ?? '');
  const modes = MODES.exec(title);
  if (!modes || dialog.choices.some(([id]) => id === CHOOSE_OPTION_DONE_ID)) return null;
  const options = dialog.choices.filter(([id]) => id !== CHOOSE_OPTION_CANCEL_ID);
  if (options.length !== 1) return null;
  const [id, text] = options[0]!;
  const { number, text: modeText } = parseOption(text);
  return { id, mode: { number, text: modeText }, selected: Number(modes[1]), about };
}

/**
 * The card a mode choice is for: the server names it in the question with its object id (the spell on the stack, the
 * permanent whose ability it is); by name where that isn't in the view.
 */
export function modeSource(game: GameView | null | undefined, message: string): CardView | null {
  if (!game) return null;
  const id = /object_id=(['"])([^'"]+)\1/.exec(message)?.[2];
  const byId = id ? findCard(game, id) : null;
  if (byId) return byId;
  const name = plainText(splitMessage(message)[1] ?? '').trim();
  if (!name) return null;
  const places = [
    ...cardsOf(game.stack).reverse(),
    ...cardsOf(game.myHand),
    ...(game.players ?? []).flatMap((p) => cardsOf(p.battlefield)),
  ];
  return places.find((c) => c.name === name || c.displayName === name) ?? null;
}

/** the modes a modal card lists ("• Draw a card."), in its order, from its rules text */
export function cardModes(card: CardView | null): string[] {
  return (
    (card?.rules ?? [])
      .flatMap((rule) => rule.split(/<br\s*\/?>/i))
      .map((line) => line.trim())
      .filter((line) => /^(&bull;?|•)/.test(line))
      .map((line) => line.replace(/^(&bull;?|•)\s*/, '').replaceAll('{this}', card!.name))
      // as the server words a mode in the choice: without the card's closing full stop
      .map((line) => line.replace(/\.$/, ''))
  );
}

const sameText = (text: string) =>
  plainText(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * The card's modes against the ones the server listed (offered or chosen, `listed` by text): where each listed one
 * stands on the card, and the card's other modes — the ones that can't be chosen now (no legal target, chosen
 * already). Null when a listed mode isn't on the card (the card's text isn't the modes asked about).
 */
export function placeModes(
  modes: string[],
  listed: string[],
): { order: number[]; others: { index: number; text: string }[] } | null {
  if (!modes.length) return null;
  const keys = modes.map(sameText);
  const taken = new Set<number>();
  const order: number[] = [];
  for (const text of listed) {
    const key = sameText(text);
    const at = keys.findIndex((k, i) => !taken.has(i) && k === key);
    if (at < 0) return null;
    taken.add(at);
    order.push(at);
  }
  const others = modes.flatMap((text, index) => (taken.has(index) ? [] : [{ index, text }]));
  return { order, others };
}

/** words that end what a mode targets ("target artifact" | "you control"…): its verbs and joins */
const TARGET_ENDS = new Set(
  "to gets get gains gain deals loses lose discards reveals and or until can't with puts put sacrifices mills draws becomes phases is are has have fights blocks attacks returns into onto on of at".split(
    ' ',
  ),
);

/**
 * Why the server left a mode out of the choice, as far as the card's text tells: the card's own limit on choosing it
 * again, or nothing for it to target ("There's no artifact to target."). Never empty: a mode left out for a reason
 * the text doesn't give says so plainly.
 */
export function unavailableReason(mode: string, cardText: string[]): string {
  const rules = plainText(cardText.join(' ')).toLowerCase();
  if (/hasn't been chosen|haven't chosen/.test(rules))
    return 'The card lets each mode be chosen only once, and this one has been chosen already.';
  const text = plainText(mode);
  const words = text.split(/\s+/);
  const at = words.findIndex((w) => /^target$/i.test(w));
  if (at >= 0) {
    if (/^any$/i.test(words[at - 1] ?? '')) return 'There is nothing it can target right now.';
    const what: string[] = [];
    for (const word of words.slice(at + 1, at + 8)) {
      const bare = word.replace(/[.,;:]$/, '');
      if (TARGET_ENDS.has(bare.toLowerCase())) break;
      what.push(bare === 'from' ? 'in' : bare);
      if (bare !== word) break;
    }
    if (what.length) return `There's no ${what.join(' ')} it can target right now.`;
    return 'There is nothing it can target right now.';
  }
  return "The game doesn't offer it right now (its card limits when it can be chosen).";
}
