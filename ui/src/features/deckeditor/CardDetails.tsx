/**
 * The pointed-at card large (the deck editor's and the draft's preview), with its text below as the match's inspector
 * shows it beside the card: name and cost, type line, rules with the glossary's terms, and its numbers. A term's
 * explanation opens below.
 */
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { CardView } from '@/bridge/types';
import { CARD_SHAPE } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { KEYWORDS } from '@/components/mtg/glossary';
import { ManaCost, RichText, Term, TermHintContext, type TermHint } from '@/components/mtg/RichText';
import { cx } from '@/components/ui/primitives';
import { lookupPrinting, type CatalogCard } from '@/state/catalog';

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
  const printing = lookupPrinting(view.expansionSetCode, view.cardNumber);
  return (
    <div>
      <CardImage card={view} displayWidth={displayWidth} shaped className="w-full shadow-card" />
      {printing ? (
        <CardDetails card={printing} />
      ) : (
        <div className="mt-2 text-xs text-fg-muted">
          {view.expansionSetCode} #{view.cardNumber}
        </div>
      )}
    </div>
  );
}

const panel = 'rounded-lg bg-bg-2/60 p-3 shadow-[inset_0_0_0_1px_var(--color-line)]';

export function CardDetails({ card }: { card: CatalogCard }) {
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
      </div>
    </TermHintContext.Provider>
  );
}
