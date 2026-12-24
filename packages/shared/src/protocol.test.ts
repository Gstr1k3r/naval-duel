import { describe, expect, it } from 'vitest';
import { parseClientMessage } from './protocol.js';

describe('protocol parser', () => {
  it('accepts valid join message', () => {
    const msg = parseClientMessage(
      JSON.stringify({
        type: 'join',
        roomCode: 'teszt',
        vsBot: true,
        fillBots2v2: true,
        shipClass: 'frigate',
      }),
    );
    expect(msg).toEqual({
      type: 'join',
      roomCode: 'TESZT',
      vsBot: true,
      fillBots2v2: true,
      shipClass: 'frigate',
    });
  });

  it('accepts valid input and port_upgrade', () => {
    const inputMsg = parseClientMessage(
      JSON.stringify({
        type: 'input',
        seq: 1,
        input: {
          turn: -1,
          sailState: 2,
          ammoType: 'chain',
          firePort: true,
          fireStarboard: false,
        },
      }),
    );
    expect(inputMsg?.type).toBe('input');

    const upgradeMsg = parseClientMessage(
      JSON.stringify({
        type: 'port_upgrade',
        upgrade: 'cannon',
      }),
    );
    expect(upgradeMsg).toEqual({ type: 'port_upgrade', upgrade: 'cannon' });
  });

  it('rejects invalid json or unknown types', () => {
    expect(parseClientMessage('{not json')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'unknown' }))).toBeNull();
  });
});