/**
 * Every state a battlefield permanent can be in, side by side with captions, for design review.
 */
import type { PermanentView } from '@/bridge/types';
import { PermanentTile, type TileContext } from '@/features/game/cards';
import { TILE_WIDTH } from '@/features/game/layout';
import type { Marks, PermanentGroup } from '@/features/game/model';
import { tableSurface } from '@/features/game/table-backgrounds';
import { usePrefs } from '@/state/prefs';
import { permanent } from './fixtures';

const NONE: Marks = { choosable: false, selected: false, playable: false, important: 0, combat: false };

interface Sample {
  label: string;
  note: string;
  top: PermanentView;
  members?: PermanentView[];
  attachments?: PermanentView[];
  marks?: Partial<Marks>;
  attacking?: boolean;
  blocking?: boolean;
}

function samples(): Sample[] {
  const goyf = permanent('Tarmogoyf', {
    power: '6',
    toughness: '6',
    counters: [{ name: '+1/+1', count: 2 }],
  });
  const rancor = permanent('Rancor', { attachedTo: goyf.id, attachedToPermanent: true });
  const forests = [0, 1, 2, 3].map(() => permanent('Forest', { tapped: true }));
  // a token copy with every keyword, mark and counter at once
  const everything = (id: string, tapped: boolean) =>
    permanent('Serra Angel', {
      id,
      tapped,
      isToken: true,
      copy: true,
      power: '14',
      toughness: '14',
      damage: 2,
      counters: [
        { name: '+1/+1', count: 10 },
        { name: 'night', count: 12 },
        { name: 'shield', count: 1 },
      ],
      rules: [
        'Flying, first strike, vigilance, trample, haste',
        'Deathtouch, lifelink, menace, reach, indestructible',
        'Hexproof',
        'Protection from red and from black',
        'Ward {2}',
      ],
    });
  return [
    { label: 'Untapped', note: 'resting', top: permanent('Grizzly Bears') },
    { label: 'Tapped', note: 'turned sideways', top: permanent('Llanowar Elves', { tapped: true }) },
    {
      label: 'Summoning sick',
      note: 'came in this turn',
      top: permanent('Baneslayer Angel', { summoningSickness: true }),
    },
    {
      label: 'Playable',
      note: 'can activate now',
      top: permanent('Birds of Paradise'),
      marks: { playable: true },
    },
    {
      label: 'Special action',
      note: 'e.g. morph, suspend',
      top: permanent('Sol Ring'),
      marks: { playable: true, important: 2 },
    },
    {
      label: 'Can attack',
      note: 'declare-attackers step',
      top: permanent('Serra Angel'),
      marks: { combat: true },
    },
    { label: 'Attacking', note: 'steps forward', top: permanent('Serra Angel'), attacking: true },
    {
      label: 'Attacking, tapped',
      note: 'no vigilance',
      top: permanent('Goblin Guide', { tapped: true }),
      attacking: true,
    },
    { label: 'Blocking', note: '', top: permanent('Snapcaster Mage'), blocking: true },
    { label: 'Valid target', note: 'pulses', top: permanent('Shivan Dragon'), marks: { choosable: true } },
    { label: 'Selected', note: 'chosen', top: permanent('Grizzly Bears'), marks: { selected: true } },
    { label: 'Damage marked', note: 'until cleanup', top: permanent('Shivan Dragon', { damage: 2 }) },
    { label: 'Boosted', note: '+1/+1 counters', top: goyf },
    {
      label: 'Huge',
      note: 'two-digit P/T',
      top: permanent('Grizzly Bears', {
        isToken: true,
        power: '14',
        toughness: '14',
        counters: [{ name: '+1/+1', count: 12 }],
      }),
    },
    {
      label: 'Weakened',
      note: '−1/−1 counter',
      top: permanent('Grizzly Bears', {
        power: '1',
        toughness: '1',
        counters: [{ name: '-1/-1', count: 1 }],
      }),
    },
    {
      label: 'Planeswalker',
      note: 'loyalty',
      top: permanent('Jace, the Mind Sculptor', { loyalty: '4', counters: [{ name: 'loyalty', count: 4 }] }),
    },
    {
      label: 'Many counters',
      note: '',
      top: permanent('Sol Ring', {
        counters: [
          { name: 'charge', count: 3 },
          { name: 'oil', count: 2 },
          { name: 'stun', count: 1 },
          { name: 'shield', count: 1 },
        ],
      }),
    },
    {
      label: 'Enchanted',
      note: 'aura peeks above',
      top: { ...goyf, id: 'goyf-2', attachments: [rancor.id] },
      attachments: [rancor],
    },
    { label: 'Stacked lands', note: 'identical, ×4', top: forests[0]!, members: forests },
    { label: 'Token', note: '', top: permanent('Grizzly Bears', { isToken: true }) },
    { label: 'Copy', note: 'e.g. Clone', top: permanent('Serra Angel', { copy: true }) },
    {
      label: 'Face-down',
      note: 'morph / manifest',
      top: permanent('Grizzly Bears', {
        faceDown: true,
        name: 'Morph',
        displayName: 'Morph',
        imageFileName: 'Morph',
        expansionSetCode: 'XMAGE',
        rules: [],
        subTypes: [],
        manaCostLeftStr: [],
        power: '2',
        toughness: '2',
      }),
    },
    { label: 'Everything at once', note: 'tags down both sides', top: everything('e0', false) },
    { label: 'Everything, tapped', note: 'tags and chips turn with it', top: everything('e1', true) },
    {
      label: 'Stacked, tapped',
      note: 'three of everything',
      top: everything('e2', true),
      members: ['e2', 'e3', 'e4'].map((id) => everything(id, true)),
    },
    {
      label: 'Stacked, mixed',
      note: 'two upright, two tapped',
      top: everything('e5', false),
      members: [
        everything('e5', false),
        everything('e6', false),
        everything('e7', true),
        everything('e8', true),
      ],
    },
    { label: 'Phased out', note: 'treated as absent', top: permanent('Serra Angel', { phasedIn: false }) },
    {
      label: 'Several at once',
      note: 'sick token copy',
      top: permanent('Grizzly Bears', { isToken: true, copy: true, summoningSickness: true }),
    },
    {
      label: 'Several, damaged',
      note: 'marks down the top left',
      top: permanent('Shivan Dragon', {
        isToken: true,
        copy: true,
        faceDown: false,
        summoningSickness: true,
        damage: 2,
      }),
    },
  ];
}

export function PermanentSheet() {
  const surface = tableSurface(usePrefs((s) => s.tableBackground));
  const list = samples();
  return (
    <div className={`h-full overflow-y-auto p-8 ${surface.className}`}>
      <h1 className="mb-1 font-display text-xl font-semibold text-fg">Permanent states</h1>
      <p className="mb-8 text-sm text-fg-2">
        Every state a card on the battlefield can show. Hover for tooltips.
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-10">
        {list.map((s) => {
          const group: PermanentGroup = {
            key: s.top.id,
            top: s.top,
            members: s.members ?? [s.top],
            attachments: s.attachments ?? [],
          };
          const ctx: TileContext = {
            gameId: 'preview',
            marks: (id) => (id === s.top.id ? { ...NONE, ...s.marks } : NONE),
            attacking: new Set(s.attacking ? [s.top.id] : []),
            blocking: new Set(s.blocking ? [s.top.id] : []),
            forward: 1,
          };
          return (
            <figure key={s.label} className="flex flex-col items-center gap-3">
              <div className="flex h-[170px] items-end justify-center">
                <PermanentTile group={group} ctx={ctx} width={TILE_WIDTH.md} />
              </div>
              <figcaption className="text-center">
                <div className="text-[13px] font-medium text-fg">{s.label}</div>
                {s.note ? <div className="text-xs text-fg-muted">{s.note}</div> : null}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}
