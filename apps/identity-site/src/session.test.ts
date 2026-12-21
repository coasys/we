import { describe, expect, it } from 'vitest';

import { fixtureKey, world } from '../tests/fakes.ts';
import { loginStatement, renewStatement, signWebStatement } from './session.ts';

const challenge = { challenge: 'c1', executor: 'did:key:z6Mk', expiresAt: world.now + 60 } as never;
const CAPS = [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }];

describe('the statements the browser key signs', () => {
  it('signs the app and its capabilities inside the login statement', async () => {
    const key = await fixtureKey(world.now * 1000);
    const signed = await loginStatement(
      key,
      'ws://127.0.0.1:4403',
      challenge,
      'https://app.test',
      'pkce',
      { appId: 'app1', capabilities: CAPS },
      world.now,
    );
    expect(signed.statement).toMatchObject({
      client: { kind: 'web', origin: 'https://app.test' },
      app: { appId: 'app1', capabilities: CAPS },
    });
  });

  it('signs a renewal that names no app', async () => {
    const key = await fixtureKey(world.now * 1000);
    const signed = await renewStatement(
      key,
      'ws://127.0.0.1:4403',
      challenge,
      'https://app.test',
      'grant-1',
      world.now,
    );
    expect(signed.statement).toMatchObject({ purpose: 'renew', client: { kind: 'web' } });
    expect(signed.statement).not.toHaveProperty('app');
  });

  it('refuses to sign a native statement, or a web one without an origin', async () => {
    const key = await fixtureKey(world.now * 1000);
    const statement = {
      v: 1,
      scid: `did:scid:coasys:1:${key.scid}`,
      key: key.signMultikey,
      executor: 'e',
      audience: 'http://x',
      challenge: 'c',
      issuedAt: world.now,
      purpose: 'login',
    };
    await expect(signWebStatement(key, { ...statement, client: { kind: 'native' } } as never)).rejects.toThrow(
      'web statements only',
    );
    await expect(signWebStatement(key, { ...statement, client: { kind: 'web', origin: '' } } as never)).rejects.toThrow(
      'web statements only',
    );
  });
});
