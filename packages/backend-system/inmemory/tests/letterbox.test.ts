/**
 * Letterboxes in memory: two backends on one network reach each other, a letter waits until it is
 * acknowledged, and what the sender keeps is never what the recipient reads.
 */
import { describe, expect, it } from 'vitest';

import { createInMemoryLetterNetwork } from '../src/letterbox';
import { createInMemoryBackendPorts } from '../src/lifecycle';

const ALICE = 'did:test:alice';
const BOB = 'did:test:bob';

describe('in-memory letterbox', () => {
  it('carries a letter between two backends on one network, from whoever is signed in', async () => {
    const letters = createInMemoryLetterNetwork();
    const alice = createInMemoryBackendPorts({ selfId: () => ALICE }, { letters, entities: null });
    const bob = createInMemoryBackendPorts({ selfId: () => BOB }, { letters, entities: null });

    const heard: unknown[] = [];
    const stop = bob.letterbox!.subscribe((letter) => heard.push(letter.body));
    await alice.letterbox!.send(BOB, { kind: 'message.line', body: { text: 'hello' } });
    stop();
    await alice.letterbox!.send(BOB, { kind: 'message.line', body: { text: 'again' } });

    expect(heard).toEqual([{ text: 'hello' }]);
    const waiting = await bob.letterbox!.list();
    expect(waiting.map((l) => [l.from, l.kind, l.body])).toEqual([
      [ALICE, 'message.line', { text: 'hello' }],
      [ALICE, 'message.line', { text: 'again' }],
    ]);
    expect(await alice.letterbox!.list()).toEqual([]);
  });

  it('keeps a letter until it is acknowledged', async () => {
    const letters = createInMemoryLetterNetwork();
    const bob = letters.port(() => BOB);
    const first = letters.deliver(ALICE, BOB, { kind: 'k', body: 1 });
    letters.deliver(ALICE, BOB, { kind: 'k', body: 2 });

    await bob.ack(first.id);
    expect((await bob.list()).map((l) => l.body)).toEqual([2]);
  });

  it('copies the body on the way, so the sender keeps nothing the recipient holds', async () => {
    const letters = createInMemoryLetterNetwork();
    const body = { text: 'before' };
    await letters.port(() => ALICE).send(BOB, { kind: 'k', body });
    body.text = 'after';
    expect((await letters.port(() => BOB).list())[0].body).toEqual({ text: 'before' });
  });

  it('refuses a letter over the size it carries, and anyone not signed in', async () => {
    const letters = createInMemoryLetterNetwork();
    const alice = letters.port(() => ALICE);
    await expect(alice.send(BOB, { kind: 'k', body: 'x'.repeat(alice.capabilities.maxBytes) })).rejects.toThrow(/over/);
    await expect(letters.port(() => undefined).list()).rejects.toThrow(/signed in/);
  });

  it('gives a backend built without a network one of its own', async () => {
    const a = createInMemoryBackendPorts({ selfId: () => ALICE }, { entities: null });
    const b = createInMemoryBackendPorts({ selfId: () => BOB }, { entities: null });
    await a.letterbox!.send(BOB, { kind: 'k', body: null });
    expect(await b.letterbox!.list()).toEqual([]);
  });
});
