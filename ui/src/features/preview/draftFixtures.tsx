/** A Bloomburrow draft at pack 2, pick 3, for the draft screen's preview (real printings, from the catalog). */
import { useEffect } from 'react';
import type { SimpleCardView } from '@/bridge/types';
import { DraftScreen } from '@/features/draft/DraftScreen';
import { useDrafts, type Draft } from '@/features/draft/draft-store';
import { useApp } from '@/state/app';

const card = (n: string, i: number): SimpleCardView =>
  ({
    id: `blb-${n}-${i}`,
    expansionSetCode: 'BLB',
    cardNumber: n,
    usesVariousArt: false,
    gameObject: false,
  }) as SimpleCardView;

const BOOSTER = ['107', '186', '92', '4', '125', '115', '193', '102', '388', '176', '50', '226'].map(card);
const PICKS = [
  '227',
  '220',
  '149',
  '136',
  '141',
  '166',
  '163',
  '200',
  '170',
  '182',
  '167',
  '189',
  '393',
  '396',
  '17',
  '64',
].map((n, i) => card(n, 100 + i));

const DRAFT: Draft = {
  draftId: 'preview',
  tableId: 'preview-table',
  view: {
    setNames: ['Bloomburrow', 'Bloomburrow', 'Bloomburrow'],
    setCodes: ['BLB', 'BLB', 'BLB'],
    boosterNum: 2,
    cardNum: 3,
    isCube: false,
    players: ['Lyra', 'Archmage', 'Nissa', 'Jhoira', 'Krenko', 'Mizzix', 'Teferi', 'Computer 8'],
  },
  packNo: 2,
  pickNo: 3,
  booster: BOOSTER,
  suggests: [
    { cardId: BOOSTER[0]!.id, rank: 1, source: 'AI', info: 'best card for your colors' },
    { cardId: BOOSTER[1]!.id, rank: 2, source: 'AI', info: 'on color, strong removal' },
  ],
  picks: PICKS,
  shown: PICKS.slice(0, -1).map((c) => c.id),
  hidden: [PICKS.at(-1)!.id],
  marked: BOOSTER[1]!.id,
  message: 'Pick a card',
  timeout: 52,
  timeoutAt: Date.now(),
  timeoutPickNo: 3,
  protectedUntil: 0,
  protectionPickNo: 3,
  lastPack: 2,
  lastPick: 3,
};

export function PreviewDraft() {
  useEffect(() => {
    useApp.setState({ username: 'Archmage' });
    useDrafts.setState({ drafts: { preview: { ...DRAFT, timeoutAt: Date.now() } } });
    return () => useDrafts.setState({ drafts: {} });
  }, []);
  return <DraftScreen draftId="preview" />;
}
