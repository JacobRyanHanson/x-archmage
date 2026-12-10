/** Choose a deck from the library, or import a deck file into it. */
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '@/bridge/client';
import { Button, Select, Tooltip } from '@/components/ui/primitives';
import { useApp } from '@/state/app';
import { importDeckFile, refreshDecks, useDeckLibrary } from './library';

const NONE = '__none__';

export function DeckPicker({
  value,
  onChange,
  placeholder = 'Choose a deck',
  noneLabel,
  ariaLabel,
}: {
  value: string | null;
  onChange: (path: string | null) => void;
  placeholder?: string;
  /** offer "no deck" as a choice, with this label */
  noneLabel?: string;
  ariaLabel?: string;
}) {
  const [decks] = useDeckLibrary();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const options = [
    ...(noneLabel ? [{ value: NONE, label: noneLabel }] : []),
    // the deck's name, its folder under it; a search matches either (folder/name)
    ...(decks ?? []).map((path) => {
      const name = path.replace(/\.dck$/i, '');
      const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
      return {
        value: path,
        label: name.slice(slash + 1),
        hint: slash >= 0 ? name.slice(0, slash) : undefined,
        search: name,
      };
    }),
  ];
  const onFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setBusy(true);
    try {
      const path = await importDeckFile(chosen);
      await refreshDecks();
      onChange(path);
    } catch (error) {
      useApp.getState().notify({
        tone: 'danger',
        title: `Couldn't import ${chosen.name}`,
        body: errorMessage(error),
      });
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <Select
        value={value ?? (noneLabel ? NONE : undefined)}
        onChange={(v) => onChange(v === NONE ? null : v)}
        options={options}
        placeholder={decks && !decks.length ? 'No decks in your library yet' : placeholder}
        className="min-w-0 flex-1"
        ariaLabel={ariaLabel}
      />
      <Tooltip content="Import a deck file (.dck, .txt, .dec, .mwDeck…) into your library">
        <Button
          variant="secondary"
          size="icon"
          loading={busy}
          onClick={() => file.current?.click()}
          aria-label="Import a deck file"
        >
          {busy ? null : <FileUp className="size-4" />}
        </Button>
      </Tooltip>
      <input
        ref={file}
        type="file"
        className="hidden"
        accept=".dck,.txt,.dec,.mwdeck,.cod,.o8d,.deck,.dek,.csv"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
    </div>
  );
}
