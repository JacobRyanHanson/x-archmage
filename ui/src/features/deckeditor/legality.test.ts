import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditors } from './editor-store';
import { hideLegality, useLegality, validateDeck } from './legality';

const { calls, replies } = vi.hoisted(() => ({
  calls: [] as unknown[][],
  replies: [] as { resolve: (v: unknown) => void; reject: (e: Error) => void }[],
}));
vi.mock('@/bridge/client', () => ({
  bridgeApi: vi.fn(
    (method: string, ...args: unknown[]) =>
      new Promise((resolve, reject) => {
        calls.push([method, ...args]);
        replies.push({ resolve, reject });
      }),
  ),
  session: vi.fn(),
  cards: vi.fn(),
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock('@/state/catalog', () => ({
  useCatalog: { getState: () => ({ load: async () => undefined }) },
  lookupPrinting: (set: string, number: string) => ({ name: `${set}-${number}` }),
}));

const label = (name: string) => ({ kind: 'format', name, title: name, state: 'legal', cards: [] });

beforeEach(() => {
  calls.length = 0;
  replies.length = 0;
  useLegality.setState({ byEditor: {} });
  useEditors.setState({
    editors: {
      E: {
        id: 'E', mode: 'FREE_BUILDING', tableId: null, parentTableId: null, deckName: 'Mice',
        main: [{ id: 'a', setCode: 'BLB', cardNumber: '1' }], side: [], hidden: [],
        timeout: 0, timeoutAt: 0, submitAt: null,
      },
    },
  }); // prettier-ignore
});

describe('legality', () => {
  it('shows the panel at once and fills it with the bridge result for the deck as it is', async () => {
    const done = validateDeck('E');
    expect(useLegality.getState().byEditor.E?.status).toBe('loading');
    expect(calls[0]?.[0]).toBe('legalityQuick');
    expect(calls[0]?.[1]).toMatchObject({ name: 'Mice', cards: [{ cardName: 'BLB-1', setCode: 'BLB' }] });
    replies[0]!.resolve([label('Standard')]);
    await done;
    expect(useLegality.getState().byEditor.E).toMatchObject({
      status: 'done',
      labels: [{ name: 'Standard' }],
    });
  });

  it('keeps the newest check and the old labels while checking again', async () => {
    const first = validateDeck('E');
    const second = validateDeck('E');
    replies[1]!.resolve([label('Modern')]);
    replies[0]!.resolve([label('Standard')]);
    await Promise.all([first, second]);
    expect(useLegality.getState().byEditor.E?.labels).toEqual([label('Modern')]);
    void validateDeck('E');
    expect(useLegality.getState().byEditor.E).toMatchObject({ status: 'loading', labels: [label('Modern')] });
  });

  it('stays hidden after Hide, and reports a failed check', async () => {
    const pending = validateDeck('E');
    hideLegality('E');
    replies[0]!.resolve([label('Standard')]);
    await pending;
    expect(useLegality.getState().byEditor.E).toBeUndefined();
    const failing = validateDeck('E');
    replies[1]!.reject(new Error('no cards'));
    await failing;
    expect(useLegality.getState().byEditor.E).toMatchObject({ status: 'error', error: 'no cards' });
  });

  it('shows the quick formats first, then fills in a slow one', async () => {
    const done = validateDeck('E');
    replies[0]!.resolve([label('Standard'), { ...label('Hist. Type 2'), state: 'pending' }]);
    await vi.waitFor(() => expect(calls[1]?.[0]).toBe('legalitySlow'));
    expect(useLegality.getState().byEditor.E).toMatchObject({
      status: 'done',
      checking: true,
      labels: [{ name: 'Standard' }, { name: 'Hist. Type 2', state: 'pending' }],
    });
    replies[1]!.resolve([{ ...label('Hist. Type 2'), state: 'illegal' }]);
    await done;
    expect(useLegality.getState().byEditor.E).toMatchObject({
      status: 'done',
      labels: [{ name: 'Standard' }, { name: 'Hist. Type 2', state: 'illegal' }],
    });
    expect(useLegality.getState().byEditor.E?.checking).toBeFalsy();
  });

  it("keeps a slow format's last result while checking again quietly", async () => {
    useLegality.setState({
      byEditor: { E: { status: 'done', labels: [{ ...label('Hist. Type 2'), state: 'illegal' }] } },
    } as never);
    void validateDeck('E', { quiet: true });
    replies[0]!.resolve([{ ...label('Hist. Type 2'), state: 'pending' }]);
    await vi.waitFor(() => expect(calls[1]?.[0]).toBe('legalitySlow'));
    expect(useLegality.getState().byEditor.E?.labels).toMatchObject([{ state: 'illegal' }]);
  });
});
