import { describe, expect, it, vi } from 'vitest';
import type { GameEndView } from '@/bridge/types';
import { gameLogFileName, gameLogHtml, stamp } from './gameLog';
import type { LogEntry } from './games';

vi.mock('@/bridge/client', () => ({ bridgeApi: vi.fn() }));

const entry = (over: Partial<LogEntry>): LogEntry => ({
  id: 1,
  time: null,
  turnInfo: null,
  username: null,
  message: '',
  type: 'GAME',
  color: null,
  ...over,
});

describe('game log autosave (GameEndDialog.saveGameLog)', () => {
  it('names the file by the game start, the game type and the game number', () => {
    const start = new Date(2026, 11, 8, 9, 5, 7).getTime();
    expect(stamp(start)).toBe('20261208_090507');
    const view = {
      startTime: start,
      matchView: { gameType: 'Two Player Duel', games: ['a', 'b'] },
    } as unknown as GameEndView;
    expect(gameLogFileName(view)).toBe('20261208_090507_Two Player Duel_2.html');
  });

  it('keeps the file name plain', () => {
    const view = { startTime: 0, matchView: { gameType: 'A/B\\C', games: ['a'] } } as unknown as GameEndView;
    expect(gameLogFileName(view)).toMatch(/_A-B-C_1\.html$/);
  });

  it('writes each entry after a line break, with the old pane colours, on a black page', () => {
    const time = String(new Date(2026, 0, 1, 21, 14).getTime());
    const html = gameLogHtml(
      [
        entry({ time, turnInfo: 'T2', username: 'me', message: 'casts <font bgcolor=orange>Shock</font>' }),
        entry({ time, username: 'them', message: 'hi', type: 'TALK', color: 'ORANGE' }),
        entry({ message: 'Game started', type: 'STATUS' }),
      ],
      'me',
    );
    expect(html).toContain('<body style="background-color:black">');
    expect(html).toContain(
      '<br><font color="#CCCC33">21:14, T2: </font><font color="#7FFFD4">me: </font><font color="White">casts <font bgcolor=orange>Shock</font></font>',
    );
    expect(html).toContain('<font color="#FF7F50">them: </font><font color="Orange">hi</font>');
    expect(html).toContain('<br><font color="#FFCC33">Game started</font>');
  });

  it("leaves out the log's own lines (a message for you alone, a server message): the old pane never had them", () => {
    const html = gameLogHtml(
      [
        entry({ message: 'casts Shock' }),
        entry({
          message: 'The random card from your hand shown to Mizzix is Lightning Bolt',
          type: 'PERSONAL',
        }),
        entry({ message: 'The server will restart', type: 'SERVER' }),
      ],
      'me',
    );
    expect(html).toContain('casts Shock');
    expect(html).not.toContain('random card');
    expect(html).not.toContain('server will restart');
  });
});
