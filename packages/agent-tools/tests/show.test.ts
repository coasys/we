/**
 * `show` offers a button to a record. A template or a theme is not one to open: it is the screen the
 * person is already looking at, and opened as a record it showed a blank page in the space's place.
 */
import { describe, expect, it } from 'vitest';

import { showToolset } from '../src/session/show';

describe('show', () => {
  it('offers a button to a record', async () => {
    const answer = await showToolset.call('show', { entity: 'TaskBlock', id: 't1', label: 'Open the task' });
    expect(answer.actions).toEqual([{ kind: 'open', ref: 'we:./TaskBlock/t1', label: 'Open the task' }]);
  });

  it.each(['Template', 'Theme'])('offers nothing for a %s, and says what to do instead', async (entity) => {
    const answer = await showToolset.call('show', { entity, id: 'x', label: 'Open the page' });
    expect(answer.actions ?? []).toEqual([]);
    expect(answer.text).toMatch(/^Error: .*on the person's screen already.*point_at/);
  });
});
