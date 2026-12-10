/**
 * The pointed-at card large (the deck editor's and the draft's preview), with its text below as the match's inspector
 * shows it beside the card: name and cost, type line, rules with the glossary's terms, and its numbers. A term's
 * explanation opens below.
 *
 * A card with another side (a transforming, modal double-faced or meld card, or a flip card upside down) can be
 * flipped over to it: the button on the preview, or the deck's right-click menu. Only the preview turns over.
 */
import { FlipHorizontal2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { cards } from '@/bridge/client';
import type { CardView } from '@/bridge/types';
import { CARD_SHAPE } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { KEYWORDS } from '@/components/mtg/glossary';
import { ManaCost, RichText, Term } from '@/components/mtg/RichText';
import { TermHintContext, type TermHint } from '@/components/mtg/termHint';
import { titleCase, useSubTypeName } from '@/components/mtg/typeLine';
import { cx } from '@/components/ui/classes';
import { Tooltip } from '@/components/ui/primitives';
import { KeyHint } from '@/components/ui/KeyHint';
import { FLIP_PILL } from '@/components/mtg/faces';
import { matches, shortcutOf, useHotkeysShown } from '@/state/hotkeys';
import { isTypingTarget } from '@/components/ui/dom';
import { lookupPrinting, setNumberKey, type CatalogCard } from '@/state/catalog';
import { otherSideOf, usePreviewSide } from './previewSide';

/** the other face of a printing as the engine builds it (CardService#getOtherFace), fetched once per printing */
const otherFaces = new Map<string, Promise<CardView | null>>();
function useOtherFace(set: string, number: string, enabled: boolean): CardView | null | undefined {
  const key = setNumberKey(set, number);
  const [face, setFace] = useState<{ key: string; view: CardView | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let request = otherFaces.get(key);
    if (!request) {
      request = cards<CardView | null>('getOtherFace', set, number).catch(() => {
        otherFaces.delete(key); // try again next time
        return null;
      });
      otherFaces.set(key, request);
    }
    void request.then((view) => live && setFace({ key, view }));
    return () => {
      live = false;
    };
  }, [key, set, number, enabled]);
  return face?.key === key ? face.view : undefined;
}

/** a game CardView as the catalog spells a card, for CardDetails (printed type names, joined cost) */
function useAsCatalogCard(
  view: CardView | null | undefined,
  printing: CatalogCard | undefined,
): CatalogCard | null {
  const subTypeName = useSubTypeName();
  if (!view || !printing) return null;
  return {
    ...printing,
    name: view.displayName || view.name,
    manaCost: (view.manaCostLeftStr ?? []).join(''),
    types: (view.cardTypes ?? []).map(titleCase),
    supertypes: (view.superTypes ?? []).map(titleCase),
    subtypes: (view.subTypes ?? []).map(subTypeName),
    rules: view.rules ?? [],
    power: view.power || null,
    toughness: view.toughness || null,
    loyalty: view.startingLoyalty || view.loyalty || null,
    defense: view.startingDefense || view.defense || null,
    otherSide: printing.name,
  };
}

/** the card large with its text, or (no card) a card-shaped placeholder saying `emptyText` */
export function CardPreview({
  view,
  emptyText,
  displayWidth,
}: {
  view: CardView | null;
  emptyText: string;
  displayWidth: number;
}) {
  if (!view) {
    return (
      <div
        className={cx(
          CARD_SHAPE,
          'flex w-full items-center justify-center border border-dashed border-line px-6 text-center text-xs text-fg-muted',
        )}
      >
        {emptyText}
      </div>
    );
  }
  return (
    <Preview
      key={setNumberKey(view.expansionSetCode, view.cardNumber)}
      view={view}
      displayWidth={displayWidth}
    />
  );
}

function Preview({ view, displayWidth }: { view: CardView; displayWidth: number }) {
  const printing = lookupPrinting(view.expansionSetCode, view.cardNumber);
  const key = setNumberKey(view.expansionSetCode, view.cardNumber);
  const otherName = otherSideOf(printing);
  const turned = usePreviewSide((s) => s.turned === key) && !!otherName;
  // the flip key (F, Preferences → Hotkeys) turns the card shown over, unless you are typing (the search box)
  useEffect(() => {
    if (!otherName) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.repeat || !matches('editorFlipPreview', e)) return;
      e.preventDefault();
      usePreviewSide.getState().toggle(key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [otherName, key]);
  const upsideDown = printing?.layout === 'flip';
  const other = useOtherFace(view.expansionSetCode, view.cardNumber, turned && !upsideDown);
  // until the engine's face arrives (or when it has none), the other side's art by name: the same printing's face
  const byName = useMemo(
    () => (otherName ? { ...view, name: otherName, displayName: otherName, imageFileName: '' } : view),
    [view, otherName],
  );
  const shown = !turned ? view : upsideDown ? view : (other ?? byName);
  const otherDetails = useAsCatalogCard(turned && !upsideDown ? other : null, printing);
  const details = !printing
    ? null
    : !turned
      ? printing
      : upsideDown
        ? { ...printing, name: otherName ?? printing.name, otherSide: printing.name }
        : (otherDetails ?? {
            ...printing,
            name: otherName ?? printing.name,
            rules: [],
            otherSide: printing.name,
          });
  const label = turned ? `Flip back to ${printing?.name ?? 'the front'}` : `Flip to ${otherName}`;
  useHotkeysShown(); // the keys shown follow Preferences
  const flipKey = shortcutOf('editorFlipPreview');
  // under the text and any term's hint, by the card's side, as in the game's preview
  const flip = otherName ? (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={turned}
        onClick={() => usePreviewSide.getState().toggle(key)}
        className={cx(FLIP_PILL, 'group self-start transition-colors hover:bg-accent hover:text-on-accent')}
      >
        <FlipHorizontal2 className="size-4" />
        Flip
        {flipKey ? <KeyHint keyName={flipKey} onGold="hover" /> : null}
      </button>
    </Tooltip>
  ) : null;
  return (
    <div>
      <CardImage
        card={shown}
        displayWidth={displayWidth}
        // the card you point at or chose: ahead of every result still loading
        priority="high"
        shaped
        className="w-full shadow-card transition-[rotate] duration-300"
        style={{ rotate: turned && upsideDown ? '180deg' : undefined }}
      />
      {details ? (
        <CardDetails card={details} after={flip} />
      ) : (
        <div className="mt-2 flex flex-col gap-2 text-xs text-fg-muted">
          {view.expansionSetCode} #{view.cardNumber}
          {flip}
        </div>
      )}
    </div>
  );
}

const panel = 'rounded-lg bg-bg-2/60 p-3 shadow-[inset_0_0_0_1px_var(--color-line)]';

/** the card's text panel; `after` (the Flip button) goes under it and under a term's hint */
export function CardDetails({ card, after }: { card: CatalogCard; after?: ReactNode }) {
  const [hint, setHint] = useState<TermHint | null>(null);
  const typeLine = [...card.supertypes, ...card.types].join(' ');
  const facts: { label: string; value: string; term: string; help: string }[] = [];
  // the catalog gives a non-creature 0/0
  const hasPT =
    card.types.includes('Creature') ||
    (!!(card.power || card.toughness) && `${card.power}/${card.toughness}` !== '0/0');
  if (hasPT)
    facts.push({
      label: 'P/T',
      value: `${card.power ?? ''}/${card.toughness ?? ''}`,
      term: 'Power / Toughness',
      help: 'Power is the combat damage it deals; toughness is how much damage destroys it.',
    });
  if (card.loyalty)
    facts.push({ label: 'Loyalty', value: card.loyalty, term: 'Loyalty', help: KEYWORDS.loyalty ?? '' });
  if (card.defense)
    facts.push({
      label: 'Defense',
      value: card.defense,
      term: 'Defense',
      help: 'A battle is defeated when its last defense counter is removed.',
    });
  return (
    <TermHintContext.Provider value={setHint}>
      <div className="mt-3 flex flex-col gap-2">
        <div className={panel}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display text-[15px] leading-tight font-semibold text-fg">{card.name}</h3>
            {card.manaCost ? <ManaCost cost={card.manaCost} size="sm" className="mt-0.5 shrink-0" /> : null}
          </div>
          {typeLine ? (
            <p className="mt-1 text-xs text-fg-2">
              {typeLine}
              {card.subtypes.length ? ` — ${card.subtypes.join(' ')}` : ''}
            </p>
          ) : null}
          {card.rules.length ? (
            <div className="mt-2.5 flex flex-col gap-1.5 border-t border-line pt-2.5 text-[12.5px] leading-snug text-fg">
              {card.rules.map((rule, i) => (
                <p key={i}>
                  <RichText text={rule} self={card.name} glossary />
                </p>
              ))}
            </div>
          ) : null}
          {facts.length ? (
            <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t border-line pt-2.5 text-xs">
              {facts.map((fact) => (
                <div key={fact.label} className="contents">
                  <dt className="text-fg-muted">{fact.label}</dt>
                  <dd className="tabular text-fg-2">
                    <Term title={fact.term} help={fact.help}>
                      {fact.value}
                    </Term>
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p className="mt-2.5 text-[11px] text-fg-muted">
            {card.otherSide ? `Other side: ${card.otherSide} · ` : ''}
            {card.set} #{card.number}
          </p>
        </div>
        <AnimatePresence>
          {hint ? (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{ duration: 0.14, ease: [0.05, 0.7, 0.1, 1] }}
              className={panel}
            >
              <h4 className="font-display text-[14px] leading-tight font-semibold text-fg capitalize">
                {hint.term}
              </h4>
              <p className="mt-1.5 text-[12.5px] leading-snug text-fg-2">
                <RichText text={hint.help} />
              </p>
            </motion.div>
          ) : null}
        </AnimatePresence>
        {after}
      </div>
    </TermHintContext.Provider>
  );
}
