/**
 * The grant check the ports run on the capabilities Connect hands them.
 *
 * Worth testing because the failure is silent in both directions and neither shows up as an error: a
 * check that under-reports hides working controls, one that over-reports offers controls the
 * executor refuses. The bug that started this returned "unready" for every transcription model and
 * surfaced as "no model is installed" — a confident wrong answer, which is the shape of mistake this
 * whole file is defending against. Reading the grant out of the token is Connect's own job now
 * (`core.capabilities`); this is the check over what it answers.
 */
import { describe, expect, it } from 'vitest';

import { createCapabilityCheck } from '../src/capabilities';

const AI = 'artificial intelligence';

describe('createCapabilityCheck', () => {
  it('assumes permitted when the grant is unknown', () => {
    const granted = createCapabilityCheck(null);
    expect(granted(AI, 'READ')).toBe(true);
    expect(granted(AI, 'DELETE')).toBe(true);
  });

  it('refuses everything for an explicitly empty grant', () => {
    // Distinct from null: the token said, in as many words, that it holds nothing.
    const granted = createCapabilityCheck([]);
    expect(granted(AI, 'READ')).toBe(false);
  });

  it('matches domain and verb exactly', () => {
    const granted = createCapabilityCheck([{ with: { domain: AI, pointers: ['*'] }, can: ['READ', 'PROMPT'] }]);

    expect(granted(AI, 'READ')).toBe(true);
    expect(granted(AI, 'PROMPT')).toBe(true);
    expect(granted(AI, 'UPDATE')).toBe(false);
    expect(granted('language', 'READ')).toBe(false);
  });

  it('honours wildcards on either side', () => {
    expect(createCapabilityCheck([{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }])(AI, 'READ')).toBe(true);
    expect(createCapabilityCheck([{ with: { domain: AI, pointers: ['*'] }, can: ['*'] }])(AI, 'DELETE')).toBe(true);
  });

  it('does not confuse the AI domain with the word "ai"', () => {
    // The executor's constant is the phrase, not the abbreviation. Spelling it `ai` here would read
    // as "not granted" against every real token and quietly hide the section.
    const granted = createCapabilityCheck([{ with: { domain: AI, pointers: ['*'] }, can: ['READ'] }]);
    expect(granted('ai', 'READ')).toBe(false);
    expect(granted(AI, 'READ')).toBe(true);
  });

  it('reproduces the grant AD4M actually issues a hosted user', () => {
    // Straight from `get_user_default_capabilities`: read and use, never administer.
    const granted = createCapabilityCheck([
      { with: { domain: AI, pointers: ['*'] }, can: ['READ'] },
      { with: { domain: AI, pointers: ['*'] }, can: ['CREATE'] },
      { with: { domain: AI, pointers: ['*'] }, can: ['PROMPT'] },
      { with: { domain: AI, pointers: ['*'] }, can: ['TRANSCRIBE'] },
    ]);

    expect(granted(AI, 'READ')).toBe(true);
    expect(granted(AI, 'TRANSCRIBE')).toBe(true);
    expect(granted(AI, 'UPDATE')).toBe(false);
    expect(granted(AI, 'DELETE')).toBe(false);
  });
});
