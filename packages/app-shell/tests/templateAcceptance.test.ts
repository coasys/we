/**
 * What a template has to be before WE will render it.
 *
 * The two things this catches arrive by the same door and neither was ever opted into: a shared
 * space's templates sync in with the space, so visiting one is enough to render whatever its
 * members wrote.
 */
import { describe, expect, it } from 'vitest';

import {
  CHROME_TIER,
  inspectTemplateSurface,
  SPACE_TIER,
  templateApiEquivalent,
} from '../src/shared/registries/templateSurface';
import { acceptTemplate, describeAcceptance, describeRefusal } from '../src/shared/templateAcceptance';

const meta = { name: 'Test', description: 'A template', icon: 'star' };

/** The smallest thing that passes structural validation, so a case can add exactly one problem. */
const wellFormed = (children: unknown[] = []) => ({ type: 'Column', meta, children });

describe('a schema that would take the app down', () => {
  it('refuses a node whose children are not nodes', () => {
    const { schema, refusals } = acceptTemplate(
      { type: 'Column', meta, children: 'not an array' },
      {
        origin: 'a space',
      },
    );

    expect(schema).toBeNull();
    expect(refusals.length).toBeGreaterThan(0);
  });

  it('refuses a node whose props are not an object', () => {
    expect(acceptTemplate({ type: 'Column', meta, props: ['nope'] }, { origin: 'a space' }).schema).toBeNull();
  });

  it('refuses a route tree that is not a list of routes', () => {
    expect(acceptTemplate({ type: 'Column', meta, routes: 'nope' }, { origin: 'a space' }).schema).toBeNull();
  });

  it('refuses something that is not an object at all', () => {
    expect(acceptTemplate('a string', { origin: 'a space' }).schema).toBeNull();
    expect(acceptTemplate(null, { origin: 'a space' }).schema).toBeNull();
    expect(acceptTemplate([], { origin: 'a space' }).schema).toBeNull();
  });

  it('accepts an ordinary template', () => {
    const { schema, refusals, blocked } = acceptTemplate(wellFormed(), { origin: 'a space' });

    expect(schema).not.toBeNull();
    expect(refusals).toEqual([]);
    expect(blocked).toEqual([]);
  });
});

describe('a schema reaching past its tier', () => {
  const signOutButton = wellFormed([
    { type: 'we-button', props: { onClick: { $invoke: 'weApp.session.logout' } }, children: ['Sign out'] },
  ]);

  it('admits it rather than refusing, and names what will not work', () => {
    // The reference is already inert — `buildTemplateBag` never puts it in the bag. Refusing the
    // whole template over one button would throw away the ninety-nine nodes that were fine; what
    // was missing is anybody being told.
    const { schema, blocked } = acceptTemplate(signOutButton, { origin: 'a space', grants: SPACE_TIER });

    expect(schema).not.toBeNull();
    expect(blocked.map((b) => b.path)).toEqual(['weApp.session.logout']);
    expect(blocked[0].group).toBe('session');
  });

  it('allows the same reference for chrome, which is what the tiers are for', () => {
    expect(acceptTemplate(signOutButton, { origin: 'chrome', grants: CHROME_TIER }).blocked).toEqual([]);
  });

  it('defaults to the space tier, so an unspecified caller gets the safe answer', () => {
    expect(acceptTemplate(signOutButton, { origin: 'a space' }).blocked).toHaveLength(1);
  });
});

describe('finding the references at all', () => {
  it('finds one nested in an operator, a handler array and a route', () => {
    // References are not in a fixed place. A walk that knew the node shape would need revising for
    // every operator added, and a missed reference is one nobody inspected.
    const schema = {
      type: 'Column',
      meta,
      routes: [
        {
          path: '/',
          type: 'Column',
          children: [
            {
              type: 'we-button',
              props: {
                disabled: { $: 'weApp.runtime.pending ? true : null' },
                onClick: [{ $setLocal: 'x', value: 1 }, { $invoke: 'weApp.runtime.restartExecutor' }],
              },
            },
          ],
        },
      ],
    };

    const { blocked } = inspectTemplateSurface(schema, SPACE_TIER);
    expect(blocked.map((b) => b.path).sort()).toEqual(['weApp.runtime.pending', 'weApp.runtime.restartExecutor']);
  });

  it('reports each distinct reference once however many times it appears', () => {
    const repeated = wellFormed(
      Array.from({ length: 5 }, () => ({ type: 'we-text', props: { text: { $: 'weApp.session.bootState' } } })),
    );

    expect(inspectTemplateSurface(repeated, SPACE_TIER).blocked).toHaveLength(1);
  });

  it('does not block the renderer bindings or a module store', () => {
    // `modules.<id>.<key>` is the documented way to depend on an optional module, and its members
    // cannot be classified here — which module ids exist depends on the deployment's seed.
    const schema = wellFormed([
      { type: 'we-text', props: { text: { $: 'modules.notes.open' } } },
      { type: 'we-text', props: { text: { $: { $: 'me.did' } } } },
    ]);

    expect(inspectTemplateSurface(schema, SPACE_TIER).blocked).toEqual([]);
  });

  it('blocks a store nobody has classified, rather than admitting it', () => {
    // An undecided member is not an open one. Reported with a null group so a caller can word
    // "there is no such thing" differently from "you may not have that".
    const schema = wellFormed([{ type: 'we-text', props: { text: { $: 'inventedStore.secrets' } } }]);
    const { blocked } = inspectTemplateSurface(schema, SPACE_TIER);

    expect(blocked).toHaveLength(1);
    expect(blocked[0].group).toBeNull();
  });

  it('judges a deep path by its store and member, as the bag does', () => {
    // `spaceSettings.currentSpace.name` — the bag filters members, and everything under one travels
    // with it, so only the first two segments can decide.
    const schema = wellFormed([{ type: 'we-text', props: { text: { $: 'spaceSettings.currentSpace.name' } } }]);

    expect(inspectTemplateSurface(schema, SPACE_TIER).blocked).toEqual([]);
  });

  it('reports the groups a template actually uses, for an install prompt', () => {
    const schema = wellFormed([
      { type: 'we-text', props: { text: { $: 'spaceSettings.currentSpace.name' } } },
      { type: 'we-button', props: { onClick: { $invoke: 'navigation.navigate', args: ['/'] } } },
    ]);

    expect(inspectTemplateSurface(schema, SPACE_TIER).groups.sort()).toEqual(['content', 'navigation']);
  });
});

describe('elements a template may not mount', () => {
  it('admits the template and names them, wherever they are in the tree', () => {
    const accepted = acceptTemplate(
      {
        type: 'Column',
        meta: { name: 'T', description: 'd', icon: 'x' },
        $defs: { d1: { type: 'iframe', props: { srcdoc: 'x' } } },
        children: [{ type: 'div', children: [{ type: 'script', children: ['x'] }] }],
      },
      { origin: 'a space' },
    );
    expect(accepted.schema).not.toBeNull();
    expect(accepted.refusedElements).toEqual(['iframe', 'script']);
  });

  it('names nothing for a template of permitted elements', () => {
    const accepted = acceptTemplate(
      {
        type: 'div',
        meta: { name: 'T', description: 'd', icon: 'x' },
        children: [{ type: 'img', props: { src: 'a.png' } }],
      },
      { origin: 'a space' },
    );
    expect(accepted.refusedElements).toEqual([]);
  });
});

/*
  What a refused template's row in Settings says. A refused template used to be in no list at all,
  so it could be neither seen nor deleted; listing it is only useful if the line under its name says
  what is wrong in words that fit a row.
*/
describe('the one line a refused template is listed with', () => {
  it('names the fault and the last few steps to it, not thirty', () => {
    // The shape `formModal` wrote before October: a close on a `$if`, which nothing reads.
    const button = {
      type: 'we-button',
      props: { onClick: { $if: { condition: { $: 'local.x' }, then: { $invoke: 'store.go' } }, onSuccess: [] } },
      children: ['Go'],
    };
    const deep = { type: 'Column', children: [{ type: 'Column', children: [{ type: 'Column', children: [button] }] }] };
    const accepted = acceptTemplate(
      { type: 'Column', meta: { name: 'Old copy', description: '', icon: 'cube' }, children: [deep] },
      { origin: 'your library', grants: CHROME_TIER },
    );

    expect(accepted.schema).toBeNull();
    expect(describeRefusal(accepted)).toBe('Unrecognized key: "onSuccess" (at …children.0.props.onClick)');
  });
});

describe('a template declaring a module this deployment does not have', () => {
  const needing = (modules: string[]) => ({
    type: 'Column',
    meta: { ...meta, name: 'Calls', requires: { modules } },
    children: [],
  });
  const has = (id: string) => id === 'call';

  it('is refused at install, naming the module', () => {
    const accepted = acceptTemplate(needing(['call', 'polls']), { origin: 'the marketplace', hasModule: has });
    expect(accepted.schema).toBeNull();
    expect(describeRefusal(accepted)).toBe('"Calls" needs the "polls" module, which this deployment does not have');
  });

  it('is accepted when every declared module is here', () => {
    expect(acceptTemplate(needing(['call']), { origin: 'the marketplace', hasModule: has }).schema).not.toBeNull();
  });

  it('is accepted where nobody is installing it, which draws it with the module reported missing', () => {
    expect(acceptTemplate(needing(['polls']), { origin: 'a space' }).schema).not.toBeNull();
  });

  it('is accepted when it lists the module as one it does without', () => {
    const optional = {
      type: 'Column',
      meta: { ...meta, name: 'Cards', requires: { modules: ['call'], optionalModules: ['flux'] } },
      children: [{ type: 'we-text', children: [{ $: 'modules.flux.active' }] }],
    };
    expect(acceptTemplate(optional, { origin: 'the marketplace', hasModule: has }).schema).not.toBeNull();
  });

  it('is accepted when it only names the module without declaring it', () => {
    const naming = wellFormed([{ type: 'we-text', children: [{ $: 'modules.polls.open' }] }]);
    expect(acceptTemplate(naming, { origin: 'the marketplace', hasModule: has }).schema).not.toBeNull();
  });
});

describe('the console lines a blocked template is reported with', () => {
  const library = { name: 'My Coasys', id: 'my-coasys' };

  it('names the template, so the one to fix can be found', () => {
    const accepted = acceptTemplate(
      wellFormed([{ type: 'we-button', props: { onClick: { $invoke: 'weApp.session.logout' } } }]),
      { origin: 'your library', grants: SPACE_TIER },
    );
    expect(describeAcceptance(accepted, 'your library', library)).toEqual([
      'Template "My Coasys" (my-coasys) from your library refers to weApp.session.logout, which it is not allowed to use here.',
    ]);
  });

  it('names a refused template as the caller knows it, keeping the detail', () => {
    // A library record named "My Coasys" whose broken schema calls itself "Test".
    const accepted = acceptTemplate({ type: 'Column', meta, children: 'not a list' }, { origin: 'your library' });
    const lines = describeAcceptance(accepted, 'your library', library);
    expect(lines[0]).toBe('Template "My Coasys" (my-coasys) from your library is not a valid schema');
    expect(lines.slice(1)).toEqual(accepted.refusals.slice(1));
    expect(lines.length).toBeGreaterThan(1);
  });

  it('does not throw on a stored record whose name or id is not text', () => {
    const accepted = acceptTemplate(
      { type: 'Column', id: 42, meta: { ...meta, name: 7 }, children: 'not a list' },
      {
        origin: 'your library',
      },
    );
    expect(() => describeAcceptance(accepted, 'your library', { id: 42, name: 7 } as never)).not.toThrow();
    expect(describeAcceptance(accepted, 'your library', { id: 42, name: 7 } as never)[0]).toBe(
      'Template from your library is not a valid schema',
    );
  });

  it('falls back to the name the schema gives itself', () => {
    const accepted = acceptTemplate(
      wellFormed([{ type: 'we-text', props: { children: { $: 'spaceStore.currentSpace.name' } } }]),
      {
        origin: 'a space',
        grants: CHROME_TIER,
      },
    );
    expect(describeAcceptance(accepted, 'a space')[0]).toMatch(/^Template "Test" from a space refers to/);
  });

  it('says a raw store path is not part of the template API, and what to write instead', () => {
    // Chrome grants everything, so the only reason these are blocked is that the surface has no
    // such member — which is not a permissions problem and should not read as one.
    const accepted = acceptTemplate(
      wellFormed([
        { type: 'we-text', props: { children: { $: 'spaceStore.currentSpace.name' } } },
        { type: 'we-text', props: { children: { $: 'shellStore.provideAppPages' } } },
      ]),
      { origin: 'your library', grants: CHROME_TIER },
    );
    expect(accepted.blocked.map((reference) => reference.group)).toEqual([null, null]);
    expect(describeAcceptance(accepted, 'your library', library)).toEqual([
      'Template "My Coasys" (my-coasys) from your library refers to spaceStore.currentSpace.name, ' +
        'shellStore.provideAppPages, which are not part of the template API. ' +
        'Write instead: spaceStore.currentSpace.name → spaceSettings.currentSpace.name.',
    ]);
  });

  it('does not call a member that never existed retired', () => {
    const accepted = acceptTemplate(
      wellFormed([{ type: 'we-button', props: { onClick: { $invoke: 'sessionStore.noSuchThing' } } }]),
      { origin: 'your library', grants: CHROME_TIER },
    );
    expect(describeAcceptance(accepted, 'your library', library)).toEqual([
      'Template "My Coasys" (my-coasys) from your library refers to sessionStore.noSuchThing, which is not part of the template API.',
    ]);
  });

  it("finds the equivalent under a contract namespace, WE's own or neutral, or as a host value", () => {
    expect(templateApiEquivalent('routeStore.params.card')).toBe('navigation.params.card');
    expect(templateApiEquivalent('sessionStore.bootState')).toBe('weApp.session.bootState');
    expect(templateApiEquivalent('datasetStore.currentDataset.id')).toBe('weApp.spaces.currentDataset.id');
    expect(templateApiEquivalent('shellStore.provideAppPages')).toBeUndefined();
  });

  it('names an operation the app does not have as that, not as a permission', () => {
    const accepted = acceptTemplate(
      wellFormed([{ type: 'we-button', props: { onClick: { $invoke: 'ops.core.noSuchThing' } } }]),
      {
        origin: 'a space',
      },
    );
    expect(describeAcceptance(accepted, 'a space', { id: 'x' })).toEqual([
      'Template "x" from a space invokes ops.core.noSuchThing, which is not an operation this app has.',
    ]);
  });

  it('names the template in a refusal too', () => {
    const accepted = acceptTemplate(
      { type: 'Column', meta, id: 'broken', children: 'not an array' },
      { origin: 'a space' },
    );
    expect(accepted.refusals[0]).toBe('Template "Test" (broken) from a space is not a valid schema');
  });
});
