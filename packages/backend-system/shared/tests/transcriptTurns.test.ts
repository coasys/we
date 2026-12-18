/**
 * Which of a conversation's records are turns, in what order, and a turn as a line of text — the one
 * answer interpretation and a transcript export both read.
 */
import { describe, expect, it } from 'vitest';

import { transcriptLine, turnsOf } from '../src/transcriptTurns';

describe('turnsOf', () => {
  it('reads the replies in each line’s thread as turns, each once, in the order they were said', () => {
    const reply = { id: 'r', text: 'yes', author: 'did:b', createdAt: 2_000, source: 'typed' };
    const turns = turnsOf([
      { id: 'q', text: 'lunch at 1?', author: 'did:a', createdAt: 1_000, source: 'spoken', thread: [reply] },
      reply,
    ]);
    expect(turns.map((turn) => turn.text)).toEqual(['lunch at 1?', 'yes']);
  });

  it('leaves out what nobody said: no text, no author, no time, or a source a person did not give', () => {
    const turns = turnsOf([
      { id: 'a', text: '  ', author: 'did:a', createdAt: 1, source: 'spoken' },
      { id: 'b', text: 'x', author: '', createdAt: 1, source: 'spoken' },
      { id: 'c', text: 'x', author: 'did:a', createdAt: 'not a date', source: 'spoken' },
      { id: 'd', text: 'A summary', author: 'did:bot', createdAt: 1 },
      { id: 'e', text: 'kept', author: 'did:a', createdAt: '2026-01-01T00:00:00.000Z', source: 'corrected' },
    ]);
    expect(turns).toEqual([
      { speaker: 'did:a', text: 'kept', timestamp: '2026-01-01T00:00:00.000Z', source: 'corrected' },
    ]);
  });

  it('breaks a tie in time by speaker, so two readers see one order', () => {
    const rows = [
      { id: '2', text: 'two', author: 'did:b', createdAt: 5, source: 'spoken' },
      { id: '1', text: 'one', author: 'did:a', createdAt: 5, source: 'spoken' },
    ];
    expect(turnsOf(rows).map((turn) => turn.text)).toEqual(['one', 'two']);
    expect(turnsOf([...rows].reverse()).map((turn) => turn.text)).toEqual(['one', 'two']);
  });
});

describe('the transcript line', () => {
  const nameFor = (did: string) => (did === 'did:key:anna' ? 'Anna' : did);

  it('marks what was not spoken, and only that', () => {
    const turn = { speaker: 'did:key:anna', text: 'hi', timestamp: 't' };
    expect(transcriptLine(turn, nameFor)).toBe('Anna, t: hi');
    expect(transcriptLine({ ...turn, source: 'typed' }, nameFor)).toBe('Anna, t (typed): hi');
    expect(transcriptLine({ ...turn, source: 'corrected' }, nameFor)).toBe('Anna, t (corrected): hi');
  });
});
