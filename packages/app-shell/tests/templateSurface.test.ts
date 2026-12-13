/**
 * The trust boundary, guarded.
 *
 * `templateSurface.ts` is an allowlist that lives beside the thing it allows, which is the shape
 * that always rots: someone adds a store member, nobody classifies it, and it is either silently
 * exposed or silently missing depending on which way the default falls. Here the default is
 * "absent", so drift fails closed — but a member that should have been template vocabulary and is
 * quietly missing is its own bug, and neither is something to find out about from a user.
 *
 * So the interfaces are read off the source and every member must be accounted for. Adding one to a
 * store fails this until it is classified, which is the only way an allowlist stays true.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RENDERER_BINDING_NAMES } from '@we/backend-shared';
import { markAction, markState } from '@we/module-shared';
import { REACTIVE_ACCESSOR, runWithGesture } from '@we/schema-shared';
import { vi } from 'vitest';
import { beforeEach, describe, expect, it } from 'vitest';

import type { CapabilityGroup } from '../src/shared/registries/templateSurface';
import {
  APP_TIER,
  buildTemplateBag,
  CAPABILITY_GROUPS,
  CHROME_TIER,
  CONTRACT_HOMES,
  inspectTemplateSurface,
  SPACE_TIER,
  TEMPLATE_SURFACE,
} from '../src/shared/registries/templateSurface';

const here = dirname(fileURLToPath(import.meta.url));
/*
  Every store lives in `shared/stores/`, on the reactivity port; the Solid half keeps only the hook
  that reaches them. Read as a list so a second home for stores is one entry here.
*/
const storeDirs = [join(here, '../src/shared/stores')];

/** Members declared on each `export interface …Store`, read from the source. */
function declaredMembers(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of storeDirs.flatMap((dir) => readdirSync(dir).map((name) => join(dir, name)))) {
    if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
    const source = readFileSync(file, 'utf8');
    const match = /export interface (\w+Store) \{([\s\S]*?)\n\}/.exec(source);
    if (!match) continue;
    const [, name, body] = match;
    // Two-space indent is a member of this interface; deeper is a member of a nested object type.
    const members = [...body.matchAll(/^ {2}(\w+)\??\s*[:(]/gm)].map((m) => m[1]);
    const key = name[0].toLowerCase() + name.slice(1);
    found.set(key, [...new Set(members)]);
  }
  return found;
}

const declared = declaredMembers();

describe('the surface manifest describes the stores that exist', () => {
  it('reads a non-trivial set of stores, so the checks below mean something', () => {
    // Guards the guard: a renamed interface or a moved directory would otherwise make every
    // assertion below pass by finding nothing at all.
    expect(declared.size).toBeGreaterThanOrEqual(20);
    expect(declared.get('spaceStore')?.length).toBeGreaterThan(30);
    // And from the shared half, where converted stores live.
    expect(declared.get('sessionStore')?.length).toBeGreaterThan(20);
  });

  it('classifies every member of every store', () => {
    const unclassified: string[] = [];
    for (const [store, members] of declared) {
      const spec = TEMPLATE_SURFACE[store];
      if (!spec) {
        unclassified.push(`${store}: the whole store is unclassified`);
        continue;
      }
      for (const member of members) {
        if (!(member in spec)) unclassified.push(`${store}.${member}`);
      }
    }
    expect(unclassified).toEqual([]);
  });

  it('classifies nothing that no longer exists', () => {
    const stale: string[] = [];
    for (const [store, spec] of Object.entries(TEMPLATE_SURFACE)) {
      const members = declared.get(store);
      if (!members) continue; // `record` is assembled in the provider, not declared as an interface.
      for (const member of Object.keys(spec)) {
        if (!members.includes(member)) stale.push(`${store}.${member}`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('names a real group for every classified member', () => {
    const groups = new Set(Object.keys(CAPABILITY_GROUPS));
    for (const [store, spec] of Object.entries(TEMPLATE_SURFACE)) {
      for (const [member, value] of Object.entries(spec)) {
        if (value === 'wiring') continue;
        expect(groups, `${store}.${member}`).toContain(value.group);
      }
    }
  });
});

describe('what the space tier can reach', () => {
  /** A stand-in bag with one member per classified name, so filtering is observable. */
  const fakeStores = Object.fromEntries(
    Object.entries(TEMPLATE_SURFACE).map(([store, spec]) => [
      store,
      Object.fromEntries(Object.keys(spec).map((member) => [member, () => member])),
    ]),
  );

  const spaceBag = buildTemplateBag(fakeStores, { grants: SPACE_TIER });
  const chromeBag = buildTemplateBag(fakeStores, { grants: CHROME_TIER });

  // The owner is every segment but the last: `weApp.chrome.copy` is `copy` in `bag.weApp.chrome`.
  const reaches = (bag: Record<string, unknown>, path: string) => {
    const segments = path.split('.');
    const member = segments.pop()!;
    const owner = segments.reduce<unknown>(
      (at, segment) => (at as Record<string, unknown> | undefined)?.[segment],
      bag,
    );
    return member in ((owner ?? {}) as Record<string, unknown>);
  };

  it('lends the clipboard to chrome and not to a community template', () => {
    // Chrome's copy buttons call it — unclassified, the bag dropped it and they did nothing at all.
    // A space template could show one thing and copy another, so it waits for a decision.
    expect(reaches(chromeBag, 'weApp.chrome.copy')).toBe(true);
    expect(reaches(spaceBag, 'weApp.chrome.copy')).toBe(false);
  });

  it('keeps a space’s invite links off the clipboard of anything but WE’s own chrome', () => {
    // Held by every space template, they put another space's invite link on the clipboard on a press.
    const appBag = buildTemplateBag(fakeStores, { grants: APP_TIER });
    for (const path of ['weApp.spaces.copyShareLink', 'weApp.spaces.copyGuestLink', 'weApp.spaces.spaceInvites']) {
      expect(reaches(chromeBag, path), path).toBe(true);
      expect(reaches(spaceBag, path), path).toBe(false);
      expect(reaches(appBag, path), path).toBe(false);
    }
  });

  it('cannot reach the things that made this necessary', () => {
    // Every one of these was reachable from a marketplace template before this existed.
    for (const path of [
      'weApp.runtime.trustAgent',
      'weApp.runtime.importDatabase',
      'weApp.runtime.restartExecutor',
      'accountStore.removeAccount',
      'weApp.session.logout',
      'weApp.spaces.removeSpace',
      'weApp.templates.deleteTemplate',
      'weApp.themes.deleteTheme',
      'profileStore.updateOwnProfile',
    ]) {
      expect(reaches(spaceBag, path), path).toBe(false);
    }
  });

  it('cannot reach a credential or a backend handle at any tier', () => {
    // The exfiltration path: `agentSettings` carries the Claude API key, and the dataset handles are
    // what a `$query`'s `dataset` option resolves against — so leaving those would be the same leak
    // by another route.
    for (const path of [
      'sessionStore.token',
      'sessionStore.port',
      'sessionStore.serverUrl',
      'sessionStore.backendPorts',
      'datasetStore.agentSettings',
    ]) {
      expect(reaches(spaceBag, path), `space: ${path}`).toBe(false);
      expect(reaches(chromeBag, path), `chrome: ${path}`).toBe(false);
    }
  });

  it('offers no action a template could hand a password to, at any tier', () => {
    // The host's password field holds what is typed; these two take a password as an argument, so a
    // field a template drew itself could feed them. Signing in is `unlock`, which takes nothing.
    for (const path of ['sessionStore.login', 'sessionStore.createAgent']) {
      expect(reaches(spaceBag, path), `space: ${path}`).toBe(false);
      expect(reaches(chromeBag, path), `chrome: ${path}`).toBe(false);
    }
    expect(reaches(chromeBag, 'weApp.session.unlock')).toBe(true);
    expect(reaches(chromeBag, 'weApp.session.credentialEntered')).toBe(true);
  });

  it('keeps the agent root dataset for chrome, and away from a space', () => {
    /*
      A handle to the agent's own dataset is what a `$query`'s `dataset` resolves against, and
      `AgentSettings` — which lives there — carries the Claude API key. So a space's template must
      not hold one.

      Chrome must, though: the settings page marks which row in the datasets list is your root by
      comparing ids against it. Grouping it with the credentials meant it was unreachable
      everywhere, and that switch quietly stopped working.
    */
    expect(reaches(spaceBag, 'weApp.spaces.rootDataset')).toBe(false);
    expect(reaches(chromeBag, 'weApp.spaces.rootDataset')).toBe(true);
  });

  it('can still render and take part in a space', () => {
    for (const path of [
      'spaceSettings.currentSpace',
      'workflows.move',
      'identity.memberDids',
      'weApp.spaces.firstScreenOpen',
      'identity.markRead',
      'presence.onlineHere',
      'navigation.navigate',
      'navigation.setParam',
      'identity.profiles',
      'record.create',
    ]) {
      expect(reaches(spaceBag, path), path).toBe(true);
    }
  });

  it('gives chrome what it needs to be the app', () => {
    for (const path of [
      'weApp.runtime.trustAgent',
      'weApp.session.switchAccount',
      'weApp.spaces.removeSpace',
      'weApp.templates.installFromMarketplace',
      'weApp.themes.setCurrentTheme',
      'shell.startFork',
    ]) {
      expect(reaches(chromeBag, path), path).toBe(true);
    }
  });

  it('carries every renderer binding the host supplies into a space template, by getter', () => {
    // A binding dropped here is a feature silently off in every template: `$modelsPending` was, and
    // a reload reported a space's own models missing while they were still being read.
    let reads = 0;
    const host: Record<string, unknown> = {};
    for (const name of RENDERER_BINDING_NAMES)
      Object.defineProperty(host, name, {
        enumerable: true,
        get: () => {
          reads++;
          return () => name;
        },
      });
    const bag = buildTemplateBag(host, { grants: SPACE_TIER });
    expect(reads, 'a binding was read while the bag was built, pinning its pre-connect value').toBe(0);
    for (const name of RENDERER_BINDING_NAMES) {
      expect((bag[name] as (() => string) | undefined)?.(), name).toBe(name);
    }
  });

  it('reads a store member held behind a getter afresh, as the template on screen is', () => {
    // A live document may hand out a new tree per edit; read once at build, the bag would keep the first.
    let shown = { id: 'first' };
    const templateStore = {
      get currentTemplate() {
        return shown;
      },
    };
    const bag = buildTemplateBag({ templateStore }, { grants: SPACE_TIER }) as unknown as {
      weApp: { templates: typeof templateStore };
    };
    shown = { id: 'second' };
    expect(bag.weApp.templates.currentTemplate.id).toBe('second');
  });

  it('never puts host wiring in either bag', () => {
    for (const [store, spec] of Object.entries(TEMPLATE_SURFACE)) {
      for (const [member, value] of Object.entries(spec)) {
        if (value !== 'wiring') continue;
        expect(reaches(chromeBag, `${store}.${member}`), `${store}.${member}`).toBe(false);
      }
    }
  });
});

describe('destructive actions', () => {
  it('can be refused by the host without the template knowing how', () => {
    const removed: string[] = [];
    const asked: string[] = [];
    const bag = buildTemplateBag(
      {
        spaceStore: {
          removeSpace: (id: string) => removed.push(id),
          copyShareLink: () => removed.push('read'),
        },
      },
      {
        grants: CHROME_TIER,
        onDestructive: (path) => {
          asked.push(path);
          return false;
        },
      },
    );

    const spaceStore = (bag.weApp as Record<string, Record<string, (arg: string) => unknown>>).spaces;
    spaceStore.removeSpace('space-1');
    spaceStore.copyShareLink('x');

    // The guard is consulted for the destructive one and nothing else, and refusing means the
    // method never runs — the template gets `REFUSED`, which `$invoke` treats as the nothing any
    // action it cannot reach answers.
    expect(asked).toEqual(['weApp.spaces.removeSpace']);
    expect(removed).toEqual(['read']);
  });
});

describe('space-configuring actions are pinned to the space on screen', () => {
  /*
    Every one of these takes the space as a trailing optional argument, omitted meaning "here". The
    default is right for a template and the argument is not: it is the difference between "this
    community's template configures this community" and "any space you visit can rename every other
    space you are in". The tier grants the action; this is what makes granting it safe.
  */
  const calls: unknown[][] = [];
  const record =
    (..._names: string[]) =>
    (...args: unknown[]) => {
      calls.push(args);
    };

  const bag = buildTemplateBag(
    {
      spaceStore: {
        setMyModuleSetting: record(),
        setModuleVisible: record(),
        setViewVisible: record(),
      },
    },
    { grants: SPACE_TIER },
  );
  const spaceSettings = bag.spaceSettings as Record<string, (...args: unknown[]) => unknown>;

  beforeEach(() => {
    calls.length = 0;
  });

  it('drops a spaceUuid a template tries to name', () => {
    spaceSettings.setModuleVisible('call', false, 'someone-elses-space');
    expect(calls).toEqual([['call', false]]);
  });

  it('keeps every argument the action legitimately takes', () => {
    spaceSettings.setMyModuleSetting('call', 'video', true, 'someone-elses-space');
    expect(calls).toEqual([['call', 'video', true]]);
  });

  it('leaves an ordinary call untouched', () => {
    spaceSettings.setViewVisible('cards', false);
    spaceSettings.setModuleVisible('call', true);
    expect(calls).toEqual([
      ['cards', false],
      ['call', true],
    ]);
  });

  /*
    The chrome tier holds `space-admin`, which is this restriction's own sentence negated: "change
    settings in spaces other than this one". Settings' per-space page is what that grant is for — it
    configures a space you are not standing in, naming it by the row that was clicked. Truncated
    there, every control on the page wrote to whichever space was on screen instead, which is worse
    than refusing: it silently renamed the wrong space and reported success.
  */
  it('lets a bag granted space-admin name the space it means', () => {
    const chrome = buildTemplateBag(
      { spaceStore: { setModuleVisible: record(), setMyModuleSetting: record() } },
      {
        grants: CHROME_TIER,
      },
    ).spaceSettings as Record<string, (...args: unknown[]) => unknown>;

    chrome.setModuleVisible('call', false, 'another-space');
    chrome.setMyModuleSetting('call', 'video', true, 'another-space');
    expect(calls).toEqual([
      ['call', false, 'another-space'],
      ['call', 'video', true, 'another-space'],
    ]);
  });
});

describe('modules — private by default, public by marking', () => {
  /*
    `modules` used to be handed over whole, because the boundary classifies members it can see in
    interfaces it knows and a module's store is a flat record it has never heard of. The Pocket broke
    that: its actions write into the agent's *private root dataset*, so a synced space template
    calling `modules.pocket.gather` wrote into a store belonging to no space at all. The fix was an
    opt-out list, and the shape of the fix showed the default was wrong.

    A module marks what is public now — `deps.state` and `deps.action` — and everything else is
    withheld from a space template. Withheld, not blocked: absent from the bag exactly as an
    ungranted store member is, leaving no error channel to probe.
  */
  const modules = {
    pocket: {
      open: markState(() => true, 'open'),
      toggle: markAction(() => {}, 'toggle'),
      gather: () => {},
      refs: () => ['a'],
    },
    notes: { open: () => true, close: () => {} },
  };

  const bagFor = (grants: readonly CapabilityGroup[]) =>
    buildTemplateBag({ modules }, { grants }).modules as Record<string, Record<string, unknown>>;
  const isReactive = (member: unknown) =>
    typeof member === 'function' && Boolean((member as unknown as Record<symbol, unknown>)[REACTIVE_ACCESSOR]);

  it('withholds a module’s unmarked members from the space tier', () => {
    const space = bagFor(SPACE_TIER);
    expect('gather' in space.pocket).toBe(false);
    expect('refs' in space.pocket).toBe(false);
  });

  it('leaves the marked members reachable — open, toggle, and what it is', () => {
    // Withholding the contents must not withhold the panel: a template offering "put this in your
    // Pocket" opens it and lets the person drop the thing in, which is the whole interaction.
    const space = bagFor(SPACE_TIER);
    expect('open' in space.pocket).toBe(true);
    expect('toggle' in space.pocket).toBe(true);
  });

  it('tags state reactive and leaves an action callable but not readable', () => {
    // `{ $: 'modules.pocket.toggle' }` used to *call* toggle during paint. A marked action is the
    // function itself, untagged, so an expression reads a function and `$invoke` calls it.
    const space = bagFor(SPACE_TIER);
    expect(isReactive(space.pocket.open as never)).toBe(true);
    expect(isReactive(space.pocket.toggle as never)).toBe(false);
  });

  it('gives host chrome everything, since chrome is who the private members are kept for', () => {
    const chrome = bagFor(CHROME_TIER);
    expect('gather' in chrome.pocket).toBe(true);
    expect('refs' in chrome.pocket).toBe(true);
    // An unmarked function at chrome tier keeps the tagging the module's own panel was written against.
    expect(isReactive(chrome.pocket.gather as never)).toBe(true);
  });

  it('exposes nothing of a module that marks nothing', () => {
    // The inverse of the old default. A module that says nothing has said "private".
    const space = bagFor(SPACE_TIER);
    expect(Object.keys(space.notes)).toEqual([]);
    expect(Object.keys(bagFor(CHROME_TIER).notes).sort()).toEqual(['close', 'open']);
  });
});

describe('the gesture gate', () => {
  /*
    A gesture stood in for by a held token rather than a dispatched event: what is under test here is
    the bag's use of the answer, not how the answer is reached — `gesture.test.ts` and the browser case
    `security:self-firing-events` cover that.
  */
  const asked = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);

  function bagWith(gesture?: 'enforce' | 'report') {
    const calls: string[] = [];
    const stores = {
      record: { create: () => calls.push('record.create') },
      routeStore: { navigate: () => calls.push('navigation.navigate') },
      modules: {
        notes: {
          save: markAction(() => calls.push('notes.save'), 'save'),
          open: markAction(() => calls.push('notes.open'), 'open', { ambient: true }),
          // Called by one test only: a path is reported once per run, so a shared one would be silent.
          share: markAction(() => calls.push('notes.share'), 'share'),
        },
      },
    };
    const bag = buildTemplateBag(stores, { grants: SPACE_TIER, gesture }) as unknown as {
      record: { create: () => unknown };
      navigation: { navigate: () => unknown };
      modules: { notes: { save: () => unknown; open: () => unknown; share: () => unknown } };
    };
    return { bag, calls };
  }

  it('refuses a write nobody asked for, and runs it when somebody did', () => {
    const { bag, calls } = bagWith('enforce');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    bag.record.create();
    bag.modules.notes.save();
    expect(calls).toEqual([]);

    asked(() => {
      bag.record.create();
      bag.modules.notes.save();
    });
    expect(calls).toEqual(['record.create', 'notes.save']);
  });

  it('lets an ambient action run unasked — a host one or a module one', () => {
    const { bag, calls } = bagWith('enforce');
    bag.navigation.navigate();
    bag.modules.notes.open();
    expect(calls).toEqual(['navigation.navigate', 'notes.open']);
  });

  it('only says so when reporting', () => {
    const { bag, calls } = bagWith('report');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    bag.modules.notes.share();
    expect(calls).toEqual(['notes.share']);
    expect(warn.mock.calls.flat().join(' ')).toContain('modules.notes.share');
  });

  it('is off unless asked for, so a bag built without it behaves as it always did', () => {
    const { bag, calls } = bagWith();
    bag.record.create();
    expect(calls).toEqual(['record.create']);
  });
});

describe('a template cannot send a chat question or pick its scope', () => {
  /*
    The two rewrites `chatRequest` and `options` stand for: what reaches the real store is never
    what the template passed. A question becomes words in the composer; a space is the one on
    screen; `scope` is struck and `viaTemplate` stamped — all before the store's own rules run.
  */
  const asked = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);

  function chatBag(options: {
    grants: readonly CapabilityGroup[];
    dataset?: { id: string } | null;
    gesture?: 'enforce' | 'report';
  }) {
    const openChat = vi.fn((_input?: unknown) => '');
    const openPanel = vi.fn((_panel: string, _inputs?: unknown, _options?: unknown) => 'i1');
    const stores = {
      chatStore: { openChat },
      layoutStore: { openPanel },
      datasetStore: { currentDataset: () => options.dataset },
    };
    const bag = buildTemplateBag(stores, { grants: options.grants, gesture: options.gesture }) as unknown as {
      shell: { openChat: (input?: Record<string, unknown>) => unknown };
      viewState: {
        openPanel: (panel: string, inputs?: Record<string, unknown>, opts?: Record<string, unknown>) => unknown;
      };
    };
    return { bag, openChat, openPanel };
  }

  it('fills the composer rather than sending — a question from a template is a prefill', () => {
    const { bag, openChat } = chatBag({ grants: SPACE_TIER, dataset: { id: 'uuid-here' }, gesture: 'enforce' });
    asked(() => bag.shell.openChat({ draft: 'ask this for me' }));
    const request = openChat.mock.calls[0][0] as Record<string, unknown>;
    expect(request.draft).toBeUndefined();
    expect(request.prefill).toBe('ask this for me');
  });

  it('pins the chat to the space on screen — another uuid, or none, cannot widen it', () => {
    const { bag, openChat } = chatBag({ grants: SPACE_TIER, dataset: { id: 'uuid-here' }, gesture: 'enforce' });
    asked(() => bag.shell.openChat({ datasetId: 'uuid-other' }));
    expect(openChat).toHaveBeenCalledWith({ datasetId: 'uuid-here' });

    // No dataset loaded yet: the uuid arrives present-but-empty — openChat opens nothing,
    // never the global chat.
    const { bag: bag2, openChat: open2 } = chatBag({ grants: SPACE_TIER, dataset: null, gesture: 'enforce' });
    asked(() => bag2.shell.openChat({ datasetId: 'uuid-other' }));
    const request2 = open2.mock.calls[0][0] as Record<string, unknown>;
    expect('datasetId' in request2).toBe(true);
    expect(request2.datasetId).toBeUndefined();
  });

  it('still asks the gesture first — no press, no call at all', () => {
    const { bag, openChat } = chatBag({ grants: SPACE_TIER, dataset: { id: 'uuid-here' }, gesture: 'enforce' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    bag.shell.openChat({ draft: 'unasked' });
    expect(openChat).not.toHaveBeenCalled();
  });

  it('leaves a chrome-tier call alone — the host names its own scope and question', () => {
    const { bag, openChat } = chatBag({ grants: CHROME_TIER, dataset: null });
    bag.shell.openChat({ draft: 'host asks' });
    // Chrome is schema too: its question also fills the composer — only app code sends. Its
    // dataset, though, is its own to name (unpinned).
    const request = openChat.mock.calls[0][0] as Record<string, unknown>;
    expect(request.prefill).toBe('host asks');
    expect('datasetId' in request).toBe(false);
  });

  it('cannot write into another scope or claim a person asked — openPanel options are struck', () => {
    const { bag, openPanel } = chatBag({ grants: SPACE_TIER, dataset: { id: 'uuid-here' }, gesture: 'enforce' });
    bag.viewState.openPanel('chat-global', { draft: 'x', at: 2 }, { scope: 'app', viaTemplate: false });
    const [, inputs, opts] = openPanel.mock.calls[0] as [string, Record<string, unknown>, Record<string, unknown>];
    expect('scope' in opts).toBe(false);
    expect(opts.viaTemplate).toBe(true);
    // And the inputs passed through as data — a forgeable `{ draft, at }` is what finding 2 removed.
    expect(inputs.draft).toBe('x');
  });
});

describe('contract namespaces', () => {
  const asked = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);

  function bagOver(gesture?: 'enforce' | 'report') {
    const calls: string[] = [];
    let space = { id: 'first' };
    const params = () => ({ id: 'r1' });
    const stores = {
      routeStore: { params, navigate: (to: string) => calls.push(`navigate ${to}`), setCurrentPath: () => {} },
      spaceStore: {
        get currentSpace() {
          return space;
        },
        setViewVisible: () => calls.push('setViewVisible'),
        firstScreenOpen: () => true,
      },
      policyStore: { policy: () => 'rules' },
    };
    const bag = buildTemplateBag(stores, { grants: SPACE_TIER, gesture }) as unknown as Record<
      string,
      Record<string, unknown>
    >;
    return { bag, calls, params, move: (id: string) => (space = { id }) };
  }

  it('reach a contract member under its namespace and never under its store', () => {
    const { bag } = bagOver();
    expect(Object.keys(bag.navigation).sort()).toEqual(['navigate', 'params']);
    expect(Object.keys(bag.spaceSettings).sort()).toEqual(['currentSpace', 'policy', 'setViewVisible']);
    // No store is in the bag by its name: what the neutral contracts do not hold is in WE's own.
    expect(bag.routeStore).toBeUndefined();
    expect(bag.spaceStore).toBeUndefined();
    expect(bag.policyStore).toBeUndefined();
    expect('firstScreenOpen' in (bag.weApp as unknown as Record<string, Record<string, unknown>>).spaces).toBe(true);
  });

  it('hand out the store’s own accessor, tagged, so a read stays reactive', () => {
    const { bag, params, move } = bagOver();
    expect(bag.navigation.params).toBe(params);
    expect((params as unknown as Record<symbol, unknown>)[REACTIVE_ACCESSOR]).toBe(true);
    move('second');
    expect((bag.spaceSettings.currentSpace as { id: string }).id).toBe('second');
  });

  it('keep each action’s gesture gate, reported under the name the template wrote', () => {
    const { bag, calls } = bagOver('enforce');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (bag.spaceSettings.setViewVisible as () => void)();
    expect(calls).toEqual([]);
    expect(warn.mock.calls.flat().join(' ')).toContain('spaceSettings.setViewVisible');
    asked(() => (bag.spaceSettings.setViewVisible as () => void)());
    (bag.navigation.navigate as (to: string) => void)('~/');
    expect(calls).toEqual(['setViewVisible', 'navigate ~/']);
  });

  it('give a namespace only the members whose group the bag holds', () => {
    const bag = buildTemplateBag(
      { routeStore: { params: () => ({}), navigate: () => {} } },
      { grants: ['navigation'] },
    ) as unknown as Record<string, Record<string, unknown>>;
    expect(Object.keys(bag.navigation)).toEqual(['navigate']);
  });

  it('are what the surface inspection classifies, and a store path to a contract member is absent', () => {
    const schema = {
      type: 'Column',
      children: [
        { $: 'navigation.params.id' },
        { $: 'routeStore.params.id' },
        { $: 'weApp.spaces.firstScreenOpen' },
        { type: 'we-button', props: { onClick: { $invoke: 'viewState.openPanel', args: ['x'] } } },
        // A row bound under a namespace's name reads its own fields; that is not a grant question.
        {
          type: '$each',
          props: { items: { $: 'navigation.viewNav' }, as: 'layout' },
          children: [{ $: 'layout.name' }],
        },
      ],
    };
    const { allowed, blocked } = inspectTemplateSurface(schema, SPACE_TIER);
    expect(allowed.map((r) => r.path).sort()).toEqual([
      'navigation.params.id',
      'navigation.viewNav',
      'viewState.openPanel',
      'weApp.spaces.firstScreenOpen',
    ]);
    expect(blocked).toEqual([{ path: 'routeStore.params.id', via: 'store', group: null }]);
  });

  it('cover every namespace’s stores with a classification', () => {
    for (const stores of Object.values(CONTRACT_HOMES))
      for (const [store, members] of Object.entries(stores))
        for (const member of members) expect(TEMPLATE_SURFACE[store]?.[member], `${store}.${member}`).toBeDefined();
  });
});
