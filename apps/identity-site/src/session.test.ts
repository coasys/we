import { describe, expect, it } from 'vitest';

import { loginStatement, renewStatement } from './session.ts';

const who = { scid: 'abc', key: 'z6MkMaster' };
const challenge = { challenge: 'ch-1', executor: 'did:key:zExec' } as never;

describe('the web statements', () => {
  it('builds an unsigned login statement of a web client for the executor’s origin', () => {
    const statement = loginStatement(
      who,
      'wss://exec.example:12000/graphql',
      challenge,
      'https://notes.example',
      'pkce',
      { appId: 'notes', capabilities: [] },
      1700,
    );
    expect(statement).toEqual({
      v: 1,
      scid: 'did:scid:coasys:1:abc',
      key: 'z6MkMaster',
      executor: 'did:key:zExec',
      audience: 'https://exec.example:12000',
      challenge: 'ch-1',
      issuedAt: 1700,
      purpose: 'login',
      client: { kind: 'web', origin: 'https://notes.example' },
      codeChallenge: 'pkce',
      app: { appId: 'notes', capabilities: [] },
    });
  });

  it('builds a renew statement of a web client for the grant', () => {
    const statement = renewStatement(who, 'ws://127.0.0.1:4003', challenge, 'https://notes.example', 'g1', 1800);
    expect(statement).toMatchObject({
      purpose: 'renew',
      client: { kind: 'web', origin: 'https://notes.example' },
      grant: 'g1',
      audience: 'http://127.0.0.1:4003',
    });
  });

  it('never builds a native statement', () => {
    const statement = loginStatement(
      who,
      'ws://h:1',
      challenge,
      'https://a.example',
      'p',
      { appId: 'a', capabilities: [] },
      1,
    );
    expect((statement.client as { kind: string }).kind).toBe('web');
  });
});
