/**
 * Which sounds a new GameView makes, compared with the last one, as the old panels decided while redrawing:
 * - CombatManager: attack/block when the number of attackers (blocker arrows) grows; an empty combat resets both;
 * - CardPanel: a permanent already on the battlefield turning tapped;
 * - BattlefieldPanel: something entering (an artifact wins over a creature over anything else), a creature leaving
 *   or phasing out.
 * One sound of each kind per update, where the old panels each played their own copy at once.
 */
import type { CombatGroupView, GameView, PermanentView } from '@/bridge/types';
import type { Sound } from './sounds';

function attackers(combat: CombatGroupView[] | undefined): number {
  return (combat ?? []).reduce((n, g) => n + Object.keys(g.attackers ?? {}).length, 0);
}

/** one arrow per blocker per attacker, as displayArrows counted them */
function blockers(combat: CombatGroupView[] | undefined): number {
  return (combat ?? []).reduce(
    (n, g) => n + Object.keys(g.attackers ?? {}).length * Object.keys(g.blockers ?? {}).length,
    0,
  );
}

const isType = (p: PermanentView, type: string) => (p.cardTypes ?? []).includes(type as never);

function battlefield(game: GameView | null): Map<string, PermanentView> {
  const all = new Map<string, PermanentView>();
  for (const player of game?.players ?? [])
    for (const [id, p] of Object.entries(player.battlefield ?? {})) if (p.phasedIn !== false) all.set(id, p);
  return all;
}

export function gameSounds(prev: GameView | null, next: GameView): Sound[] {
  const out: Sound[] = [];
  if (attackers(next.combat) > attackers(prev?.combat)) out.push('attack');
  if (blockers(next.combat) > blockers(prev?.combat)) out.push('block');

  const before = battlefield(prev);
  const after = battlefield(next);
  let tapped = false;
  let artifact = false;
  let creature = false;
  let permanent = false;
  for (const [id, p] of after) {
    const old = before.get(id);
    if (old) {
      if (!old.tapped && p.tapped) tapped = true;
    } else if (isType(p, 'ARTIFACT')) artifact = true;
    else if (isType(p, 'CREATURE')) creature = true;
    else permanent = true;
  }
  if (tapped) out.push('tap');
  if (artifact) out.push('addArtifact');
  else if (creature) out.push('summon');
  else if (permanent) out.push('addPermanent');
  for (const [id, p] of before) if (!after.has(id) && isType(p, 'CREATURE')) return [...out, 'died'];
  return out;
}
