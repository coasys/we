/**
 * The router state both route stores sit on — the path and query the router reports, written only
 * when they differ; the segments and page they make; a lent `navigate` taken back only by its own
 * lender; and the address a navigation asks for — under every engine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRouterState, navigationTarget, withKeptParams } from '../src/shared/stores/routerState';
import { reactivityPorts } from './support/engines';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('wakes nothing for a report that repeats the path or the query', () => {
    const reactivity = makePort();
    const router = createRouterState(reactivity, { path: '/a', params: { id: 'x' }, notReady: 'not yet' });
    const seen: string[] = [];
    const dispose = reactivity.root(() => {
      reactivity.effect(() => void seen.push(`${router.currentPath()}?${JSON.stringify(router.params())}`));
    });
    router.setCurrentPath('/a');
    router.setParams({ id: 'x' });
    router.setParams({ id: 'y' });
    router.setCurrentPath('/b');
    expect(seen).toEqual(['/a?{"id":"x"}', '/a?{"id":"y"}', '/b?{"id":"y"}']);
    dispose();
  });

  it('makes the segments and the page from what was reported', () => {
    const reactivity = makePort();
    const router = createRouterState(reactivity, { path: '/space/s1/board', params: {}, notReady: 'not yet' });
    let page!: () => string;
    let segments!: () => string[];
    const dispose = reactivity.root(() => {
      page = router.page;
      segments = router.segments;
    });
    expect(segments()).toEqual(['space', 's1', 'board']);
    expect(page()).toBe('/space/s1/board');
    router.setParams({ id: 'scheme://obj/1', sort: 'new' });
    expect(page()).toBe('/space/s1/board?id=scheme://obj/1');
    dispose();
  });

  it('goes through the lent navigate, warns without one, and is taken back only by its lender', () => {
    const reactivity = makePort();
    const router = createRouterState(reactivity, { path: '/', params: {}, notReady: 'not yet' });
    router.go('/x');
    expect(warn).toHaveBeenCalledWith('not yet');
    const first = vi.fn();
    const second = vi.fn();
    const takeFirst = router.provideNavigate(first);
    router.provideNavigate(second);
    takeFirst();
    router.go('/y', { replace: true });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('/y', { replace: true });
  });
});

describe('the address a navigation asks for', () => {
  it('resolves the path and writes the query, leaving the rest to the router', () => {
    expect(
      navigationTarget('./board', { query: { id: 'scheme://obj/1' }, replace: true }, '/space/s1/home', 2),
    ).toEqual({
      path: '/space/s1/board?id=scheme://obj/1',
      fresh: false,
      stated: true,
      routerOptions: { replace: true },
    });
  });

  it('joins a written query onto one already in the path, and says a fresh one is fresh', () => {
    expect(navigationTarget('/a?x=1', { query: { y: 2 }, fresh: true }, '/', 0)).toEqual({
      path: '/a?x=1&y=2',
      fresh: true,
      stated: true,
      routerOptions: undefined,
    });
  });

  it('says a query of empty values is stated, so it clears rather than restores', () => {
    // `{ q: '' }` writes nothing, but it is not a bare path: it takes `q` away.
    expect(navigationTarget('/home', { query: { q: '' } }, '/home', 0)).toMatchObject({ path: '/home', stated: true });
    expect(navigationTarget('/home', undefined, '/', 0)).toMatchObject({ path: '/home', stated: false });
  });
});

describe('the parameters a space keeps', () => {
  const here = '/space/abc/workflows';

  it('carries a kept parameter and every view slot choice to another page of the same space', () => {
    expect(
      withKeptParams('/space/abc/person?did=x', here, { view: 'canvas', 'view-flow': 'chart', card: '1' }, ['view']),
    ).toBe('/space/abc/person?did=x&view=canvas&view-flow=chart');
  });

  it('leaves a parameter the target names itself, even empty', () => {
    expect(withKeptParams('/space/abc/?view=', here, { view: 'canvas' }, ['view'])).toBe('/space/abc/?view=');
  });

  it('keeps nothing on the way out of the space', () => {
    expect(withKeptParams('/space/other/', here, { view: 'canvas' }, ['view'])).toBe('/space/other/');
    expect(withKeptParams('/settings', here, { view: 'canvas' }, ['view'])).toBe('/settings');
  });

  it('returns the path as it is when there is nothing to keep', () => {
    expect(withKeptParams('/space/abc/dna', here, { card: '1' }, ['view'])).toBe('/space/abc/dna');
  });
});
