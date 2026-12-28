/**
 * The deck editor's dialogs: Add Land (§5.8), Save to the deck library, Export and Load (§5.6), import from the
 * clipboard, and the deck generator (§5.9).
 */
import clsx from 'clsx';
import { Copy, Download, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { bridgeApi, cards, errorMessage } from '@/bridge/client';
import type { DeckCardLists } from '@/bridge/types';
import { ManaCost } from '@/components/mtg/RichText';
import { downloadText } from '@/components/ui/download';
import {
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Segmented,
  Select,
  Switch,
  Tooltip,
} from '@/components/ui/primitives';
import { clampInput } from '@/features/lobby/tableSettings';
import { refreshDecks, useDeckLibrary } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { DECK_GENERATOR_DEFAULTS, usePrefs, type DeckGeneratorPrefs } from '@/state/prefs';
import {
  CMC_CHOICES,
  COLOR_CHOICES,
  colorSymbols,
  DECK_SIZES,
  generatorOptions,
  rebalance,
  type Ratio,
} from './deckGenerator';
import { ALL_SETS, useFormats } from './formats';
import { SetPicker } from './SetPicker';

/* ------------------------------------------------------------------ Add Land */

const BASICS = [
  { name: 'Forest', symbol: '{G}' },
  { name: 'Island', symbol: '{U}' },
  { name: 'Mountain', symbol: '{R}' },
  { name: 'Plains', symbol: '{W}' },
  { name: 'Swamp', symbol: '{B}' },
] as const;
type Basic = (typeof BASICS)[number]['name'];
const NONE: Record<Basic, number> = { Forest: 0, Island: 0, Mountain: 0, Plains: 0, Swamp: 0 };

export function AddLandDialog({
  deck,
  freeMode,
  onAdd,
  onClose,
}: {
  deck: DeckCardLists;
  freeMode: boolean;
  onAdd: (cards: { cardName: string; setCode: string; cardNumber: string }[]) => void;
  onClose: () => void;
}) {
  const [sets, setSets] = useState<string[] | null>(null);
  const [set, setSet] = useState<string>('');
  const [counts, setCounts] = useState(NONE);
  const [deckSize, setDeckSize] = useState(40);
  const [fullArt, setFullArt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    bridgeApi<{ sets: string[]; defaultSet: string }>('addLandOptions', deck, freeMode)
      .then((o) => {
        setSets(o.sets);
        setSet(o.defaultSet);
      })
      .catch((e: unknown) => setError(errorMessage(e)));
    // the dialog reads the deck as it was when opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const suggest = async () => {
    // plains, islands, swamps, mountains, forests
    const [w, u, b, r, g] = await bridgeApi<number[]>('suggestLands', deckSize, deck);
    setCounts({ Plains: w ?? 0, Island: u ?? 0, Swamp: b ?? 0, Mountain: r ?? 0, Forest: g ?? 0 });
  };
  const add = async () => {
    setBusy(true);
    try {
      const result = await bridgeApi<{
        cards: { cardName: string; setCode: string; cardNumber: string }[];
        messages: string[];
      }>('pickLands', set, counts, fullArt, freeMode);
      for (const message of result.messages) useApp.getState().showMessage('Add land', message);
      onAdd(result.cards);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title="Add land"
      width="sm"
      footer={
        <>
          <Button
            variant="primary"

            disabled={!sets || busy || !total}
            disabledReason={
              !sets
                ? 'Loading the land sets…'
                : busy
                  ? 'Adding the lands…'
                  : 'Choose how many of each land first'
            }
            onClick={() => void add()}
          >
            Add {total || ''} land{total === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Set">
          <Select
            value={set || undefined}
            onChange={setSet}
            options={(sets ?? []).map((s) => ({ value: s, label: s }))}
            placeholder={sets ? 'Choose a set' : 'Loading sets…'}
            ariaLabel="Land set"
          />
        </Field>
        <div className="grid grid-cols-5 gap-2">
          {BASICS.map((basic) => (
            <label key={basic.name} className="flex flex-col items-center gap-1.5 text-xs text-fg-2">
              <ManaCost cost={basic.symbol} size="md" />
              {basic.name}
              <Input
                type="number"
                min={0}
                value={counts[basic.name]}
                onChange={(e) =>
                  setCounts((c) => ({
                    ...c,
                    [basic.name]: clampInput(e.target.value, 0, Infinity, Math.floor),
                  }))
                }
                className="text-center"
                aria-label={`${basic.name}s`}
              />
            </label>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Field label="Deck size" className="w-28">
            <Input
              type="number"
              min={0}
              value={deckSize}
              onChange={(e) => setDeckSize(clampInput(e.target.value, 0, Infinity, Math.floor))}
            />
          </Field>
          <Button onClick={() => void suggest()} disabled={!sets} disabledReason="Loading the land sets…">
            Suggest lands
          </Button>
        </div>
        <Field label="Only full art lands" inline>
          <Switch checked={fullArt} onChange={setFullArt} ariaLabel="Only full art lands" />
        </Field>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Save */

/** Save: a .dck in the deck library, named after the deck; overwriting asks first */
export function SaveDeckDialog({
  name: initial,
  deck,
  onSaved,
  onClose,
}: {
  name: string;
  deck: DeckCardLists;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const [library] = useDeckLibrary();
  const [name, setName] = useState(initial || 'deck');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = /\.dck$/i.test(name) ? name : `${name}.dck`;
  const exists = (library ?? []).some((p) => p.toLowerCase() === path.toLowerCase());
  const save = async () => {
    try {
      const deckName =
        name
          .replace(/\.dck$/i, '')
          .split(/[\\/]/)
          .at(-1) ?? name;
      await bridgeApi('saveDeck', path, { ...deck, name: deckName });
      void refreshDecks();
      onSaved(deckName);
      onClose();
    } catch (e) {
      setError(`${errorMessage(e)} Try ensuring that the selected directory is writable.`);
    }
  };
  return (
    <>
      <Dialog
        open={!confirm}
        onOpenChange={(open) => (open ? undefined : onClose())}
        title="Save deck"
        width="sm"
        footer={
          <>
            <Button
              variant="primary"
              disabled={!name.trim()}
              disabledReason="Enter a file name first"
              onClick={() => (exists ? setConfirm(true) : void save())}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <Field label="File name in your deck library">
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <p className="text-xs text-fg-muted">Saved as {path}, in XMage's deck format.</p>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Overwrite deck?"
        body={`${path} already exists in your deck library. Replace it?`}
        cancel="No"
        action="Overwrite"
        onConfirm={save}
      />
    </>
  );
}

/* ------------------------------------------------------------------ Export */

interface DeckFormat {
  id: string;
  extension: string;
  description: string;
}

/** Export: any of the engine's formats, to a file or the clipboard (no layout) */
export function ExportDeckDialog({ deck, onClose }: { deck: DeckCardLists; onClose: () => void }) {
  const [formats, setFormats] = useState<DeckFormat[] | null>(null);
  const [format, setFormat] = useState<string>('');
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void cards<DeckFormat[]>('getDeckFormats').then((list) => {
      setFormats(list);
      setFormat(list[0]?.id ?? ''); // XMAGE, XMage's own .dck
    });
  }, []);
  useEffect(() => {
    if (!format) return;
    void cards<{ content: string }>('exportDeck', format, deck).then((r) => setText(r.content));
  }, [format, deck]);
  const ext = formats?.find((f) => f.id === format)?.extension ?? 'dck';
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title="Export deck"
      width="lg"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            disabled={!text}
            disabledReason="Preparing the deck's text…"
            onClick={() =>
              void navigator.clipboard.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            <Copy className="size-3.5" /> {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            variant="primary"
            disabled={!text}
            disabledReason="Preparing the deck's text…"
            onClick={() => downloadText(`${deck.name || 'deck'}.${ext}`, text)}
          >
            <Download className="size-3.5" /> Save file
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Format">
          <Select
            value={format || undefined}
            onChange={setFormat}
            options={(formats ?? []).map((f) => ({ value: f.id, label: f.description }))}
            placeholder="Loading formats…"
            ariaLabel="Format"
          />
        </Field>
        <pre className="max-h-80 min-h-40 overflow-auto rounded-md bg-bg-0/60 p-3 font-mono text-xs text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)] select-text">
          {text}
        </pre>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Load */

/** Load: a deck from the library; the engine's importer reads it (unknown cards are skipped, as before) */
export function LoadDeckDialog({
  onLoad,
  onClose,
}: {
  onLoad: (deck: DeckCardLists) => void;
  onClose: () => void;
}) {
  const [library] = useDeckLibrary();
  const [query, setQuery] = useState('');
  const shown = (library ?? []).filter((p) => p.toLowerCase().includes(query.toLowerCase()));
  const load = async (path: string) => {
    try {
      const result = await bridgeApi<{ deck: DeckCardLists | null; errors?: string }>('loadDeck', path);
      if (result.errors) useApp.getState().showMessage('Load deck', result.errors);
      if (result.deck) onLoad(result.deck);
      onClose();
    } catch (e) {
      useApp.getState().showMessage('Load deck', errorMessage(e));
    }
  };
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())} title="Load deck" width="md">
      <div className="flex flex-col gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a deck" autoFocus />
        <ul className="max-h-80 overflow-y-auto">
          {library == null ? <li className="py-3 text-sm text-fg-muted">Loading…</li> : null}
          {library && !shown.length ? <li className="py-3 text-sm text-fg-muted">No decks.</li> : null}
          {shown.map((path) => (
            <li key={path}>
              <button
                type="button"
                onClick={() => void load(path)}
                className="w-full truncate rounded-sm px-2 py-1.5 text-left text-sm text-fg-2 hover:bg-white/6 hover:text-fg"
              >
                {path}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Import from clipboard */

const CLIPBOARD_HELP =
  'Paste a deck list: MTG Arena / Moxfield ("4 Name (SET) 123") or plain "4 Name" lines, with a sideboard after //sideboard, SB: or an empty line.';

/** DeckImportClipboardDialog: the text is read as MTGA or plain text by the engine */
export function ClipboardImportDialog({
  append,
  onImport,
  onClose,
}: {
  append: boolean;
  onImport: (deck: DeckCardLists) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    navigator.clipboard
      ?.readText()
      .then((t) => setText((cur) => cur || t))
      .catch(() => undefined);
  }, []);
  const go = async () => {
    try {
      const result = await cards<{ deck: DeckCardLists; errors: string }>('importDeckText', text);
      if (result.errors) useApp.getState().showMessage('Import deck', result.errors);
      onImport(result.deck);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={append ? 'Add cards from the clipboard' : 'Import deck from the clipboard'}
      description={CLIPBOARD_HELP}
      width="lg"
      footer={
        <>
          <Button
            variant="primary"
            disabled={!text.trim()}
            disabledReason="Paste a deck list first"
            onClick={() => void go()}
          >
            Import
          </Button>
        </>
      }
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
        spellCheck={false}
        className="h-72 w-full resize-none rounded-md bg-bg-0/60 p-3 font-mono text-xs text-fg shadow-[inset_0_0_0_1px_var(--color-line)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)]"
      />
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Generate */

const GENERATOR_SWITCHES = [
  ['singleton', 'Singleton', 'Allow only a single copy of each non-land card in your deck.'],
  ['artifacts', 'Artifacts', 'Use artifacts and artifact creatures in your deck.'],
  ['nonBasicLands', 'Non-basic lands', 'Use non-basic lands in your deck (if applicable).'],
  ['colorless', 'Colorless mana', 'Allow cards with colorless mana cost.'],
  ['commander', 'Commander', 'Add legendary creature as commander'],
] as const;

const SLIDERS = ['Creatures', 'Non-creatures', 'Lands'] as const;

/**
 * DeckGeneratorDialog: colours, format or set, size and options; the choices are remembered when a deck is made.
 * The size starts at 40 until a format has been remembered, as it did.
 */
export function GenerateDeckDialog({
  onGenerated,
  onClose,
}: {
  onGenerated: (deck: DeckCardLists) => void;
  onClose: () => void;
}) {
  const saved = usePrefs((s) => s.deckGenerator);
  const formats = useFormats();
  const [p, setP] = useState<DeckGeneratorPrefs>(saved);
  const [format, setFormat] = useState(saved.format ?? ALL_SETS);
  const [deckSize, setDeckSize] = useState<number>(saved.format != null ? saved.deckSize : 40);
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // a remembered entry that is gone falls back to the first, as the combobox did
  const chosenFormat = formats && !formats.some((f) => f.name === format) ? ALL_SETS : format;
  // the sizes the format allows as they are (a commander deck has 100 cards, a constructed one at least 60); a
  // smaller choice shows, and makes, the next one allowed, as the generator does
  const [sizes, setSizes] = useState<number[] | null>(null);
  useEffect(() => {
    let live = true;
    void bridgeApi<number[]>('generatorDeckSizes', chosenFormat, p.commander)
      .then((list) => live && setSizes(list))
      .catch(() => live && setSizes(null));
    return () => {
      live = false;
    };
  }, [chosenFormat, p.commander]);
  const size = sizes?.length ? (sizes.find((n) => n >= deckSize) ?? sizes[sizes.length - 1]!) : deckSize;
  const ratio: Ratio = [p.creaturePercentage, p.nonCreaturePercentage, p.landPercentage];
  const setRatio = ([creaturePercentage, nonCreaturePercentage, landPercentage]: Ratio) =>
    setP((x) => ({ ...x, creaturePercentage, nonCreaturePercentage, landPercentage }));

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const deck = await bridgeApi<DeckCardLists>('generateDeck', generatorOptions(p, chosenFormat, size));
      usePrefs.getState().set('deckGenerator', {
        ...p,
        format: chosenFormat,
        deckSize: size as DeckGeneratorPrefs['deckSize'],
      });
      onGenerated(deck);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title="Generate deck"
      width="md"
      footer={
        <>
          <Button
            variant="primary"
            disabled={busy}
            disabledReason="Generating your deck…"
            onClick={() => void generate()}
          >
            {busy ? 'Generating…' : 'Generate'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-fg-2">
            Colors <span className="font-normal text-fg-muted">(X is a random color)</span>
          </span>
          <div role="radiogroup" aria-label="Deck colors" className="flex flex-col gap-1.5">
            {/* one, two, then three colours */}
            {[COLOR_CHOICES.slice(0, 6), COLOR_CHOICES.slice(6, 17), COLOR_CHOICES.slice(17)].map((row) => (
              <div key={row[0]} className="flex flex-wrap gap-1">
                {row.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={p.colors === choice}
                    aria-label={choice.toUpperCase()}
                    onClick={() => setP((x) => ({ ...x, colors: choice }))}
                    className={clsx(
                      'flex h-7 items-center rounded-sm px-1.5',
                      p.colors === choice
                        ? 'bg-accent/15 shadow-[inset_0_0_0_1px_var(--color-accent)]'
                        : 'bg-bg-0/60 shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-white/5',
                    )}
                  >
                    <ManaCost cost={colorSymbols(choice)} size="sm" />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-end gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
            <span className="font-medium text-fg-2">Format or set</span>
            <SetPicker
              formats={formats}
              chosen={[chosenFormat]}
              onChange={(names) => setFormat(names[0] ?? ALL_SETS)}
              multi={false}
              className="w-full"
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-fg-2">Deck size</span>
            <Segmented
              value={String(size)}
              onChange={(v) => setDeckSize(Number(v))}
              options={DECK_SIZES.map((n) => ({
                value: String(n),
                label: n,
                disabled: sizes != null && !sizes.includes(n),
                reason: p.commander
                  ? `A commander deck can't have ${n} cards`
                  : `This format doesn't allow ${n}-card decks`,
              }))}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
          {GENERATOR_SWITCHES.map(([key, label, hint]) => {
            // a commander deck is singleton anyway
            const disabled = key === 'singleton' && p.commander;
            return (
              <Tooltip key={key} content={disabled ? 'A commander deck is singleton anyway' : hint}>
                <div className={clsx(disabled && 'opacity-50')}>
                  <Field label={label} inline>
                    <Switch
                      checked={p[key]}
                      onChange={(v) => !disabled && setP((x) => ({ ...x, [key]: v }))}
                      ariaLabel={label}
                    />
                  </Field>
                </div>
              </Tooltip>
            );
          })}
        </div>
        <div className="flex flex-col gap-3 rounded-md p-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
          <Tooltip content="Customize cards distribution due mana values and types">
            <div>
              <Field label="Customize distribution" inline>
                <Switch
                  checked={p.advanced}
                  onChange={(v) => setP((x) => ({ ...x, advanced: v }))}
                  ariaLabel="Customize distribution"
                />
              </Field>
            </div>
          </Tooltip>
          <Tooltip side="right" content={p.advanced ? null : 'Turn on Customize distribution first'}>
            <fieldset
              disabled={!p.advanced}
              className={clsx('flex flex-col gap-2.5', !p.advanced && 'opacity-50')}
            >
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="font-medium text-fg-2">Average mana value</span>
                <Segmented
                  size="sm"
                  value={p.cmc}
                  onChange={(cmc) => setP((x) => ({ ...x, cmc }))}
                  options={CMC_CHOICES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              {SLIDERS.map((name, i) => (
                <label
                  key={name}
                  className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm text-fg-2"
                >
                  {name}
                  <Tooltip content={`Percentage of ${name.toLowerCase()} in the generated deck.`}>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={ratio[i]}
                      onChange={(e) => {
                        const next = rebalance(ratio, i, Number(e.target.value), cursor);
                        setRatio(next.values);
                        setCursor(next.cursor);
                      }}
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </Tooltip>
                  <span className="tabular text-right">{ratio[i]}%</span>
                </label>
              ))}
              <div className="flex justify-end">
                <Tooltip content="Reset custom cards distribution to default values">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setP((x) => ({
                        ...x,
                        cmc: DECK_GENERATOR_DEFAULTS.cmc,
                        creaturePercentage: DECK_GENERATOR_DEFAULTS.creaturePercentage,
                        nonCreaturePercentage: DECK_GENERATOR_DEFAULTS.nonCreaturePercentage,
                        landPercentage: DECK_GENERATOR_DEFAULTS.landPercentage,
                      }))
                    }
                  >
                    <RotateCcw className="size-3.5" /> Reset
                  </Button>
                </Tooltip>
              </div>
            </fieldset>
          </Tooltip>
        </div>
        {error ? <p className="text-sm text-danger">Generator error: {error}</p> : null}
      </div>
    </Dialog>
  );
}
