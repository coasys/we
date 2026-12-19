import { afterEach, describe, expect, it } from 'vitest';

import { meshIceServers, parseIceServers } from './mesh';

const g = globalThis as { __WE_ICE_SERVERS?: unknown };

describe('mesh ICE servers', () => {
  afterEach(() => {
    delete g.__WE_ICE_SERVERS;
  });

  it('uses public STUN when the app sets nothing', () => {
    const servers = meshIceServers();
    expect(servers).toHaveLength(1);
    expect(String(servers[0].urls)).toContain('stun.l.google.com');
  });

  it('puts the app TURN servers first and keeps public STUN', () => {
    g.__WE_ICE_SERVERS = [{ urls: ['turn:turn.example:3478'], username: 'u', credential: 'c' }];
    const servers = meshIceServers();
    expect(servers[0]).toEqual({ urls: ['turn:turn.example:3478'], username: 'u', credential: 'c' });
    expect(String(servers[1].urls)).toContain('stun.l.google.com');
  });

  it('parses a JSON array and ignores anything else', () => {
    expect(parseIceServers('[{"urls":"turn:a:3478"}]')).toEqual([{ urls: 'turn:a:3478' }]);
    expect(parseIceServers('not json')).toEqual([]);
    expect(parseIceServers('{"urls":"turn:a"}')).toEqual([]);
    expect(parseIceServers(undefined)).toEqual([]);
  });
});
