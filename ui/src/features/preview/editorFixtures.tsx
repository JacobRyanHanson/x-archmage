/** A Bloomburrow sealed pool being built, and a match's sideboarding, for the deck editor's previews. */
import { useEffect } from 'react';
import { DeckEditorScreen } from '@/features/deckeditor/DeckEditorScreen';
import { useEditors, type DeckCard, type Editor } from '@/features/deckeditor/editor-store';

const POOL = [
  '78',
  '202',
  '242',
  '178',
  '140',
  '116',
  '59',
  '182',
  '105',
  '228',
  '114',
  '9',
  '244',
  '55',
  '136',
  '86',
  '5',
  '22',
  '153',
  '260',
  '109',
  '146',
  '243',
  '188',
  '98',
  '20',
  '106',
  '232',
  '39',
  '230',
  '131',
  '229',
  '204',
  '154',
  '226',
  '84',
  '126',
  '164',
  '45',
  '133',
  '104',
  '83',
  '74',
  '222',
];
const card = (cardNumber: string, i: number): DeckCard => ({ id: `p${i}`, setCode: 'BLB', cardNumber });
const cards = POOL.map(card);
const lands = ['278', '279', '280', '278', '279', '280', '278', '279', '280', '266', '266', '266'].map(
  (n, i) => card(n, 100 + i),
);

const editor = (mode: Editor['mode'], patch: Partial<Editor>): Editor => ({
  id: 'preview',
  mode,
  tableId: 'preview-table',
  parentTableId: null,
  deckName: '',
  main: [],
  side: [],
  hidden: [],
  timeout: 0,
  timeoutAt: Date.now(),
  submitAt: null,
  ...patch,
});

export function PreviewEditor({ mode }: { mode: 'build' | 'sideboard' | 'free' }) {
  useEffect(() => {
    const e =
      mode === 'free'
        ? editor('FREE_BUILDING', {
            id: 'preview',
            tableId: null,
            deckName: 'Bloomburrow brew',
            main: [...cards.slice(0, 22), ...lands],
            side: cards.slice(22, 30),
          })
        : mode === 'build'
          ? editor('LIMITED_BUILDING', {
              main: [...cards.slice(0, 18), ...lands],
              side: cards.slice(18),
              timeout: 1124,
            })
          : editor('SIDEBOARDING', {
              deckName: 'Mono-red aggro',
              main: [...cards.slice(0, 26), ...lands],
              side: cards.slice(26, 38),
              timeout: 178,
            });
    useEditors.setState({ editors: { preview: { ...e, timeoutAt: Date.now() } } });
    return () => useEditors.setState({ editors: {} });
  }, [mode]);
  return <DeckEditorScreen editorId="preview" />;
}
