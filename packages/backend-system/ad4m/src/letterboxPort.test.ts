/**
 * The letterbox over the executor's direct messages, against a stand-in client: what is sent is one
 * `we://letter` link carrying the letter, what is read is only WE's letters, from the author the
 * executor vouches for, each handed on once, none lost to the read that found it, letters the event
 * never brought arrive by reading the inbox, and an executor that cannot carry letters says so.
 *
 * The stand-in inbox gives each message once, as the executor's does.
 */
import { Literal, type Perspective, type PerspectiveExpression } from '@coasys/ad4m';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createAd4mLetterboxPort,
  directMessagesSwitchedOn,
  INBOX_EVERY_MS,
  LETTER_PREDICATE,
  type LetterboxClientLike,
} from './letterboxPort';

const ME = 'did:key:z6MkMe';
const ALMA = 'did:key:z6MkAlma';

/** A message as the executor hands one over: signed by its author. */
function message(author: string, predicate: string, said: unknown, signature: string): PerspectiveExpression {
  return {
    author,
    timestamp: '2026-12-18T09:00:00Z',
    data: { links: [{ data: { source: 'ad4m://self', predicate, target: Literal.from(said).toUrl() } }] },
    proof: { signature, key: `${author}#key`, valid: true },
  } as unknown as PerspectiveExpression;
}

function client(opts: { inbox?: PerspectiveExpression[]; refuses?: boolean } = {}) {
  const inbox = [...(opts.inbox ?? [])];
  const sent: { to: string; perspective: Perspective }[] = [];
  let handler: ((event: unknown) => void) | undefined;
  const fake: LetterboxClientLike = {
    runtime: {
      friendSendMessage: (to, perspective) => {
        sent.push({ to, perspective });
        return Promise.resolve(true);
      },
      messageInbox: () =>
        opts.refuses
          ? Promise.reject(new Error('409: no direct-message language'))
          : Promise.resolve(inbox.splice(0, inbox.length)),
    },
    on: (_type, h) => {
      handler = h;
      return () => (handler = undefined);
    },
  };
  return { fake, sent, inbox, emit: (event: unknown) => handler?.(event) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the AD4M letterbox', () => {
  it('sends a letter as one we://letter link carrying its kind and body', async () => {
    const c = client();
    await createAd4mLetterboxPort(c.fake, () => ME).send(ALMA, { kind: 'message.line', body: { text: 'hi' } });
    expect(c.sent).toHaveLength(1);
    expect(c.sent[0].to).toBe(ALMA);
    const link = c.sent[0].perspective.links[0].data;
    expect(link.predicate).toBe(LETTER_PREDICATE);
    expect(Literal.fromUrl(link.target).get()).toEqual({ kind: 'message.line', body: { text: 'hi' } });
  });

  it('reads only WE’s letters, from the author the executor vouches for', async () => {
    const c = client({
      inbox: [
        message(
          ALMA,
          LETTER_PREDICATE,
          { kind: 'message.line', body: { text: 'hi', from: 'did:key:forged' } },
          'sig-1',
        ),
        message(ALMA, 'ad4m://says', 'somebody else’s app', 'sig-2'),
      ],
    });
    const letters = await createAd4mLetterboxPort(c.fake, () => ME).list();
    expect(letters).toEqual([
      {
        id: 'sig-1',
        from: ALMA,
        at: '2026-12-18T09:00:00Z',
        kind: 'message.line',
        body: { text: 'hi', from: 'did:key:forged' },
      },
    ]);
  });

  it('hands a letter on once, however it arrived', async () => {
    const letter = message(ALMA, LETTER_PREDICATE, { kind: 'message.line', body: {} }, 'sig-1');
    const c = client({ inbox: [letter] });
    const port = createAd4mLetterboxPort(c.fake, () => ME);
    const heard: string[] = [];
    port.subscribe((l) => heard.push(l.id));
    c.emit({ recipient: ME, message: letter });
    await port.ack('sig-1');
    c.emit({ recipient: ME, message: letter });
    expect(heard).toEqual(['sig-1']);
    expect(await port.list()).toEqual([]);
  });

  it('hears only letters for the person signed in', () => {
    const c = client();
    const heard: string[] = [];
    createAd4mLetterboxPort(c.fake, () => ME).subscribe((l) => heard.push(l.id));
    c.emit({ recipient: 'did:key:z6MkSomebodyElse', message: message(ALMA, LETTER_PREDICATE, { kind: 'k' }, 's') });
    expect(heard).toEqual([]);
  });

  it('keeps a letter the availability check read, until it is acknowledged', async () => {
    const c = client({ inbox: [message(ALMA, LETTER_PREDICATE, { kind: 'message.line', body: {} }, 'sig-1')] });
    const port = createAd4mLetterboxPort(c.fake, () => ME);
    expect(await port.available!()).toBe(true);
    expect((await port.list()).map((l) => l.id)).toEqual(['sig-1']);
    expect((await port.list()).map((l) => l.id)).toEqual(['sig-1']);
    await port.ack('sig-1');
    expect(await port.list()).toEqual([]);
  });

  it('reads the inbox while somebody listens, for letters no event brought', async () => {
    vi.useFakeTimers();
    const c = client();
    const port = createAd4mLetterboxPort(c.fake, () => ME);
    const heard: string[] = [];
    const stop = port.subscribe((l) => heard.push(l.id));
    c.inbox.push(message(ALMA, LETTER_PREDICATE, { kind: 'message.line', body: {} }, 'sig-1'));
    await vi.advanceTimersByTimeAsync(INBOX_EVERY_MS);
    expect(heard).toEqual(['sig-1']);
    // Heard, but not yet acknowledged: the next read does not hand it on again.
    await vi.advanceTimersByTimeAsync(INBOX_EVERY_MS);
    expect(heard).toEqual(['sig-1']);
    stop();
    c.inbox.push(message(ALMA, LETTER_PREDICATE, { kind: 'message.line', body: {} }, 'sig-2'));
    await vi.advanceTimersByTimeAsync(INBOX_EVERY_MS * 2);
    expect(heard).toEqual(['sig-1']);
  });

  it('says it is not available where the executor refuses to read the inbox', async () => {
    expect(await createAd4mLetterboxPort(client({ refuses: true }).fake, () => ME).available!()).toBe(false);
    expect(await createAd4mLetterboxPort(client().fake, () => ME).available!()).toBe(true);
  });
});

describe('whether direct messages are offered', () => {
  afterEach(() => vi.unstubAllGlobals());

  const storing = (value: string | null) => ({ getItem: () => value });

  it('is off unless switched on', () => {
    vi.stubGlobal('localStorage', storing(null));
    expect(directMessagesSwitchedOn()).toBe(false);
    vi.stubGlobal('localStorage', storing('yes'));
    expect(directMessagesSwitchedOn()).toBe(false);
  });

  it('is on when switched on', () => {
    vi.stubGlobal('localStorage', storing('on'));
    expect(directMessagesSwitchedOn()).toBe(true);
  });

  it('is off where storage refuses to be read', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    expect(directMessagesSwitchedOn()).toBe(false);
  });
});
