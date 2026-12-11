/**
 * A commander's own lines in its rules text, as every XMage server writes them (CommanderInfoWatcher): its title
 * (Commander, Oathbreaker, Signature Spell) with the times it was cast from the command zone, and one line for each
 * player it has dealt combat damage to. The preview shows them as a section of their own rather than as rules.
 */

/** the combat damage from one commander that loses a player the game (903.10a) */
export const LETHAL_COMMANDER_DAMAGE = 21;

export interface CommanderInfo {
  /** Commander, Oathbreaker or Signature Spell */
  title: string;
  /** times cast from the command zone */
  casts: number;
  /** combat damage dealt to each player, most first */
  damage: { player: string; amount: number }[];
}

const TITLE = '(Commander|Oathbreaker|Signature Spell)';
const HEADING = new RegExp(`^<b>${TITLE}</b>(?: (\\d+) times? played from the command zone\\.)?$`);
const DAMAGE = new RegExp(`^<b>${TITLE}</b> did (\\d+) combat damage to player (.+)\\.$`);
const stripTags = (text: string) => text.replace(/<[^>]*>/g, '').trim();

/** the commander's section and the rest of the rules, or no section for any other card */
export function splitCommanderInfo(rules: readonly string[]): {
  info: CommanderInfo | null;
  rules: string[];
} {
  let title = '';
  let casts = 0;
  const damage: CommanderInfo['damage'] = [];
  const rest: string[] = [];
  for (const rule of rules) {
    const heading = HEADING.exec(rule);
    const dealt = heading ? null : DAMAGE.exec(rule);
    if (heading) {
      title = heading[1] ?? '';
      casts = Number(heading[2] ?? 0);
    } else if (dealt) {
      title ||= dealt[1] ?? '';
      damage.push({ player: stripTags(dealt[3] ?? ''), amount: Number(dealt[2]) });
    } else rest.push(rule);
  }
  damage.sort((a, b) => b.amount - a.amount);
  return { info: title ? { title, casts, damage } : null, rules: rest };
}
