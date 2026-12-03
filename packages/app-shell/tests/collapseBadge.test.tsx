import { describe, expect, it } from 'vitest';

import { collapseBadgeText } from '../src/frameworks/solid/components/CollapseBadge';

describe('the collapse badge', () => {
  it('says how many cards a collapsed card hides', () => {
    expect(collapseBadgeText({ collapsed: true, hiddenCount: 3, childCount: 2 })?.text).toBe('+3');
    expect(collapseBadgeText({ hiddenCount: 1, childCount: 1 })?.title).toBe('Show the 1 card inside');
  });

  it('offers to collapse an open card that holds others', () => {
    expect(collapseBadgeText({ childCount: 2, hiddenCount: 0 })?.text).toBe('–');
  });

  it('draws nothing on a card that holds nothing', () => {
    expect(collapseBadgeText({ childCount: 0, hiddenCount: 0 })).toBeNull();
    expect(collapseBadgeText(undefined)).toBeNull();
  });
});
