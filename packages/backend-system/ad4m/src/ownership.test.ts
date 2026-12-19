import { describe, expect, it } from 'vitest';

import { isOwnPerspective } from './ownership';

const ME = 'did:key:z6MkOperator';
const HOSTED = 'did:key:z6MkHostedUser';

describe('isOwnPerspective', () => {
  it('keeps a perspective with no owners', () => {
    expect(isOwnPerspective(undefined, ME)).toBe(true);
    expect(isOwnPerspective(null, ME)).toBe(true);
    expect(isOwnPerspective([], ME)).toBe(true);
  });

  it('keeps a perspective this agent owns, alone or with others', () => {
    expect(isOwnPerspective([ME], ME)).toBe(true);
    expect(isOwnPerspective([HOSTED, ME], ME)).toBe(true);
  });

  it("hides a hosted user's perspective from the operator", () => {
    expect(isOwnPerspective([HOSTED], ME)).toBe(false);
  });

  it('hides nothing when the own DID is unknown', () => {
    expect(isOwnPerspective([HOSTED], null)).toBe(true);
  });
});
