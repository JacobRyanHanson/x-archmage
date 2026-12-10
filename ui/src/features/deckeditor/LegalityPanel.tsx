/**
 * The legality panel (DeckLegalityPanel / LegalityLabel, docs/spec/client-behavior.md §5.7): one label per format,
 * the EDH power level and commander brackets 1-5. Pointing at a label explains it; clicking it selects the cards
 * behind it in the deck and the sideboard.
 */
import clsx from 'clsx';
import { AlertTriangle, Check, CircleHelp, Gauge, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { RichText } from '@/components/mtg/RichText';
import { Button, SectionTitle, Spinner, Tooltip } from '@/components/ui/primitives';
import { hideLegality, useLegality, type LegalityLabel, type LegalityState } from './legality';

const STYLE: Record<LegalityState, string> = {
  legal: 'bg-success/12 text-success shadow-[inset_0_0_0_1px_rgb(76_195_138/0.35)]',
  partly: 'bg-warning/12 text-warning shadow-[inset_0_0_0_1px_rgb(242_153_74/0.35)]',
  illegal: 'bg-danger/12 text-danger shadow-[inset_0_0_0_1px_rgb(242_109_109/0.35)]',
  unknown: 'bg-bg-3 text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line)]',
  info: 'bg-info/12 text-info shadow-[inset_0_0_0_1px_rgb(90_168_240/0.35)]',
  pending: 'bg-bg-3 text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line)]',
};

/** the state as a shape too, so colour is never the only signal */
const ICON: Record<LegalityState, ReactNode> = {
  legal: <Check className="size-3 shrink-0" aria-hidden />,
  partly: <AlertTriangle className="size-3 shrink-0" aria-hidden />,
  illegal: <X className="size-3 shrink-0" aria-hidden />,
  unknown: <CircleHelp className="size-3 shrink-0" aria-hidden />,
  info: <Gauge className="size-3 shrink-0" aria-hidden />,
  pending: <Spinner className="size-3 shrink-0" />,
};

const STATE_TEXT: Record<LegalityState, string> = {
  legal: 'legal',
  partly: 'partly legal',
  illegal: 'not legal',
  unknown: 'unknown',
  info: '',
  pending: 'still checking',
};

export function LegalityPanel({
  editorId,
  onSelectCards,
}: {
  editorId: string;
  onSelectCards: (names: string[]) => void;
}) {
  const legality = useLegality((s) => s.byEditor[editorId]);
  if (!legality) return null;
  const labels = legality.labels ?? [];
  const formats = labels.filter((l) => l.kind === 'format');
  const power = labels.find((l) => l.kind === 'power');
  const brackets = labels.filter((l) => l.kind === 'bracket');
  return (
    <section aria-label="Legality" className="flex shrink-0 flex-col gap-2 border-t border-line p-4 pt-3">
      <header className="flex items-center gap-2">
        <SectionTitle as="h2">Legality</SectionTitle>
        {legality.status === 'loading' || legality.checking ? <Spinner className="size-3" /> : null}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => hideLegality(editorId)}>
          Hide
        </Button>
      </header>
      {legality.status === 'error' ? (
        <p className="text-xs text-danger">The deck could not be checked: {legality.error}</p>
      ) : null}
      {!legality.labels && legality.status === 'loading' ? (
        <p className="text-xs text-fg-muted">Checking the deck…</p>
      ) : null}
      <div
        className={clsx(
          'flex flex-col gap-1.5 transition-opacity',
          legality.status === 'loading' && 'opacity-60',
        )}
      >
        <div className="grid grid-cols-3 gap-1">
          {formats.map((l) => (
            <Label key={l.name} label={l} onSelect={onSelectCards} />
          ))}
        </div>
        {power ? <Label label={power} onSelect={onSelectCards} /> : null}
        <div className="flex gap-1">
          {brackets.map((l) => (
            <Label key={l.name} label={l} onSelect={onSelectCards} compact />
          ))}
        </div>
      </div>
    </section>
  );
}

function Label({
  label,
  onSelect,
  compact = false,
}: {
  label: LegalityLabel;
  onSelect: (names: string[]) => void;
  /** five to a row (the brackets) */
  compact?: boolean;
}) {
  const stateText = STATE_TEXT[label.state];
  return (
    <Tooltip title={label.title} content={<Explain label={label} />} side="left" wide>
      <button
        type="button"
        onClick={() => onSelect(label.cards)}
        aria-label={stateText ? `${label.title}: ${stateText}` : label.name}
        className={clsx(
          'flex h-6 min-w-0 grow items-center justify-center rounded-sm text-[10.5px] font-semibold whitespace-nowrap transition-[filter] hover:brightness-125',
          compact ? 'gap-0.5 px-1' : 'gap-0.5 px-0.5',
          STYLE[label.state],
        )}
      >
        {ICON[label.state]}
        <span className="truncate">{label.name}</span>
      </button>
    </Tooltip>
  );
}

/** the old labels' tooltips, as plain content */
function Explain({ label }: { label: LegalityLabel }) {
  if (label.kind === 'power') {
    const more = label.cards.length - (label.hints?.length ?? 0);
    return (
      <div className="flex flex-col gap-1.5">
        <p>
          EDH Power Level: <span className="font-semibold text-warning">{label.level}</span>
        </p>
        <p>
          Found <span className="font-semibold">{label.cards.length}</span> cards with power levels
        </p>
        {label.hints?.length ? (
          <ul className="flex flex-col gap-0.5 pl-3 text-[11.5px] [list-style:disc]">
            {label.hints.map((hint) => (
              <li key={hint}>
                <RichText text={hint} />
              </li>
            ))}
            {more > 0 ? <li>and {more} more cards</li> : null}
          </ul>
        ) : null}
      </div>
    );
  }
  if (label.kind === 'bracket') {
    const bad = label.state !== 'legal';
    return (
      <div className="flex flex-col gap-1.5">
        <p className="font-semibold">
          Deck is <span className={bad ? 'text-danger' : 'text-success'}>{bad ? 'BAD' : 'GOOD'}</span> for{' '}
          {label.title}
        </p>
        {label.groups?.map((g) => (
          <div key={g.name}>
            <p className="font-semibold">
              {g.name}{' '}
              <span className={g.max != null && g.count > g.max ? 'text-danger' : 'text-fg-muted'}>
                ({g.count} of {g.max ?? 'any'})
              </span>
            </p>
            <ul className="pl-3 text-[11.5px] [list-style:disc]">
              {g.cards.length ? g.cards.map((c, i) => <li key={`${c}${i}`}>{c}</li>) : <li>No cards</li>}
            </ul>
          </div>
        ))}
      </div>
    );
  }
  if (label.state === 'pending')
    return <p>Still checking this format (it takes a moment longer than the others)…</p>;
  if (label.state === 'unknown') {
    return (
      <p>
        <span className="font-semibold">Deck could not be validated!</span>
        {label.failure ? ` The following error occurred while validating this deck: ${label.failure}` : null}
      </p>
    );
  }
  if (label.state === 'legal') {
    return (
      <p>
        Deck is <span className="font-semibold text-success">VALID</span>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p>
        Deck is{' '}
        {label.state === 'partly' ? (
          <span className="font-semibold text-warning">PARTLY VALID</span>
        ) : (
          <span className="font-semibold text-danger">INVALID</span>
        )}
      </p>
      <p className="underline">The following problems have been found:</p>
      <table className="w-full text-[11.5px]">
        <tbody>
          {label.errors?.map((e, i) => (
            <tr key={i} className="align-top">
              <td className="pr-2 font-semibold break-words">
                <RichText text={e.group} />
              </td>
              <td className="break-words">
                <RichText text={e.message} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
