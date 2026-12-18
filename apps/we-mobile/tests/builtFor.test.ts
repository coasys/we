/**
 * The phone app ships `apps/we-web/dist`, which holds whichever seed was built last: it must be able to
 * tell a build for its own seed from any other, so it never packages WE's page as the Coasys phone app.
 */
import { describe, expect, it } from 'vitest';

import { builtFor } from '../scripts/builtFor.mjs';

const page = (title: string) => `<!doctype html><head><title>${title}</title></head>`;
const seed = (productName: string) => ({ desktop: { productName } });

describe('builtFor', () => {
  it("knows a build by the seed's product name in its title", () => {
    expect(builtFor(page('Coasys'), seed('Coasys'))).toBe(true);
    expect(builtFor(page('WE'), seed('Coasys'))).toBe(false);
    expect(builtFor('<!doctype html>', seed('Coasys'))).toBe(false);
  });

  it('reads a name as the build writes it, escaped', () => {
    expect(builtFor(page('A &#38; B'), seed('A & B'))).toBe(true);
  });

  it("expects WE's own title from a seed that names no product", () => {
    expect(builtFor(page('WE'), {})).toBe(true);
    expect(builtFor(page('Coasys'), {})).toBe(false);
  });
});
