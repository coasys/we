/**
 * Whether an executor serves the page.
 *
 * The probe runs against a stubbed `fetch` and `localStorage`, so what is tested is what an executor,
 * a dev server and a static host answer.
 */
import { getLocal } from '@coasys/ad4m-connect/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ownExecutor } from './ownExecutor';

const ORIGIN = 'https://executor.example.test';

const store = new Map<string, string>();

/** What the origin answers on `/api/v1/health`. */
function answering(body: string, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status })),
  );
}

beforeEach(() => {
  store.clear();
  const window = { location: { origin: ORIGIN } } as { location: { origin: string }; self?: unknown; top?: unknown };
  window.self = window;
  window.top = window;
  vi.stubGlobal('window', window);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the page origin', () => {
  it('takes the origin when it is an executor, and stores nothing itself', async () => {
    answering('{"status":"ok"}');
    expect(await ownExecutor()).toBe(ORIGIN);
    expect(getLocal('ad4m-url')).toBeNull();
  });

  it.each([
    ['a dev server or static host answering its page', '<!doctype html><title>WE</title>', 200],
    ['a host with no such path', 'Not found', 404],
    ['some other health check', '{"status":"starting"}', 200],
  ])('takes nothing from %s', async (_, body, status) => {
    answering(body, status);
    expect(await ownExecutor()).toBeNull();
  });

  it('asks nothing where the app is embedded in another', async () => {
    answering('{"status":"ok"}');
    (window as unknown as { top: unknown }).top = {};
    expect(await ownExecutor()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
