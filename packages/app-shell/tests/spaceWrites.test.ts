/**
 * How a failed write to a space's record is said. What a write shows is the operation's prediction,
 * drawn on every read of the record (`spaceList.test.ts`, `spaceSettingsOperations.test.ts`).
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSpaceWrites } from '../src/shared/stores/space/writes';
import { reactivityPorts } from './support/engines';
import { spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  afterEach(() => vi.restoreAllMocks());

  it('says a space write that could not be stored, once, whatever it was', async () => {
    const h = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    const writes = createSpaceWrites(h.ctx);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    writes.reportSpaceSave('enabledViews', new Error('disk full'));
    expect(h.toasts.said).toEqual(['error: Could not save this change for the space.']);
  });
});
