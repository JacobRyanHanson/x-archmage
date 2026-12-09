/**
 * Who is in the lobby (PlayersChatPanel, docs/spec/client-behavior.md §2.9): name and flag, with the history and
 * ratings on hover. The header carries the server's game count, as the old column header did.
 */
import { PlayerAvatar } from '@/components/mtg/PlayerAvatar';
import { SectionTitle, Tooltip } from '@/components/ui/primitives';
import { plural, sentenceCase } from '@/lib/text';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import { useLobby } from './lobby-store';
import { flagEmoji } from './flags';

export function PlayersList() {
  const room = useLobby((s) => s.users);
  const me = useApp((s) => s.username);
  const mine = usePrefs((s) => s.myColor);
  const users = [...(room?.usersView ?? [])].sort((a, b) =>
    a.userName.localeCompare(b.userName, undefined, { sensitivity: 'base' }),
  );
  // "Games <active> (T:<threads> limit: <max>)", threads only when they differ from the games
  const games = room
    ? `${plural(room.numberActiveGames, 'game')}${
        room.numberGameThreads !== room.numberActiveGames ? ` · ${room.numberGameThreads} threads` : ''
      } · Limit ${room.numberMaxGames}`
    : null;
  return (
    <section aria-label="Players" className="flex max-h-[45%] min-h-0 flex-col border-b border-line">
      <header className="flex items-baseline justify-between gap-2 px-4 pt-3 pb-2">
        <SectionTitle as="h2">
          Players <span className="tabular">({users.length})</span>
        </SectionTitle>
        {games ? <span className="tabular truncate text-2xs text-fg-muted">{games}</span> : null}
      </header>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {users.map((user) => (
          <li key={user.userName}>
            <Tooltip
              title={user.userName}
              content={
                `Constructed rating ${user.constructedRating} · Limited rating ${user.limitedRating}. ` +
                `Matches ${user.matchHistory || '–'} (quit ${user.matchQuitRatio}%). ` +
                `Tourneys ${user.tourneyHistory || '–'} (quit ${user.tourneyQuitRatio}%).` +
                (user.infoGames ? ` Playing: ${sentenceCase(user.infoGames)}.` : '') +
                (user.infoPing ? ` Ping ${user.infoPing}.` : '')
              }
            >
              <div className="flex h-7 items-center gap-2 rounded-sm px-2 text-[13px] hover:bg-white/[0.04]">
                <span className="flex w-5 shrink-0 justify-center text-sm leading-none" aria-hidden>
                  <PlayerAvatar
                    name={user.userName}
                    isMe={user.userName === me}
                    fallback={flagEmoji(user.flagName)}
                    className="size-5"
                  />
                </span>
                <span
                  className={user.userName === me ? 'truncate font-medium' : 'truncate text-fg-2'}
                  style={user.userName === me ? { color: mine } : undefined}
                >
                  {user.userName}
                </span>
                {user.infoGames ? (
                  <span className="ml-auto truncate pl-2 text-2xs text-fg-muted">
                    {sentenceCase(user.infoGames)}
                  </span>
                ) : null}
              </div>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  );
}
