/**
 * The router state both route stores sit on — the path and query the router reports, written only
 * when they differ; the segments and page they make; a lent `navigate` taken back only by its own
 * lender; and the address a navigation asks for — under every engine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRouterState, navigationTarget } from '../src/shared/stores/routerState';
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
      routerOptions: { replace: true },
    });
  });

  it('joins a written query onto one already in the path, and says a fresh one is fresh', () => {
    expect(navigationTarget('/a?x=1', { query: { y: 2 }, fresh: true }, '/', 0)).toEqual({
      path: '/a?x=1&y=2',
      fresh: true,
      routerOptions: undefined,
    });
  });
});
