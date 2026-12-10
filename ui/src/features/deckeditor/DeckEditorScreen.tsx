/**
 * The deck editor (DeckEditorPanel, docs/spec/client-behavior.md §5). On its own it builds any deck: the card
 * search on top adds cards, double-click in a grid deletes one (Alt moves it), and decks load, import, save and
 * export; a deck file or list dropped on it is read in. For the server it builds a limited deck, sideboards
 * between games, or shows a limited deck: then double-click or drag moves cards between the deck and the
 * sideboard, the server's clock runs top right, and Submit sends the deck.
 */
import { GameCallStrip } from '@/features/game/GameCallStrip';
import clsx from 'clsx';
import {
  ChevronDown,
  Download,
  FolderOpen,
  Import,
  LandPlot,
  LogOut,
  Save,
  Send,
  ShieldCheck,
  Timer,
  Undo2,
  WandSparkles,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { cards as cardsApi, errorMessage } from '@/bridge/client';
import type { DeckCardLists } from '@/bridge/types';
import { cardFromPrinting } from '@/components/mtg/simpleCard';
import { CountdownPill } from '@/components/ui/CountdownPill';
import { DropdownItem, DropdownMenu } from '@/components/ui/menu';
import { Button, Tooltip } from '@/components/ui/primitives';
import { Splitter } from '@/components/ui/Splitter';
import { timeLeft } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useApp } from '@/state/app';
import { useCatalogReady } from '@/state/catalog';
import { DECK_EDITOR_SPLITS, usePrefs, type DeckEditorSplits } from '@/state/prefs';
import { useCountdownSound } from '@/state/sounds';
import { CardSelector } from './CardSelector';
import { CardPreview } from './CardDetails';
import { DragGhost } from './DragGhost';
import { DeckGrid } from './DeckGrid';
import {
  addCards,
  addPrinting,
  appendToEditor,
  canAddLand,
  cardsOnly,
  closeEditor,
  duplicateCards,
  hideCards,
  isTimed,
  loadIntoEditor,
  moveAllToSideboard,
  moveCards,
  newDeck,
  removeCards,
  renameDeck,
  showAllHidden,
  submitEditor,
  submitLater,
  useEditors,
  type Editor,
  type EditorMode,
} from './editor-store';
import {
  AddLandDialog,
  ClipboardImportDialog,
  ExportDeckDialog,
  GenerateDeckDialog,
  LoadDeckDialog,
  SaveDeckDialog,
} from './EditorDialogs';
import { revalidateSoon, validateDeck } from './legality';
import { LegalityPanel } from './LegalityPanel';

/** a printing to show large */
interface Printing {
  setCode: string;
  cardNumber: string;
}

/** ImportFilter: what Import from file reads (.dck is Load's) */
const IMPORT_EXTENSIONS = ['dec', 'mwdeck', 'txt', 'dek', 'cod', 'o8d', 'json', 'draft', 'mtga'];

/** a dropped or chosen file read by the engine's importer for its extension (none: an empty deck) */
async function importFile(file: File): Promise<DeckCardLists | null> {
  const result = await cardsApi<{ deck: DeckCardLists; errors: string }>(
    'importDeck',
    file.name,
    await file.text(),
  );
  if (result.errors) useApp.getState().showMessage('Import deck', result.errors);
  return result.deck;
}

const HEADINGS: Record<EditorMode, string> = {
  FREE_BUILDING: 'Deck editor',
  LIMITED_BUILDING: 'Build your deck',
  LIMITED_SIDEBOARD_BUILDING: 'Sideboarding',
  SIDEBOARDING: 'Sideboarding',
  VIEW_LIMITED_DECK: 'Limited deck',
};

/** the column headers (the list's, the cards' strip): click sorts by one, Shift adds the next key, Ctrl takes one out */
const SORT_HINT = ['Sort', 'click a column, Shift+click to add, Ctrl+click to remove'] as const;

export function DeckEditorScreen({ editorId }: { editorId: string }) {
  const editor = useEditors((s) => s.editors[editorId]);
  useCatalogReady();
  const grids = usePrefs((s) => s.deckEditorGrids);
  const splits = usePrefs((s) => s.deckEditorSplits);
  const set = usePrefs((s) => s.set);
  const [hovered, setHovered] = useState<Printing | null>(null);
  /** the last clicked card: the preview shows it whenever no card is pointed at */
  const [picked, setPicked] = useState<Printing | null>(null);
  const [dialog, setDialog] = useState<
    'land' | 'save' | 'export' | 'load' | 'paste' | 'append' | 'generate' | null
  >(null);
  /** a legality label's cards, to select in both grids */
  const [selectNames, setSelectNames] = useState<{ names: string[]; seq: number } | null>(null);
  const [dropping, setDropping] = useState(false);
  // side by side, the deck's and sideboard's headers share the taller height (the narrower one wraps first)
  const [headerHeights, setHeaderHeights] = useState({ main: 0, side: 0 });
  const [reportHeader] = useState(() => ({
    main: (px: number) => setHeaderHeights((h) => (h.main === px ? h : { ...h, main: px })),
    side: (px: number) => setHeaderHeights((h) => (h.side === px ? h : { ...h, side: px })),
  }));
  const fileInput = useRef<HTMLInputElement>(null);
  // free building: any change to the deck (a card added, removed or moved) updates the legality panel while it shows
  const freeId = editor?.mode === 'FREE_BUILDING' ? editor.id : null;
  useEffect(() => {
    if (freeId) revalidateSoon(freeId);
  }, [freeId, editor?.main, editor?.side]);

  if (!editor) {
    return (
      <div className="flex h-full items-center justify-center bg-bg-0 text-sm text-fg-muted">
        No deck to edit.
      </div>
    );
  }
  const { mode } = editor;
  const shown = hovered ?? picked;
  const view = mode === 'VIEW_LIMITED_DECK';
  const free = mode === 'FREE_BUILDING';
  const hidden = new Set(editor.hidden);
  const main = editor.main.filter((c) => !hidden.has(c.id));
  const side = editor.side.filter((c) => !hidden.has(c.id));
  // the limited layouts stack the deck over the pool; sideboarding and free building put the sideboard beside it
  const stacked = mode !== 'SIDEBOARDING' && !free;
  const selectCards = (names: string[]) => setSelectNames((s) => ({ names, seq: (s?.seq ?? 0) + 1 }));
  /** a whole deck came in (load, import, new, generate, add land): free building checks it again */
  const changed = () => {
    if (free) void validateDeck(editor.id);
  };
  const load = (deck: DeckCardLists) => {
    loadIntoEditor(editor.id, deck);
    changed();
  };
  /** free: double-click deletes, Alt+double-click moves; the server's modes always move */
  const activate = (zone: 'main' | 'side', id: string, alt: boolean) => {
    if (free && !alt) removeCards(editor.id, [id]);
    else moveCards(editor.id, [id], zone === 'main' ? 'side' : 'main');
  };
  /** OS drag and drop (free only): a file is imported; plain text is read as a deck list */
  const onDrop = async (e: DragEvent) => {
    setDropping(false);
    if (!free) return;
    const file = e.dataTransfer.files[0];
    const text = file ? null : e.dataTransfer.getData('text/plain');
    if (!file && !text) return;
    e.preventDefault();
    try {
      const deck = file
        ? await importFile(file)
        : (await cardsApi<{ deck: DeckCardLists; errors: string }>('importDeckText', text)).deck;
      if (deck) load(deck);
    } catch (err) {
      useApp.getState().showMessage('Import deck', errorMessage(err));
    }
  };
  const setSplit = (key: keyof DeckEditorSplits) => (value: number) =>
    set('deckEditorSplits', { ...usePrefs.getState().deckEditorSplits, [key]: value });
  /** the first pane of a split takes its share; the second the rest */
  const share = (value: number) => ({ flex: `0 0 ${(value * 100).toFixed(2)}%` });
  const grid = (zone: 'main' | 'side') => (
    <DeckGrid
      zone={zone}
      title={zone === 'main' ? 'Deck' : 'Sideboard'}
      cards={zone === 'main' ? main : side}
      hiddenCount={
        (zone === 'main' ? editor.main : editor.side).length - (zone === 'main' ? main : side).length
      }
      settings={grids[zone]}
      onSettings={(next) => set('deckEditorGrids', { ...usePrefs.getState().deckEditorGrids, [zone]: next })}
      cardWidth={stacked ? 104 : 112}
      readOnly={view}
      scrollKey={`${editor.id}:${zone}`}
      // cards dropped here from the other grid come into this one
      onMove={(ids) => moveCards(editor.id, ids, zone)}
      onActivate={(id, alt) => activate(zone, id, alt)}
      onDuplicate={free ? (ids) => duplicateCards(editor.id, ids, zone) : undefined}
      onHide={(ids) => hideCards(editor.id, ids, zone)}
      onShowHidden={() => showAllHidden(editor.id)}
      onHover={setHovered}
      onPick={setPicked}
      selectNames={selectNames}
      headerHeight={stacked ? undefined : Math.max(headerHeights.main, headerHeights.side)}
      onHeaderHeight={reportHeader[zone]}
    />
  );

  return (
    <div
      className={clsx(
        'flex h-full flex-col bg-bg-0',
        dropping && 'outline-2 -outline-offset-2 outline-accent outline-dashed',
      )}
      onDragOver={(e) => {
        if (!free || !(e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/plain')))
          return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-bg-1 px-4">
        <h1 className="font-display text-base font-semibold tracking-wide text-fg">{HEADINGS[mode]}</h1>
        {editor.deckName ? <span className="truncate text-sm text-fg-muted">{editor.deckName}</span> : null}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {editor.timeout ? <Countdown editor={editor} /> : null}
          {!view ? (
            <Tooltip
              content={mode === 'FREE_BUILDING' ? 'Start a new deck' : 'Move every card to the sideboard'}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!free) return moveAllToSideboard(editor.id);
                  newDeck(editor.id);
                  changed();
                }}
              >
                <Undo2 className="size-3.5" /> New
              </Button>
            </Tooltip>
          ) : null}
          {free ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setDialog('load')}>
                <FolderOpen className="size-3.5" /> Load
              </Button>
              <DropdownMenu
                trigger={
                  <Button variant="ghost" size="sm">
                    <Import className="size-3.5" /> Import <ChevronDown className="size-3" />
                  </Button>
                }
              >
                <DropdownItem onSelect={() => fileInput.current?.click()}>From file</DropdownItem>
                <DropdownItem onSelect={() => setDialog('paste')}>From clipboard (new deck)</DropdownItem>
                <DropdownItem onSelect={() => setDialog('append')}>
                  From clipboard (append cards)
                </DropdownItem>
              </DropdownMenu>
              <input
                ref={fileInput}
                type="file"
                hidden
                accept={IMPORT_EXTENSIONS.map((x) => `.${x}`).join(',')}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
                  if (!IMPORT_EXTENSIONS.includes(ext)) {
                    useApp.getState().showMessage('Import deck', 'Unknown deck format');
                    return;
                  }
                  void importFile(file).then((deck) => deck && load(deck));
                }}
              />
              <Tooltip content="Generate a random deck">
                <Button variant="ghost" size="sm" onClick={() => setDialog('generate')}>
                  <WandSparkles className="size-3.5" /> Generate
                </Button>
              </Tooltip>
            </>
          ) : null}
          {canAddLand(mode) ? (
            <Button variant="ghost" size="sm" onClick={() => setDialog('land')}>
              <LandPlot className="size-3.5" /> Add land
            </Button>
          ) : null}
          {free ? (
            <Tooltip content="Check the deck against each format">
              <Button variant="ghost" size="sm" onClick={() => void validateDeck(editor.id)}>
                <ShieldCheck className="size-3.5" /> Validate
              </Button>
            </Tooltip>
          ) : null}
          {!view ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setDialog('save')}>
                <Save className="size-3.5" /> Save
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDialog('export')}>
                <Download className="size-3.5" /> Export
              </Button>
            </>
          ) : null}
          {isTimed(mode) ? <SubmitButtons editor={editor} /> : null}
          {view || free ? (
            <Button variant="secondary" size="sm" onClick={() => closeEditor(editor.id)}>
              <LogOut className="size-3.5" /> Exit
            </Button>
          ) : null}
        </div>
      </header>
      {/* a match you are playing wants you (your turn, a request, a notification): over the how-to line, so
      nothing moves; a row of its own where there is none */}
      {view ? <GameCallStrip /> : null}
      {view ? null : (
        <div className="relative flex shrink-0 items-center gap-4 border-b border-line px-4 py-2 text-xs text-fg-muted">
          <GameCallStrip overlay />
          {/* how the editor is used, in one line: each action, then how */}
          <span>
            {(free
              ? [
                  ['Add', 'double-click or drag a result (Alt: to the sideboard)'],
                  ['Remove', 'double-click in the deck'],
                  ['Move', 'drag or Alt+double-click'],
                  SORT_HINT,
                ]
              : [['Move', 'double-click or drag between deck and sideboard'], SORT_HINT]
            ).map(([what, how], i) => (
              <span key={what}>
                {i ? ' · ' : null}
                <b className="font-semibold text-fg-2">{what}</b> {how}
              </span>
            ))}
          </span>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {free ? (
            <>
              <div className="flex min-h-0" style={share(splits.search)}>
                <CardSelector
                  onAdd={(c, zone) => addPrinting(editor.id, c.set, c.number, zone)}
                  onHover={(c) => setHovered(c ? { setCode: c.set, cardNumber: c.number } : null)}
                  onPick={(c) => setPicked(c ? { setCode: c.set, cardNumber: c.number } : null)}
                />
              </div>
              <Splitter
                direction="rows"
                label="Resize the search and the deck"
                value={splits.search}
                defaultValue={DECK_EDITOR_SPLITS.search}
                // the filters take ~170px; below this no results would show
                min={0.3}
                max={0.8}
                onChange={setSplit('search')}
              />
            </>
          ) : null}
          <div className={clsx('flex min-h-0 min-w-0 flex-1', stacked && 'flex-col')}>
            <div className="flex min-h-0 min-w-0" style={share(stacked ? splits.stacked : splits.side)}>
              {grid('main')}
            </div>
            <Splitter
              direction={stacked ? 'rows' : 'columns'}
              label="Resize the deck and the sideboard"
              value={stacked ? splits.stacked : splits.side}
              defaultValue={stacked ? DECK_EDITOR_SPLITS.stacked : DECK_EDITOR_SPLITS.side}
              onChange={setSplit(stacked ? 'stacked' : 'side')}
            />
            <div className="flex min-h-0 min-w-0 flex-1 bg-bg-1/40 [--pane-bg:color-mix(in_srgb,var(--color-bg-1)_40%,var(--color-bg-0))]">
              {grid('side')}
            </div>
          </div>
        </div>
        <DragGhost />
        {/* the card preview scrolls; the legality panel stays docked at the bottom */}
        <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-bg-1">
          <div className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto p-4">
            <CardPreview
              view={shown ? cardFromPrinting(shown.setCode, shown.cardNumber) : null}
              emptyText="Point at or click a card to see it here."
              displayWidth={256}
            />
          </div>
          {free ? <LegalityPanel editorId={editor.id} onSelectCards={selectCards} /> : null}
        </aside>
      </div>
      {dialog === 'land' ? (
        <AddLandDialog
          deck={cardsOnly(editor)}
          freeMode={mode === 'FREE_BUILDING'}
          onAdd={(list) => {
            addCards(editor.id, list);
            changed();
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'save' ? (
        <SaveDeckDialog
          name={editor.deckName}
          deck={cardsOnly(editor)}
          onSaved={(name) => renameDeck(editor.id, name)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'load' ? <LoadDeckDialog onLoad={load} onClose={() => setDialog(null)} /> : null}
      {dialog === 'paste' || dialog === 'append' ? (
        <ClipboardImportDialog
          append={dialog === 'append'}
          onImport={(deck) => {
            if (dialog === 'append') appendToEditor(editor.id, deck);
            else loadIntoEditor(editor.id, deck);
            changed();
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'generate' ? (
        <GenerateDeckDialog onGenerated={load} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'export' ? (
        <ExportDeckDialog deck={cardsOnly(editor)} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

/** MM:SS of the server's clock; at zero the editor closes and the server keeps the last deck it got */
function Countdown({ editor }: { editor: Editor }) {
  const now = useNow(1000, true, editor.timeoutAt);
  const left = timeLeft(editor, now);
  useCountdownSound(left, 60); // DeckEditorPanel's timer
  return (
    <CountdownPill
      left={left}
      warnAt={60}
      tooltip="Time left to submit. Your deck is sent to the server as you build it."
    />
  );
}

function SubmitButtons({ editor }: { editor: Editor }) {
  const [busy, setBusy] = useState(false);
  const now = useNow(1000, editor.submitAt != null, editor.submitAt ?? 0);
  const later = editor.submitAt ? Math.max(0, Math.ceil((editor.submitAt - now) / 1000)) : null;
  return (
    <>
      <Tooltip
        content={later != null ? `Submit your deck in ${later} seconds!` : 'Submit your deck in one minute'}
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={later != null}
          disabledReason={`Already submitting in ${later} seconds`}
          onClick={() => submitLater(editor.id)}
        >
          <Timer className="size-3.5" /> {later != null ? `Submit (${later})` : 'Submit in 1 min'}
        </Button>
      </Tooltip>
      <Button
        variant="primary"
        size="sm"
        disabled={busy}
        disabledReason="Sending your deck…"
        onClick={() => {
          setBusy(true);
          void submitEditor(editor.id)
            .catch(() => false)
            .finally(() => setBusy(false));
        }}
      >
        <Send className="size-3.5" /> Submit
      </Button>
    </>
  );
}
