/**
 * Join a table (JoinTableDialog, docs/spec/client-behavior.md §2.7–2.8): your deck (not for a limited tournament,
 * whose deck comes from the draft or sealed pool) and the table's password, which is remembered for the next join.
 * The server says why when it refuses (SHOW_USERMESSAGE "Join Table"); success arrives as JOINED_TABLE.
 */
import { Lock } from 'lucide-react';
import { useState } from 'react';
import type { TableView } from '@/bridge/types';
import { Button, Dialog, Field, Input } from '@/components/ui/primitives';
import { DeckPicker } from '@/features/decks/DeckPicker';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import { isLimitedTournament, joinAs } from './join';

export function JoinTableDialog({
  roomId,
  table,
  onClose,
}: {
  roomId: string;
  table: TableView;
  onClose: () => void;
}) {
  const username = useApp((s) => s.username);
  const deckPath = usePrefs((s) => s.lastDeckPath);
  const [password, setPassword] = useState(() => usePrefs.getState().newTablePasswordJoin);
  const [busy, setBusy] = useState(false);
  const limited = isLimitedTournament(table);

  const join = async () => {
    setBusy(true);
    usePrefs.getState().set('newTablePasswordJoin', password);
    // an empty or missing deck is sent empty, as the engine's importer gives it
    const deck = await deckAt(limited ? null : deckPath);
    await joinAs(roomId, table, deck, password);
    setBusy(false);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={`Join ${table.tableName}`}
      description={`${table.deckType} · ${table.gameType}`}
      footer={
        <>
          <Button variant="primary" loading={busy} onClick={() => void join()}>
            Join
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void join();
        }}
      >
        <Field label="Name">
          <Input
            value={username ?? ''}
            readOnly
            disabled
            disabledReason="You join under the name you connected with"
          />
        </Field>
        {limited ? null : (
          <Field label="Deck">
            <DeckPicker
              value={deckPath}
              onChange={(path) => usePrefs.getState().set('lastDeckPath', path)}
              ariaLabel="Deck"
            />
          </Field>
        )}
        <Field
          label={
            <span className="flex items-center gap-1.5">
              Password {table.passworded ? <Lock className="size-3.5 text-fg-muted" /> : null}
            </span>
          }
          hint={table.passworded ? 'This table needs a password.' : 'Only needed for a table with a lock.'}
        >
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
            autoFocus={table.passworded}
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
