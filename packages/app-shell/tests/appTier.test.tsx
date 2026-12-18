/**
 * What an installed app is drawn with.
 *
 * An app somebody installed is a stranger's work, drawn around every space: at the app tier, cut to
 * what they agreed to, with gestures enforced and the host asking before anything destructive. WE's
 * own parts it places are WE's, and drawn with WE's grants — which is what keeps the AI step of the
 * sign-in form working inside an app's own sign-in screen.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { appGrants, buildStrangerBag } from '@shared/bundles/appTier';
import { bootScreenTemplate, judgeBundle } from '@shared/bundles/judgeBundle';
import { hostPartTree, resolveParts } from '@shared/registries/moduleParts';
import { provideChromeBag } from '@shared/registries/templateBag';
import {
  APP_TIER,
  buildTemplateBag,
  CHROME_TIER,
  inspectTemplateSurface,
  PRE_SIGN_IN_TIER,
  SPACE_TIER,
  TEMPLATE_SURFACE,
} from '@shared/registries/templateSurface';
import { HostPartBody, placedInputs } from '@solid/components/HostPartBody';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { markState } from '@we/module-shared';
import { type AuthorshipLevel, markReactive, readBundle, runWithGesture, type SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import type { JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const installed = (groups: string[] | undefined, level: AuthorshipLevel = 'signed') => ({
  builtIn: (id: string) => id === 'shipped',
  granted: (id: string) => (id === 'theirs' && groups ? { groups, modules: [], recordTypes: [] } : undefined),
  authorship: (id: string) => (id === 'theirs' ? level : undefined),
});
const from = (bundle?: string) => (bundle ? { source: { bundle, version: '1', piece: 'app' } } : {});

describe('the tiers', () => {
  it('give an app everything chrome has but the backend’s administration, the editor and the host’s furniture', () => {
    expect(APP_TIER).not.toContain('runtime-admin');
    expect(APP_TIER).not.toContain('editor');
    expect(APP_TIER).not.toContain('chrome-only');
    expect([...APP_TIER, 'runtime-admin', 'editor', 'chrome-only'].sort()).toEqual([...CHROME_TIER].sort());
  });

  it('keep a person’s hosts out of an app: no host member is in a group the app tier holds', () => {
    const reachable = Object.entries(TEMPLATE_SURFACE.hostStore)
      .filter(([, spec]) => typeof spec === 'object' && APP_TIER.includes(spec.group))
      .map(([member]) => member);
    expect(reachable).toEqual([]);
  });

  it('give a sign-in screen only what signing in needs', () => {
    expect([...PRE_SIGN_IN_TIER].sort()).toEqual(['appearance', 'navigation', 'session']);
  });
});

describe('which groups the app in use is drawn with', () => {
  it('is chrome for an app not from a bundle', () => {
    expect(appGrants(from(), installed(undefined))).toBeNull();
  });

  it('is the whole app tier for a bundle the deployment builds in', () => {
    expect(appGrants(from('shipped'), installed(undefined))).toBe(APP_TIER);
  });

  it('is the app tier cut to what was agreed for a signed installed one', () => {
    expect(appGrants(from('theirs'), installed(['content', 'session', 'runtime-admin']))).toEqual([
      'content',
      'session',
    ]);
  });

  it('is the space tier for an app from the marketplace, whatever bundle it names', () => {
    expect(appGrants({ ...from('shipped'), _fromStranger: true }, installed(undefined))).toBe(SPACE_TIER);
    expect(appGrants({ ...from('theirs'), _fromStranger: true }, installed([...APP_TIER]))).toBe(SPACE_TIER);
    expect(appGrants({ _fromStranger: true }, installed(undefined))).toBe(SPACE_TIER);
  });

  it('is the space tier for an unsigned install, or one whose signature failed, whatever was agreed', () => {
    expect(appGrants(from('theirs'), installed(['content', 'session'], 'unverified'))).toBe(SPACE_TIER);
    // An install from before authorship was checked records no level, and reads as unverified.
    expect(
      appGrants(from('theirs'), {
        ...installed(['content', 'session']),
        authorship: () => undefined,
      }),
    ).toBe(SPACE_TIER);
  });

  it('is the space tier for an install with no grant on record', () => {
    expect(appGrants(from('theirs'), installed(undefined))).toBe(SPACE_TIER);
    expect(appGrants(from('removed'), installed(undefined))).toBe(SPACE_TIER);
  });
});

describe('what a placement hands one of WE’s parts', () => {
  const reading = (value: unknown) => markReactive(() => value);

  it('is the value a read answers, over WE’s own words', () => {
    expect(placedInputs('host.signIn.form', { unlockLabel: reading('Enter') })).toEqual({
      unlockLabel: 'Enter',
      passwordLabel: '',
    });
  });

  it('never a handler: the part keeps its own words rather than run the app’s code in chrome', () => {
    const handler = vi.fn(() => 'Enter');
    expect(placedInputs('host.signIn.form', { unlockLabel: handler })).toEqual({
      unlockLabel: 'Login',
      passwordLabel: '',
    });
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('an installed app’s bag', () => {
  const asked = <T,>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);

  function appBag(grants = APP_TIER) {
    const trustAgent = vi.fn();
    const confirmRemoval = vi.fn(async () => {});
    const switchAccount = vi.fn();
    const confirm = vi.fn(async () => true);
    const stores = {
      runtimeStore: { trustAgent, canAdminister: () => true },
      accountStore: { confirmRemoval, switchAccount },
    };
    return {
      bag: buildStrangerBag(stores, grants, { destructive: confirm, join: async () => true }),
      trustAgent,
      confirmRemoval,
      switchAccount,
      confirm,
    };
  }

  it('reaches only what a module marked public, as a space template does', () => {
    /*
      A module keeps the rest for its own panel, which the host draws with its own bag. An app drawn
      at the most an install may grant still sees only what the module marked — the Pocket's contents
      are the person's own, written into their private dataset.
    */
    const modules = {
      pocket: { open: markState(() => true, 'open'), gather: () => {}, refs: () => ['a'] },
    };
    const app = buildStrangerBag({ modules }, APP_TIER, { destructive: async () => true, join: async () => true })
      .modules as Record<string, Record<string, unknown>>;
    expect(Object.keys(app.pocket)).toEqual(['open']);
    const chrome = buildTemplateBag({ modules }, { grants: CHROME_TIER }).modules as Record<
      string,
      Record<string, unknown>
    >;
    expect(Object.keys(chrome.pocket).sort()).toEqual(['gather', 'open', 'refs']);
  });

  it('cannot read or answer the host’s own questions', () => {
    const shellStore = { pendingDestructive: () => null, confirmDestructive: () => {} };
    const layoutStore = { panelMaximised: () => false };
    const bag = buildStrangerBag({ shellStore, layoutStore }, APP_TIER, {
      destructive: async () => true,
      join: async () => true,
    });
    const weApp = bag.weApp as Record<string, Record<string, unknown>>;
    expect(weApp.chrome.pendingDestructive).toBeUndefined();
    expect(weApp.chrome.confirmDestructive).toBeUndefined();
    // What it needs to hide its own rail under a maximised panel, it still has.
    expect(weApp.layout.panelMaximised).toBeDefined();
  });

  it('reads the person’s spaces, and never how to reach one from outside', () => {
    /*
      WE's Settings shows a space's invite and guest links; an app drawing a list of spaces is handed
      the rows and not a way into every one of them, at the most an install may grant.
    */
    const spaceStore = {
      spaces: () => [{ id: 'ds-a', spaceId: 'garden', name: 'Garden', kind: 'shared' }],
      spaceInvites: () => ({ 'ds-a': { shareLink: 'https://we.example/space/garden', guestLink: '' } }),
    };
    const app = buildStrangerBag({ spaceStore }, APP_TIER, { destructive: async () => true, join: async () => true });
    expect((app.shell as Record<string, () => unknown[]>).spaces()).toHaveLength(1);
    expect((app.weApp as Record<string, Record<string, unknown>>).spaces.spaceInvites).toBeUndefined();
    const chrome = buildTemplateBag({ spaceStore }, { grants: CHROME_TIER });
    expect((chrome.weApp as Record<string, Record<string, () => unknown>>).spaces.spaceInvites()).toEqual(
      spaceStore.spaceInvites(),
    );
  });

  it('cannot reach weApp.runtime.trustAgent', () => {
    const { bag } = appBag();
    expect((bag.weApp as Record<string, Record<string, unknown>>).runtime.trustAgent).toBeUndefined();
  });

  it('asks the host before a destructive action, and runs it only when the person agrees', async () => {
    const { bag, confirm, confirmRemoval } = appBag();
    const session = (bag.weApp as Record<string, { confirmRemoval: () => Promise<void> }>).session;
    await asked(() => session.confirmRemoval());
    expect(confirm).toHaveBeenCalledWith('weApp.session.confirmRemoval', []);
    expect(confirmRemoval).toHaveBeenCalledTimes(1);
  });

  it('refuses an action nobody asked for', () => {
    const { bag, switchAccount } = appBag();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const session = (bag.weApp as Record<string, { switchAccount: (id: string) => void }>).session;
    session.switchAccount('other');
    expect(switchAccount).not.toHaveBeenCalled();
    asked(() => session.switchAccount('other'));
    expect(switchAccount).toHaveBeenCalledWith('other');
  });
});

const coasys = readBundle(
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../bundles/coasys.bundle.json'), 'utf-8')),
).bundle!;

describe('judging an installed app', () => {
  it('reports a reach for runtime-admin as blocked rather than granting it', () => {
    const judged = judgeBundle(
      {
        ...coasys,
        app: {
          ...coasys.app!,
          children: [
            { type: 'we-button', props: { onClick: { $invoke: 'weApp.runtime.trustAgent', args: ['did:x'] } } },
          ],
        },
      },
      {
        requiredBy: () => [],
        hasModule: () => true,
        moduleInstalled: () => true,
        moduleName: (id) => id,
        vocabulary: CORE_MANIFEST.entities,
      },
    );
    expect(judged.blocked).toContain('weApp.runtime.trustAgent');
    expect(judged.groups).not.toContain('runtime-admin');
  });
});

describe('Coasys’s sign-in screen, which places WE’s sign-in form', () => {
  const screen = bootScreenTemplate(coasys);

  it('reaches nothing past the pre-sign-in tier itself', () => {
    expect(inspectTemplateSurface(screen, PRE_SIGN_IN_TIER).blocked).toEqual([]);
  });

  it('places a form whose AI step the pre-sign-in tier could not draw', () => {
    const form = hostPartTree('host.signIn.form')!;
    const blocked = inspectTemplateSurface(form, PRE_SIGN_IN_TIER).blocked.map((reference) => reference.path);
    expect(blocked).toContain('weApp.ai.skipAiSetup');
    expect(inspectTemplateSurface(form, CHROME_TIER).blocked).toEqual([]);
  });

  it('still reaches the AI step: the form is drawn with the chrome bag', async () => {
    const skipAiSetup = vi.fn();
    const sessionStore = {
      signInStep: () => 'setUpAi',
      bootState: () => 'finishing',
      isGuest: () => false,
    };
    const modelAdminStore = {
      aiSetupOptions: () => ['skip'],
      skipAiSetup,
      finishAiSetup: () => {},
      localAi: () => ({}),
      aiModels: () => [],
    };
    const accountStore = { isFirstRun: () => true, activeAccount: () => null, accounts: () => [] };
    const templateStore = { brand: () => ({ name: 'Coasys', active: true }) };
    const stores = { sessionStore, modelAdminStore, accountStore, templateStore };

    const release = provideChromeBag(buildTemplateBag(stores as never, { grants: CHROME_TIER }) as never);
    try {
      // The screen at the pre-sign-in tier, its frames stood down to their children: what is tested is
      // which bag each part of the tree reads, not the frame around a placed part.
      const signIn = buildStrangerBag(stores, PRE_SIGN_IN_TIER, {
        destructive: async () => true,
        join: async () => true,
      });
      expect((signIn.weApp as Record<string, unknown>).ai).toEqual({});
      const registry = {
        ...chromeComponentRegistry,
        PartFrame: (props: { children?: JSX.Element }) => <>{props.children}</>,
        HostPartBody,
      };
      const { meta: _meta, ...node } = screen;
      const resolved = resolveParts(node as SchemaNode) as SchemaNode;
      const { container } = render(() => (
        <RenderSchema node={resolved as never} stores={signIn as never} registry={registry as never} />
      ));
      const button = await vi.waitFor(() => {
        const found = [...container.querySelectorAll('we-button')].find((el) =>
          el.textContent?.includes('Skip for now'),
        );
        expect(found).toBeDefined();
        return found!;
      });
      fireEvent.click(button);
      expect(skipAiSetup).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });
});
