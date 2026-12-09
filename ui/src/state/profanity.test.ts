import { describe, expect, it } from 'vitest';
import { containsSwearing, filterLine, levelFromSelfWhisper, textToTest } from './profanity';

describe('profanity filter', () => {
  // the expected results come from running the old ChatPanelBasic.containsSwearing on the same lines
  const cases: [string, string][] = [
    ['good game, well played', '00'],
    ['gg wp', '00'],
    ['you are a b1tch', '11'],
    ['what an a$$', '00'],
    ['grass is green', '11'],
    ['I cast Assassinate on your creature', '11'],
    ['SUCK it', '11'],
    ['this is sh1t', '11'],
    ['glhf', '00'],
    ['Shitake mushrooms', '11'],
    ['passing priority', '11'],
    ['classic pass', '11'],
    ['bob the builder', '11'],
    ["that's a pop-up", '11'],
    ['the pornography of violence', '01'],
    ['p3do', '01'],
    ['you idiot', '11'],
    ['D A M N', '11'],
    ['k i l l', '00'],
    ['hello there frend', '00'],
    ['the analysis says no', '11'],
    ['basic Island', '00'],
    ['Ass', '11'],
    ['butt', '11'],
    ['dummy text', '11'],
  ];

  it('flags the same lines as the old client, on and strict', () => {
    for (const [line, expected] of cases) {
      const got = `${containsSwearing(line, '1') ? 1 : 0}${containsSwearing(line, '2') ? 1 : 0}`;
      expect([line, got]).toEqual([line, expected]);
    }
    expect(containsSwearing('you are a b1tch', '0')).toBe(false);
  });

  it('tests the message without its first card name', () => {
    const msg = 'look at <font bgcolor=orange color=black>Assassinate</font> now';
    expect(textToTest(msg)).toBe('look at  now');
    expect(textToTest('plain')).toBe('plain');
  });

  it('reads the level from a whisper to yourself', () => {
    expect(levelFromSelfWhisper('Profanity 2 please')).toBe('2');
    expect(levelFromSelfWhisper('profanity 7')).toBeNull();
  });

  const line = (message: string, messageType = 'TALK', username = 'Ann') => ({
    username,
    message,
    messageType,
  });

  it('replaces a flagged line with the notice, naming the sender only when strict', () => {
    expect(filterLine(line('SUCK it'), 'Me', '1')).toEqual({
      username: '',
      messageType: 'TALK',
      message:
        "Profanity detected.  Type: <font color=green>/w Me profanity 0</font>' to turn the filter off",
    });
    expect(filterLine(line('SUCK it', 'WHISPER_FROM'), 'Me', '2').message).toBe(
      'Whisper from Ann: Profanity detected.  To make it less strict, type: <font color=green>/w Me profanity 1</font>',
    );
  });

  it('leaves clean lines, info, game and status lines, and everything when off', () => {
    const clean = line('gg wp');
    expect(filterLine(clean, 'Me', '2')).toBe(clean);
    for (const type of ['USER_INFO', 'GAME', 'STATUS']) {
      const info = line('SUCK it', type);
      expect(filterLine(info, 'Me', '2')).toBe(info);
    }
    const rude = line('SUCK it');
    expect(filterLine(rude, 'Me', '0')).toBe(rude);
  });
});
