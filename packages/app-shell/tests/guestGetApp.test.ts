/**
 * The pointer a guest on the web is given to the desktop or phone app.
 *
 * The seed's `appDownloadUrl` reaches templates as `weApp.session.appDownloadUrl`; Settings shows a
 * guest one quiet line above Log out, and both sign-out questions carry the same sentence and link.
 * Nothing here says a guest's posts move to the app, because they cannot.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { settingsTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

import { createCredential } from '../src/shared/credential';
import { createFirstScreen } from '../src/shared/firstScreen';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { provideSeed } from '../src/shared/seedRegistry';
import { createSessionStore } from '../src/shared/stores/SessionStore';
import type { WeSeedFile } from '../src/types/seed';
import { reactivityPorts } from './support/engines';

type Node = Record<string, unknown>;

/** Every object in a tree, whatever holds it. */
function* all(value: unknown): Generator<Node> {
  if (Array.isArray(value)) for (const v of value) yield* all(v);
  else if (value && typeof value === 'object') {
    yield value as Node;
    for (const v of Object.values(value)) yield* all(v);
  }
}

const text = (value: unknown) => JSON.stringify(value);

describe('the guest pointer in Settings', () => {
  const nodes = [...all(settingsTemplate)];
  const guestModal = nodes.find((n) => n.type === '$if' && text(n).includes('Sign out of this guest account?'));

  it('puts one dismissible line above Log out, for guests only', () => {
    const line = nodes.find(
      (n) =>
        n.type === '$if' &&
        text((n.props as Node)?.condition) === text({ $: 'weApp.session.isGuest && !local.guestGetAppDismissed' }),
    );
    expect(line).toBeDefined();
    expect(text(line)).toContain('weApp.session.appDownloadUrl');
    expect(text(line)).toContain('"aria-label":"Dismiss"');
    expect(text(line)).toContain('"$setLocal":"guestGetAppDismissed"');
    const owner = nodes.find((n) => (n.$localState as Node | undefined)?.guestGetAppDismissed);
    expect(owner?.$localState).toMatchObject({ guestGetAppDismissed: { type: 'boolean', initial: false } });
  });

  it('adds the sentence and the link to the guest sign-out question, before its buttons', () => {
    expect(guestModal).toBeDefined();
    const modal = text(guestModal);
    expect(modal).toContain(
      'To have an identity of your own on all your devices, get the ${appearance.brand.name} app.',
    );
    expect(modal).toContain('"href":{"$":"weApp.session.appDownloadUrl"},"target":"_blank"');
    expect(modal.indexOf('weApp.session.appDownloadUrl')).toBeLessThan(modal.indexOf('Sign out anyway'));
  });

  it('draws the link only when there is an address, and never promises that anything moves', () => {
    const link = nodes.find((n) => n.type === 'we-link' && text(n).includes('appDownloadUrl'));
    expect(link).toBeDefined();
    const wrapper = nodes.find((n) => n.type === '$if' && (n.props as Node)?.then === link);
    expect(text((wrapper?.props as Node).condition)).toBe('{"$":"weApp.session.appDownloadUrl"}');
    const pointer = nodes.filter(
      (n) => text(n).includes('get the ${appearance.brand.name} app') && !Array.isArray(n.children),
    );
    expect(pointer.length).toBeGreaterThan(0);
    for (const n of pointer) expect(text(n)).not.toMatch(/\b(move|transfer|import)\b/i);
  });
});

describe.each(reactivityPorts)('sessionStore.appDownloadUrl under %s', (_name, makePort) => {
  const make = () => {
    const reactivity = makePort();
    let store!: ReturnType<typeof createSessionStore>;
    reactivity.root(() => {
      store = createSessionStore({
        reactivity,
        platform: createTestPlatform() as never,
        backend: { initialize: () => Promise.reject(new Error('unused')) } as never,
        credential: createCredential(reactivity),
        firstScreen: createFirstScreen({ signal: reactivity.signal }),
        accountStore: { switchingTo: () => null, creating: () => false },
      });
    });
    return store;
  };
  const seedWith = (extra: Partial<WeSeedFile>) =>
    provideSeed({ project: { name: 't' }, apps: [], ...extra } as unknown as WeSeedFile);

  it('is the seed’s address, trimmed', () => {
    const store = make();
    seedWith({ appDownloadUrl: '  https://example.org/get-the-app ' });
    expect(store.appDownloadUrl()).toBe('https://example.org/get-the-app');
  });

  it('is empty when the seed names none', () => {
    const store = make();
    seedWith({});
    expect(store.appDownloadUrl()).toBe('');
  });
});

describe('validate:seed and appDownloadUrl', () => {
  const run = (appDownloadUrl: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'we-seed-'));
    const file = join(dir, 'seed.json');
    writeFileSync(file, JSON.stringify({ project: { name: 't', version: '0.0.0' }, apps: [], appDownloadUrl }));
    const out = spawnSync('node', [join(__dirname, '..', '..', '..', 'scripts', 'validate-seed.cjs')], {
      env: { ...process.env, WE_SEED: file },
      encoding: 'utf8',
    });
    return out.stdout + out.stderr;
  };

  it('accepts a web address', () => {
    expect(run('https://example.org/get-the-app')).toContain('appDownloadUrl is a web address');
  });

  it('refuses something that is not one', () => {
    expect(run('not a url')).toContain('appDownloadUrl is not an address');
    expect(run('javascript:alert(1)')).toContain('appDownloadUrl must be an http(s) address');
  });
});
