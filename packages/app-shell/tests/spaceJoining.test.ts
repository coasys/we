/**
 * How a join is addressed and when a failed one is worth waiting out — the pure half of
 * `SpaceStore.joinSpace`, tested without a provider.
 */
import { describe, expect, it } from 'vitest';

import {
  datasetAnswersTo,
  JoinAddressError,
  joinErrorMessage,
  joinTargetOf,
  sharedIdOf,
  transportGaveUp,
} from '../src/shared/stores/space/joining';

describe('sharedIdOf', () => {
  it('reduces a web link, a backend URI and a bare id to the same id', () => {
    expect(sharedIdOf('https://we.example/space/abc123')).toBe('abc123');
    expect(sharedIdOf('https://we.example/space/abc123/feed')).toBe('abc123');
    expect(sharedIdOf('neighbourhood://abc123')).toBe('abc123');
    expect(sharedIdOf('  abc123  ')).toBe('abc123');
  });

  it('takes the last path segment of a web link with no /space/ in it', () => {
    expect(sharedIdOf('https://we.example/join/abc123')).toBe('abc123');
  });

  it('answers empty for empty input', () => {
    expect(sharedIdOf('   ')).toBe('');
  });
});

describe('joinTargetOf', () => {
  const ID = 'QmzSYwdgEga6eQYE5t263YLGCf584wtjpwXH9KB76MDDVJrxFJ7';

  it('unwraps a share link on any WE host, with or without a query, hash or sub-route', () => {
    expect(joinTargetOf(`https://dev--coasys-we.netlify.app/space/${ID}`)).toBe(ID);
    expect(joinTargetOf(`https://we.example/space/${ID}?invite=1#top`)).toBe(ID);
    expect(joinTargetOf(`http://localhost:5173/space/${ID}/feed`)).toBe(ID);
  });

  it('passes a backend URI through and keeps a bare id bare', () => {
    expect(joinTargetOf(` neighbourhood://${ID} `)).toBe(`neighbourhood://${ID}`);
    expect(joinTargetOf(ID)).toBe(ID);
  });

  it('ignores the whitespace and invisible characters a paste brings along', () => {
    expect(joinTargetOf(`\n\t https://we.example/space/${ID}  `)).toBe(ID);
    expect(joinTargetOf(`\u200b\ufeffhttps://we.example/space/${ID}\u200b`)).toBe(ID);
    expect(joinTargetOf(`\u00a0${ID}\u00a0`)).toBe(ID);
  });

  it('deletes an invisible inside the link rather than splitting it', () => {
    expect(joinTargetOf(`https:/\u200b/we.example/space/${ID}`)).toBe(ID);
    expect(joinTargetOf(`https:\u2060//we.example/space/${ID}`)).toBe(ID);
  });

  it('accepts a guest link, /join/<id>?host=…', () => {
    expect(joinTargetOf(`https://we.example/join/${ID}?host=${encodeURIComponent('https://node.example')}`)).toBe(ID);
    expect(joinTargetOf(`https://we.example/join/a.b-c?host=${encodeURIComponent('wss://node.example')}`)).toBe(
      'a.b-c',
    );
    expect(joinTargetOf(`https:/\u200b/we.example/join/${ID}?host=${encodeURIComponent('https://node.example')}`)).toBe(
      ID,
    );
  });

  it('refuses anything that is not one of the three forms, saying what it wants', () => {
    for (const bad of [
      '',
      '   ',
      'https://we.example/join/abc123',
      'https://we.example/space/',
      'we.example/space/abc123',
      '"https://we.example/space/abc123"',
      'neighbourhood://',
      'neighbourhood://https://we.example/space/abc123',
      'abc 123',
      'not a link at all',
    ]) {
      expect(() => joinTargetOf(bad), bad).toThrow(JoinAddressError);
    }
    expect(() => joinTargetOf('we.example/space/abc123')).toThrow(
      /share link, a neighbourhood:\/\/ address, or the id/,
    );
  });
});

describe('joinErrorMessage for an address it could not read', () => {
  it('says what was wrong with the address rather than blaming the network', () => {
    const msg = joinErrorMessage(new JoinAddressError('nope'));
    expect(msg).toMatch(/share link, a neighbourhood:\/\/ address, or the id/);
  });
});

describe('datasetAnswersTo', () => {
  const ds = { id: 'local-1', sharedId: 'abc123', sharedUri: 'neighbourhood://abc123' };

  it('matches the dataset by its own id, its shared id, its URI or a web link to it', () => {
    expect(datasetAnswersTo(ds, 'local-1')).toBe(true);
    expect(datasetAnswersTo(ds, 'abc123')).toBe(true);
    expect(datasetAnswersTo(ds, 'neighbourhood://abc123')).toBe(true);
    expect(datasetAnswersTo(ds, 'https://we.example/space/abc123')).toBe(true);
  });

  it('does not match another space', () => {
    expect(datasetAnswersTo(ds, 'https://we.example/space/other')).toBe(false);
  });
});

describe('transportGaveUp and joinErrorMessage', () => {
  it('treats a timeout or a dropped connection as the call giving up', () => {
    expect(transportGaveUp(new Error('Request timed out'))).toBe(true);
    expect(transportGaveUp('HTTP 408')).toBe(true);
    expect(transportGaveUp(new Error('websocket closed'))).toBe(true);
    expect(joinErrorMessage(new Error('Request timed out'))).toMatch(/taking longer than expected/);
  });

  it('treats any other error as the backend having answered', () => {
    expect(transportGaveUp(new Error('No neighbourhood at that address'))).toBe(false);
    expect(joinErrorMessage(new Error('No neighbourhood at that address'))).toMatch(/Check the link/);
  });
});

describe('address errors are never transport failures', () => {
  it('does not treat a JoinAddressError whose text mentions timeout/websocket as a gave-up call', () => {
    let own: unknown;
    try {
      joinTargetOf('https://we.example/join/abc123?timeout=1');
    } catch (e) {
      own = e;
    }
    expect(transportGaveUp(own)).toBe(false);
    const named = Object.assign(new Error('join: "other://websocket" is not a neighbourhood address'), {
      name: 'JoinAddressError',
    });
    expect(transportGaveUp(named)).toBe(false);
    expect(joinErrorMessage(named)).toBe(named.message);
  });
});
