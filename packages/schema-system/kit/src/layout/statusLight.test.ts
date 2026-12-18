/** A status light: the tone's dot inside its tint, unlit when the tone is empty. */
import { describe, expect, it } from 'vitest';

import { statusLight } from './statusLight.ts';

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };

describe('a status light', () => {
  it('draws the tone as a dot inside a halo of its tint', () => {
    const light = statusLight({ tone: 'success' }) as Node;
    expect(light.props).toMatchObject({
      width: '14px',
      height: '14px',
      r: 'full',
      bg: { $: "('success') ? ('success') + '-soft' : 'transparent'" },
    });
    expect(light.children?.[0].props).toMatchObject({
      width: '8px',
      bg: { $: "('success') ? ('success') : 'text-faint'" },
    });
    expect(light.props).not.toHaveProperty('role');
  });

  it('follows a live tone, larger where it leads a card, and names itself when asked', () => {
    const light = statusLight({ tone: { $: 'sync.tone' }, size: 'lg', label: 'Synced' }) as Node;
    expect(light.props).toMatchObject({ width: '18px', role: 'img', 'aria-label': 'Synced' });
    expect(light.props?.bg).toEqual({ $: "(sync.tone) ? (sync.tone) + '-soft' : 'transparent'" });
    expect(light.children?.[0].props?.width).toBe('12px');
  });
});
