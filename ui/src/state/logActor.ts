/**
 * Works out which player a game-log line is about, so the log can label every line with a player the way it
 * labels it with a turn. The server's messages carry no actor field, so it is read from the text against the
 * game state when the line arrives. In order:
 *   1. a player's name at the start ("Mizzix casts …")
 *   2. the first object named, through its controller on the battlefield, the player an earlier line tied it to
 *      (a spell on the stack keeps the id its "casts" line gave it), or the graveyard/exile holding it
 *   3. any player named anywhere in the line
 *   4. the active player
 * Display only: nothing here is sent anywhere.
 */
import type { GameView } from '@/bridge/types';

/** object id or lower-case card name → player name, learned per game from earlier lines */
const learned = new Map<string, Map<string, string>>();

const FONT = /<font([^>]*)>([^<]*)<\/font>/g;
const OBJECT_ID = /object_id=['"]([^'"]+)['"]/;
const strip = (html: string) => html.replace(/<[^>]*>/g, '');

interface Mention {
  id: string | null;
  name: string;
}

/** objects the line names: tagged spans (the server colours every object), excluding player names */
function mentions(message: string, players: string[]): Mention[] {
  const found: Mention[] = [];
  for (const match of message.matchAll(FONT)) {
    const name = match[2]!.trim();
    if (!name || players.includes(name)) continue;
    found.push({ id: OBJECT_ID.exec(match[1]!)?.[1] ?? null, name });
  }
  return found;
}

/** the leading object when the server sent it untagged ("Snapcaster Mage blocks Tarmogoyf"), by known names */
function leadingName(text: string, game: GameView): string | null {
  let best: string | null = null;
  for (const player of game.players ?? []) {
    for (const permanent of Object.values(player.battlefield ?? {})) {
      if (text.startsWith(permanent.name) && permanent.name.length > (best?.length ?? 0))
        best = permanent.name;
    }
  }
  return best;
}

function controllerOf(game: GameView, mention: Mention, memory: Map<string, string>): string | null {
  for (const player of game.players ?? []) {
    for (const permanent of Object.values(player.battlefield ?? {})) {
      if (mention.id ? permanent.id === mention.id : permanent.name === mention.name) {
        return permanent.nameController || player.name;
      }
    }
  }
  const remembered = memory.get(mention.id ?? '') ?? memory.get(mention.name.toLowerCase());
  if (remembered) return remembered;
  for (const player of game.players ?? []) {
    for (const zone of [player.graveyard, player.exile]) {
      if (
        Object.values(zone ?? {}).some((card) =>
          mention.id ? card.id === mention.id : card.name === mention.name,
        )
      ) {
        return player.name;
      }
    }
  }
  return null;
}

/**
 * How the player relates to the line: its subject ("Mizzix casts …"), the controller of the object the line
 * opens with ("Snapcaster Mage blocks …"), named somewhere inside it, or only inferred (the active player).
 */
export interface LogActor {
  name: string;
  via: 'subject' | 'owner' | 'named' | 'turn';
}

export function logActor(gameId: string, game: GameView | null, message: string): LogActor | null {
  if (!game) return null;
  let memory = learned.get(gameId);
  if (!memory) learned.set(gameId, (memory = new Map()));
  const players = (game.players ?? []).map((p) => p.name).sort((a, b) => b.length - a.length);
  const text = strip(message).trimStart();
  const objects = mentions(message, players);

  const remember = (actor: string, mention: Mention | undefined) => {
    if (!mention) return;
    if (mention.id) memory.set(mention.id, actor);
    memory.set(mention.name.toLowerCase(), actor);
  };

  const leader = players.find((name) => text.startsWith(`${name} `) || text.startsWith(`${name}'`));
  if (leader) {
    // the first object after "<player> casts/plays/activates" is theirs
    remember(leader, objects[0]);
    return { name: leader, via: 'subject' };
  }
  const lead = text.startsWith(objects[0]?.name ?? '\0') ? objects[0] : null;
  const untagged = lead ? null : leadingName(text, game);
  const first = lead ?? (untagged ? { id: null, name: untagged } : null);
  const owner = first ? controllerOf(game, first, memory) : null;
  if (owner) return { name: owner, via: 'owner' };
  const named = players.find((name) =>
    new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w])`).test(text),
  );
  if (named) return { name: named, via: 'named' };
  return game.activePlayerName ? { name: game.activePlayerName, via: 'turn' } : null;
}

/** The line after the label: a leading player name comes off, since the label already names them. */
export function withoutActor(message: string, actor: LogActor | null | undefined): string {
  if (actor?.via !== 'subject') return message;
  const escaped = actor.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^\\s*(?:<font[^>]*>)?${escaped}(?:</font>)?\\s+`).exec(message);
  return match ? capitalise(message.slice(match[0].length)) : message;
}

/** Upper-cases the first visible letter, skipping any leading tags ("casts …" → "Casts …"). */
function capitalise(html: string): string {
  return html.replace(
    /^((?:\s|<[^>]*>)*)([a-z])/,
    (_, lead: string, letter: string) => lead + letter.toUpperCase(),
  );
}
