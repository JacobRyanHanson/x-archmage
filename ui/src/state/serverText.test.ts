import { describe, expect, it } from 'vitest';
import { rollbackNote } from './serverText';

describe('rollbackNote', () => {
  it('words the server’s rollback lines for the notifications, and no others', () => {
    expect(rollbackNote('<font color="#F0E68C">Player request: Rolling back to start of turn 4</font>')).toBe(
      'Rolled back to the start of turn 4',
    );
    expect(rollbackNote('Rollback request denied by <font color="#20B2AA">Lyra</font>')).toBe(
      '<font color="#20B2AA">Lyra</font> denied the rollback',
    );
    expect(rollbackNote("Player request: It's not possible to rollback 2 turn(s)")).toBe(
      "Couldn't roll back 2 turns",
    );
    expect(rollbackNote('Tester plays Island')).toBeNull();
  });
});
