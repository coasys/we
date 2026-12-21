/**
 * Which tracks a grid writes: its own props first, then the template's `gridColumns`, and one column
 * only when neither names any.
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { Grid } from './Grid.solid';
import type { GridProps } from './Grid.types';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

function tracks(props: Partial<GridProps>): string {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <Grid {...(props as GridProps)} />, host);
  return (host.firstElementChild as HTMLElement).style.getPropertyValue('grid-template-columns');
}

describe('Grid tracks', () => {
  it('is one column when nothing names its tracks', () => {
    expect(tracks({})).toBe('repeat(1, 1fr)');
  });

  it('keeps the tracks a template wrote with gridColumns', () => {
    expect(tracks({ gridColumns: 'repeat(3, 1fr) auto' })).toBe('repeat(3, 1fr) auto');
  });

  it('lets its own columns prop win over gridColumns', () => {
    expect(tracks({ columns: 2, gridColumns: 'repeat(3, 1fr) auto' })).toBe('repeat(2, 1fr)');
  });
});
