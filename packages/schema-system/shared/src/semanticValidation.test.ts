import { describe, expect, it } from 'vitest';

import type { OperationEntry } from './contextTypes';
import { contextData } from './generated/contextData';
import {
  asHostChrome,
  buildValidationContext,
  validateSemantic,
  withEntities,
  withOperations,
} from './semanticValidation';
import type { SchemaNode } from './types';
import { validateStructure } from './validators';

// The generated context, from this package's own tracked copy: `@we/ai-context` writes it beside its
// `context.json` from the same object, and this package deliberately does not depend on that build tool.
const context = buildValidationContext(contextData);

/** Validate a fragment (no `meta`), which is how a section of a template is judged. */
function check(node: SchemaNode) {
  return validateSemantic(node, context);
}

function messages(node: SchemaNode, severity: 'error' | 'warning') {
  return check(node)
    .errors.filter((e) => e.severity === severity)
    .map((e) => e.message);
}

/**
 * These cover the failure class this validator exists for: schemas that render, accept input, and
 * quietly do the wrong thing. Every case below shipped in WE's own templates at some point.
 */
describe('map projections', () => {
  it('accepts a projection over a known store member', () => {
    const node: SchemaNode = {
      type: 'AvatarStack',
      props: { avatars: { $: 'spaceStore.members.map(m, { image: m.avatar, hash: m.did })' } },
    };
    expect(messages(node, 'error')).toEqual([]);
  });

  it('rejects a name the comprehension did not bind', () => {
    // With `meta` the schema is a whole template, so an unbound name has nowhere else to come from.
    const node = {
      meta: { name: 'T', description: 'd', icon: 'users' },
      type: 'AvatarStack',
      props: { avatars: { $: 'spaceStore.members.map(m, { hash: person.did })' } },
    } as SchemaNode;
    expect(messages(node, 'error').join()).toContain('person');
  });

  it('checks the source the projection reads from', () => {
    const node: SchemaNode = {
      type: 'AvatarStack',
      props: { avatars: { $: 'spaceStore.definitelyNotAMember.map(m, { hash: m.did })' } },
    };
    expect(messages(node, 'warning').join()).toContain('definitelyNotAMember');
  });
});

describe('a key or operator the query language does not have', () => {
  const inline = (query: Record<string, unknown>): SchemaNode => ({
    type: '$each',
    props: { items: { $query: { entity: 'CollectionBlock', ...query } } },
    children: [{ type: 'Row' }],
  });

  it('is an error, at the place it was written', () => {
    const errors = check(inline({ wheer: {}, where: { kind: { in: ['post'] } } })).errors;
    expect(errors.filter((e) => e.severity === 'error').map((e) => e.path)).toEqual([
      expect.stringMatching(/\$query\.wheer$/),
      expect.stringMatching(/\$query\.where\.kind\.in$/),
    ]);
    const hoisted = { type: 'Column', $queries: { rows: { entity: 'CollectionBlock', after: 'x' } } } as SchemaNode;
    expect(messages(hoisted, 'error').join()).toContain('paging by cursor is not supported');
  });

  it('leaves a stored template holding one readable: the query is refused, not the template', () => {
    expect(validateStructure(inline({ wheer: {} })).valid).toBe(true);
  });

  it('accepts what a template adds, and an expression wherever a value may be one', () => {
    const query = {
      when: { $: 'true' },
      dataset: '$currentDataset',
      select: ['title'],
      where: { kind: { not: { $: 'navigation.params.kind' } } },
    };
    expect(messages(inline(query), 'error')).toEqual([]);
  });
});

describe('writes to hoisted query results', () => {
  const listNode = (write: Record<string, unknown>): SchemaNode => ({
    type: 'Column',
    $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
    children: [{ type: 'we-button', props: { onClick: write }, children: ['Go'] }],
  });

  it('rejects $setLocal against a $queries name', () => {
    const errs = messages(listNode({ $setLocal: 'signalTypes', value: [] }), 'error');
    expect(errs.join()).toContain('read-only');
  });

  it('rejects $toggleLocal against a $queries name', () => {
    const errs = messages(listNode({ $toggleLocal: 'signalTypes' }), 'error');
    expect(errs.join()).toContain('read-only');
  });

  it('allows reads of the same name', () => {
    const node: SchemaNode = {
      type: 'Column',
      $queries: { signalTypes: { entity: 'SignalType', subscribe: true } },
      children: [{ type: 'we-text', children: [{ $: 'count(local.signalTypes)' }] }],
    };
    expect(messages(node, 'error')).toEqual([]);
  });

  it('allows a write once $localState shadows the query name', () => {
    const node: SchemaNode = {
      type: 'Column',
      $queries: { items: { entity: 'SignalType', subscribe: true } },
      children: [
        {
          type: 'Column',
          $localState: { items: { type: 'object', initial: null } },
          children: [{ type: 'we-button', props: { onClick: { $setLocal: 'items', value: null } }, children: ['x'] }],
        },
      ],
    };
    expect(messages(node, 'error')).toEqual([]);
  });
});

describe('undeclared local writes', () => {
  it('rejects $toggleLocal against a field nothing declares', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { open: { type: 'boolean', initial: false } },
      children: [{ type: 'we-button', props: { onClick: { $toggleLocal: 'opne' } }, children: ['x'] }],
    };
    expect(messages(node, 'error').join()).toContain('opne');
  });

  it('rejects $callLocal against a field nothing declares', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { onConfirm: { type: 'function', initial: null } },
      children: [{ type: 'we-button', props: { onClick: { $callLocal: 'onConfrim' } }, children: ['x'] }],
    };
    expect(messages(node, 'error').join()).toContain('onConfrim');
  });
});

describe('local scope across a route boundary', () => {
  /**
   * A route sees the scope of the node that lists it, lexically: the template root's `$localState`
   * and `$queries` are readable in every route, as the renderer draws them. Not what is declared
   * between the root and its outlet, which a route is not inside.
   *
   * The reads are in `props` because that is where the real ones were (a `count()` guard and a
   * `find()` inside a query projection).
   */
  const template = (routes: unknown, children: unknown[] = [{ type: '$routes' }]): SchemaNode =>
    ({
      meta: { name: 'T', description: 'd', icon: 'bug' },
      type: 'Column',
      $queries: { signalTypes: { entity: 'SignalType' } },
      $localState: { draft: { type: 'string', initial: '' } },
      children,
      routes,
    }) as SchemaNode;

  const readsSignalTypes = { type: 'we-text', props: { text: { $: 'local.signalTypes' } } };

  it('accepts a route reading a $queries entry declared on the root', () => {
    const node = template([{ path: '/', type: 'Column', children: [readsSignalTypes] }]);
    expect(messages(node, 'error')).toEqual([]);
  });

  it('accepts a route reading a $localState field declared on the root', () => {
    const node = template([
      { path: '/', type: 'Column', children: [{ type: 'we-text', props: { text: { $: 'local.draft' } } }] },
    ]);
    expect(messages(node, 'error')).toEqual([]);
  });

  it('rejects a route reading a field declared between the root and its outlet', () => {
    const node = template(
      [{ path: '/', type: 'Column', children: [{ type: 'we-text', props: { text: { $: 'local.near' } } }] }],
      [{ type: 'Column', $localState: { near: { type: 'string', initial: '' } }, children: [{ type: '$routes' }] }],
    );
    expect(messages(node, 'error').join(' ')).toMatch(/near/);
  });

  it('warns that a field declared on the way to the outlet belongs on the node with routes', () => {
    const node = template(
      [{ path: '/', type: 'Column', children: [{ type: 'we-text', props: { text: { $: 'local.near' } } }] }],
      [
        {
          type: 'Column',
          children: [
            { type: 'Row', $queries: { far: { entity: 'SignalType' } }, children: [] },
            { type: 'Column', $localState: { near: { type: 'string', initial: '' } }, children: [{ type: '$routes' }] },
          ],
        },
      ],
    );
    const warnings = messages(node, 'warning').filter((message) => message.includes('$routes outlet'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^local\.near is declared at children\[0\]\.children\[1\]/);
    expect(warnings[0]).toContain('Move it to the node with `routes`.');
  });

  it('does not warn about a field declared beside the outlet but not on its way, nor one the route declares', () => {
    const node = template(
      [
        {
          path: '/',
          type: 'Column',
          $localState: { near: { type: 'string', initial: '' } },
          children: [{ type: 'we-text', props: { text: { $: 'local.near' } } }],
        },
        { path: '/far', type: 'Column', children: [{ type: 'we-text', props: { text: { $: 'local.far' } } }] },
      ],
      [
        { type: 'Row', $localState: { far: { type: 'string', initial: '' } }, children: [] },
        { type: 'Column', $localState: { near: { type: 'string', initial: '' } }, children: [{ type: '$routes' }] },
      ],
    );
    expect(messages(node, 'warning').filter((message) => message.includes('outlet'))).toEqual([]);
  });

  it('warns that a field a panel reads from inside the tree belongs on the root', () => {
    const node = {
      ...template([]),
      routes: undefined,
      children: [{ type: 'Column', $localState: { inner: { type: 'string', initial: '' } }, children: [] }],
      meta: {
        name: 'T',
        description: 'd',
        icon: 'bug',
        panels: [{ id: 'side', node: { type: 'we-text', props: { text: { $: 'local.inner' } } } }],
      },
    } as SchemaNode;
    const warnings = messages(node, 'warning').filter((message) => message.includes('panel'));
    expect(warnings).toEqual([
      expect.stringMatching(/^local\.inner is declared at children\[0\],.*Move it to the template's root\.$/),
    ]);
  });

  it('lets a nested route read the layout route that lists it', () => {
    const node = template([
      {
        path: '/board',
        type: 'Column',
        $localState: { open: { type: 'boolean', initial: false } },
        children: [{ type: '$routes' }],
        routes: [{ path: '/', type: 'Row', children: [{ type: 'we-text', props: { text: { $: 'local.open' } } }] }],
      },
    ]);
    expect(messages(node, 'error')).toEqual([]);
  });

  it('still lets a route’s own declaration reach its nested children', () => {
    const node = template([
      {
        path: '/',
        type: 'Column',
        $localState: { open: { type: 'boolean', initial: false } },
        children: [{ type: 'Column', children: [{ type: 'we-text', props: { text: { $: 'local.open' } } }] }],
      },
    ]);
    expect(messages(node, 'error')).toEqual([]);
  });

  it('lets a panel read the root’s local state', () => {
    const node = {
      ...template([]),
      routes: undefined,
      children: [],
      meta: {
        name: 'T',
        description: 'd',
        icon: 'bug',
        panels: [{ id: 'p', node: { type: 'we-text', props: { text: { $: 'local.draft' } } } }],
      },
    } as unknown as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });
});

describe('BlockComposer save handshake', () => {
  /**
   * The composer is pull-based: `onSave` fires when the `save()` handed out by `onReady` is called.
   * `onSave` alone is a handler nothing triggers — and since `onReady` is optional, the composer
   * quietly renders a save button of its own instead. The showcase templates shipped this once and
   * it surfaced only on submit, as a null deref inside `persistNode`.
   */
  it('rejects onSave without onReady', () => {
    const node: SchemaNode = {
      type: 'BlockComposer',
      props: { onSave: { $setLocal: 'draft', value: { $: 'arg' } } },
    } as SchemaNode;
    expect(messages(node, 'error').join(' ')).toMatch(/onSave.*but no "onReady"/);
  });

  it('accepts the pair', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { savePost: { type: 'function', initial: null } },
      children: [
        {
          type: 'BlockComposer',
          props: {
            onReady: { $setLocal: 'savePost', value: { $: 'event.save' } },
            onSave: { $invoke: 'weApp.content.createCardOnCanvas', args: [{ $: 'arg' }, { canvas: 'c1' }] },
          },
        },
      ],
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });

  it('leaves a composer with neither alone — read-only previews are legitimate', () => {
    const node: SchemaNode = { type: 'BlockComposer', props: { width: '100%' } } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });
});

describe('a node type that repeats or wraps its children', () => {
  /**
   * `$each` draws every child once per item and `$animate` wraps every child it holds, so several
   * children are a row or a subject of several nodes, and nothing about them is a mistake.
   */
  it('accepts an $each whose row is several nodes', () => {
    const node: SchemaNode = {
      type: '$each',
      props: { items: { $: 'local.rows' }, as: 'row' },
      children: [
        { type: 'we-text', children: [{ $: 'row.title' }] },
        { type: 'we-text', children: [{ $: 'row.body' }] },
      ],
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });

  it('accepts an $animate wrapping several', () => {
    const node: SchemaNode = {
      type: '$animate',
      props: { scrollReveal: true },
      children: [
        { type: 'we-text', children: ['a'] },
        { type: 'we-text', children: ['b'] },
      ],
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });
});

describe('expressions sitting directly in a children array', () => {
  /**
   * `children` legitimately accepts an expression — a count-noun label is written that way. But a
   * token is not a node, and walking it as one dropped it into the grouping-node branch, which
   * looks for routes and children and finds neither. So every store path and local reference
   * inside an expression in a children array went unexamined: move the same expression from a
   * prop into children and the validator stopped having an opinion.
   */
  it('catches an unknown store member inside a children expression', () => {
    const node: SchemaNode = {
      type: 'we-text',
      children: [{ $: 'spaceStore.noSuchMember' }],
    } as SchemaNode;
    expect(messages(node, 'error').concat(messages(node, 'warning')).join(' ')).toMatch(/noSuchMember/);
  });

  it('catches an undeclared local inside a children expression', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { other: { type: 'string', initial: '' } },
      children: [{ type: 'we-text', children: [{ $: 'local.missing' }] }],
    } as SchemaNode;
    expect(messages(node, 'error').join(' ')).toMatch(/missing/);
  });

  it('catches a bad reference nested inside a plural() count', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { rows: { type: 'object', initial: null } },
      children: [
        {
          type: 'we-text',
          children: [{ $: "plural(count(local.notDeclared), 'reply', 'replies')" }],
        },
      ],
    } as SchemaNode;
    expect(messages(node, 'error').join(' ')).toMatch(/notDeclared/);
  });

  it('still accepts a well-formed expression in children', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { rows: { type: 'object', initial: null } },
      children: [
        {
          type: 'we-text',
          children: [{ $: "plural(count(local.rows), 'reply', 'replies')" }],
        },
      ],
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });

  it('does not mistake a node carrying $localState for a token', () => {
    const node: SchemaNode = {
      type: 'Column',
      children: [
        {
          type: 'Column',
          $localState: { open: { type: 'boolean', initial: false } },
          children: [{ type: 'we-text', props: { text: { $: 'local.open' } } }],
        },
      ],
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });

  it('rejects a reference written as a string', () => {
    const node: SchemaNode = {
      type: 'we-text',
      props: { text: '$item.title' },
      children: ['$me.did'],
    } as SchemaNode;
    const errs = messages(node, 'error');
    expect(errs.join(' ')).toMatch(/old string spelling/);
    expect(errs).toHaveLength(2);
  });
});

describe("a glyph's size", () => {
  it('takes the same steps on a shape and an icon, down to a dot', () => {
    for (const type of ['we-shape', 'we-icon'])
      for (const size of ['100', '200', '225', '450', 'sm', 'text', '8px'])
        expect(messages({ type, props: { size } }, 'warning'), `${type} ${size}`).toEqual([]);
  });
});

describe("a box's dividers", () => {
  const dividerWarnings = (node: SchemaNode) => messages(node, 'warning').filter((m) => m.includes('dividers'));

  it('take a line style or a divider variant a theme in reach names', () => {
    expect(dividerWarnings({ type: 'Column', props: { dividers: true } })).toEqual([]);
    expect(dividerWarnings({ type: 'Column', props: { dividers: 'dashed' } })).toEqual([]);
    expect(
      dividerWarnings({
        type: 'Column',
        theme: { components: { divider: { variants: { strong: { border: 'border-strong' } } } } },
        props: { dividers: 'strong' },
      } as SchemaNode),
    ).toEqual([]);
  });

  it('warn at a name no theme in reach declares, saying where a theme names it', () => {
    const [warning] = dividerWarnings({ type: 'Column', props: { dividers: 'strong' } });
    expect(warning).toContain('components.divider.variants.strong');
  });
});

describe('a toggle of a variant', () => {
  it('takes a variant a theme in reach names, and warns at one none does', () => {
    for (const type of ['we-checkbox', 'we-radio', 'we-switch']) {
      const component = type.slice('we-'.length);
      const named = {
        type: 'Column',
        theme: { components: { [component]: { variants: { task: { gap: '4px' } } } } },
        children: [{ type, props: { variant: 'task' } }],
      } as unknown as SchemaNode;
      expect(messages(named, 'warning'), type).toEqual([]);
      const [warning] = messages({ type, props: { variant: 'task' } }, 'warning');
      expect(warning, type).toContain(`components.${component}.variants.task`);
    }
  });
});

describe('a node in a slot', () => {
  it('takes slot beside its props, on any element', () => {
    for (const type of ['we-shape', 'we-icon', 'Row']) {
      expect(messages({ type: 'we-button', children: [{ type, slot: 'start', props: {} }] }, 'warning')).toEqual([]);
    }
  });

  it('says where slot goes when it is written in props, on any element', () => {
    for (const type of ['we-shape', 'we-icon', 'Row']) {
      const warnings = messages({ type: 'we-button', children: [{ type, props: { slot: 'start' } }] }, 'warning');
      expect(warnings).toEqual([
        `"slot" is the node's, not a prop: write it beside "props", as { "type": "${type}", "slot": "start", "props": { … } }`,
      ]);
    }
  });
});

describe('breakpoint tiers', () => {
  it('accepts the tier bags on any component, layout-only ones included', () => {
    // They are not a DS *layer* — a layer answers "which kinds of property does this element
    // accept", and a tier is a condition under which any of them apply. So a we-icon may be laid
    // out differently at a different width even though it takes no visual props at all.
    expect(messages({ type: 'Column', props: { mdUpProps: { gap: '500' } } }, 'warning')).toEqual([]);
    expect(messages({ type: 'we-icon', props: { lgUpProps: { width: '32px' } } }, 'warning')).toEqual([]);
    expect(messages({ type: 'we-text', props: { smUpProps: { fontSize: '400' } } }, 'warning')).toEqual([]);
  });

  it('points at the right spelling when someone drops the Up', () => {
    // The likely mistake, and worth catching: `md` is already a size value on some fifteen
    // primitives, so `mdProps` reads as "medium-size props" and is not what these are called.
    const warnings = messages({ type: 'Column', props: { mdProps: { gap: '500' } } }, 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('did you mean "mdUpProps"');
  });

  /*
    An offset in a tier bag is accepted by every check an author has and read by nothing.

    Both bags resolve through one pipeline over `INTERACTIVE_SPECS`, which excludes positioning —
    see "what the state and tier axes cover" in `@we/design-utils`, which pins that exclusion from
    the other side. The bag is a `Partial<DesignSystemProps>`, so it typechecks; the prop is a real
    DS prop, so it validated; and an unwritten variable renders as the base value, which is exactly
    what a breakpoint that has not been crossed looks like.
  */
  it('refuses a key in a tier or state bag that nothing reads', () => {
    const one = (type: string, bag: string, inner: Record<string, string | number>) =>
      messages({ type, props: { [bag]: inner } }, 'error');
    expect(one('Grid', 'mdUpProps', { columns: 3, gap: '400' })).toEqual([]);
    expect(one('Row', 'mdUpProps', { direction: 'column', ax: 'center' })).toEqual([]);
    expect(one('Row', 'mdUpProps', { columns: 2 })[0]).toContain('belongs to Grid');
    expect(one('Grid', 'hoverProps', { columns: 2 })[0]).toContain('by breakpoint and not by state');
    expect(one('Row', 'hoverProps', { direction: 'column' })[0]).toContain('by breakpoint and not by state');
    expect(one('Row', 'mdUpProps', { widht: '10px' })[0]).toContain('did you mean "width"');
  });

  it('refuses an offset in a tier or state bag, and says what to use instead', () => {
    for (const bag of ['mdUpProps', 'hoverProps']) {
      const errors = messages({ type: 'Column', props: { [bag]: { left: '300px' } } }, 'error');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('does not vary by state or breakpoint');
      expect(errors[0]).toContain('"x", "y" or "rotate"');
    }
  });

  it('leaves an offset alone outside a bag, where it works', () => {
    expect(messages({ type: 'Column', props: { position: 'absolute', left: '300px' } }, 'error')).toEqual([]);
  });

  it('still accepts what a tier does carry', () => {
    // `x`/`y`/`rotate` compose into `transform`, which IS on the interactive surface — the whole
    // point of the message above.
    expect(messages({ type: 'Column', props: { mdUpProps: { x: 300, width: '50%' } } }, 'error')).toEqual([]);
  });
});

describe('"open" on a panel, and what a panel\'s node can read', () => {
  /*
    `open: false` places a panel without opening it — a module's without invoking its launcher (the
    call module's joins a call), a template's own until `viewState.openTemplatePanel` opens it: an
    inspector, opened when something is chosen. It was once read only for a module's panel, and this
    validator warned that it did nothing on one the template supplies; the shell reads it for both now.
  */
  const shell = (panel: Record<string, unknown>, root: Record<string, unknown> = {}): SchemaNode =>
    ({
      meta: { name: 'T', description: 'D', icon: 'i', panels: [panel] },
      type: 'Column',
      props: { bg: 'page' },
      ...root,
    }) as unknown as SchemaNode;

  it('says nothing about `open` on a panel the template supplies, which it starts closed', () => {
    expect(messages(shell({ id: 'notes', node: { type: 'Column' }, open: false }), 'warning')).toEqual([]);
  });

  it('says nothing about `open` on a module panel', () => {
    expect(messages(shell({ id: 'call', module: 'call', open: false }), 'warning')).toEqual([]);
  });

  /*
    A panel's node is told which panel it is and what it was opened with — `viewState.openPanel`
    opens one as many times as asked, each with inputs of its own.
  */
  it("lets a panel's node read `panel`, and nothing else", () => {
    const reads = { type: 'we-text', children: [{ $: 'panel.inputs.recordId' }] };
    expect(messages(shell({ id: 'inspector', node: reads }), 'error')).toEqual([]);
    expect(messages(shell({ id: 'inspector', node: { type: 'Column' } }, { children: [reads] }), 'error')).not.toEqual(
      [],
    );
  });
});

describe('a query over several entities', () => {
  it('checks each name in a literal list, and points at the one that is wrong', () => {
    const node: SchemaNode = {
      type: 'Column',
      $queries: { found: { entity: ['TaskBlock', 'EvntBlock'] } },
    };
    const errors = check(node).errors.filter((e) => e.severity === 'error');
    expect(errors.map((e) => e.message)).toEqual(['Unknown model "EvntBlock" in $query. Did you mean "EventBlock"?']);
    expect(errors[0].path).toContain('entity[1]');
  });

  it('leaves an expression answering with a list to runtime', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { kinds: { type: 'array', initial: [] } },
      $queries: { found: { entity: { $: 'local.kinds' } } },
    };
    expect(messages(node, 'error')).toEqual([]);
  });
});

/**
 * `gap: '050'` shipped in six places and was never a token: the scale goes 0, 100, 200. It resolved
 * to a variable nothing declares, so there was no gap, and the prop's type — `SpaceValue`, a string —
 * gave this validator nothing to compare against.
 */
describe('space values', () => {
  it('rejects a number that is not a step of the scale, wherever it is written', () => {
    for (const props of [
      { gap: '050' },
      { p: '050' },
      { mdUpProps: { px: '275' } },
      { gap: { $: "local.open ? '400' : '050'" } },
    ]) {
      const errors = messages(
        { type: 'Column', props, $localState: { open: { type: 'boolean', initial: false } } },
        'error',
      );
      expect(errors, JSON.stringify(props)).toHaveLength(1);
      expect(errors[0]).toContain('is not a space token');
    }
  });

  it('accepts steps, theme families where the axis has them, and CSS', () => {
    const node: SchemaNode = {
      type: 'Column',
      props: {
        gap: 'surface',
        p: '400',
        mt: '-8px',
        top: 'calc(100% - 4px)',
        left: 'auto',
        mdUpProps: { gap: '0', px: 'var(--we-space-300)' },
      },
    };
    expect(messages(node, 'error')).toEqual([]);
  });

  it('rejects a family on an axis that has none', () => {
    // A family says how much room a box puts inside itself, which answers nothing about a margin.
    expect(messages({ type: 'Column', props: { m: 'surface' } }, 'error')).toHaveLength(1);
  });
});

/**
 * `r: 'card'` looked like the name for a card's corners and was not one — cards are the `surface`
 * family. It resolved to `var(--we-radius-card)`, which no theme declares, so the corners were square.
 */
describe('radius values', () => {
  it('rejects a name that is neither a step nor a family, wherever it is written', () => {
    for (const props of [
      { r: 'card' },
      { rtl: 'round' },
      { hoverProps: { r: 'card' } },
      { r: { $: "local.open ? '400' : 'card'" } },
    ]) {
      const errors = messages(
        { type: 'Column', props, $localState: { open: { type: 'boolean', initial: false } } },
        'error',
      );
      expect(errors, JSON.stringify(props)).toHaveLength(1);
      expect(errors[0]).toContain('is not a radius token');
    }
  });

  it('accepts steps, families and CSS', () => {
    const node: SchemaNode = {
      type: 'Column',
      props: {
        r: 'surface',
        rt: 'pill',
        rb: '400',
        rtl: '12px',
        rbr: 'var(--we-radius-300)',
        mdUpProps: { r: 'control' },
      },
    };
    expect(messages(node, 'error')).toEqual([]);
  });
});

/** `opacity: '50'` for half, or `'0.5'` as a string, faded nothing: neither is a step. */
describe('opacity values', () => {
  it('rejects a string that is not a step and a number outside 0–1, wherever it is written', () => {
    for (const props of [{ opacity: '50%' }, { opacity: '0.5' }, { hoverProps: { opacity: 'half' } }, { opacity: 2 }]) {
      const errors = messages({ type: 'Column', props }, 'error');
      expect(errors, JSON.stringify(props)).toHaveLength(1);
    }
  });

  it('accepts the ends, hidden and whole, written as strings, as an expression may answer them', () => {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { on: { type: 'boolean', initial: false } },
      props: { opacity: { $: "local.on ? '1' : '0'" }, focusProps: { opacity: '1' } },
    };
    expect(messages(node, 'error')).toEqual([]);
  });

  it('accepts steps, numbers from 0 to 1 and variables, without a type warning', () => {
    const node: SchemaNode = {
      type: 'Column',
      props: { opacity: '500', hoverProps: { opacity: 0.8 }, mdUpProps: { opacity: 'var(--we-x)' } },
    };
    expect(messages(node, 'error')).toEqual([]);
    expect(messages(node, 'warning')).toEqual([]);
  });
});

describe('group hover and current', () => {
  it('takes a hover group, its members and the current item on layout elements and primitives alike', () => {
    for (const node of [
      { type: 'Column', props: { hoverGroup: true } },
      { type: 'Row', props: { opacity: '0', groupHoverProps: { opacity: '1', bg: 'item-hover' } } },
      { type: 'Row', props: { current: true } },
      { type: 'Row', props: { current: true, currentProps: { bg: 'accent-soft' } } },
      { type: 'we-button', props: { groupHoverProps: { opacity: '1' }, current: true } },
    ] as SchemaNode[]) {
      expect(messages(node, 'error'), JSON.stringify(node)).toEqual([]);
      expect(messages(node, 'warning'), JSON.stringify(node)).toEqual([]);
    }
  });

  it('judges what a group-hover or current bag holds, as it judges a hover bag', () => {
    expect(messages({ type: 'Row', props: { groupHoverProps: { opacity: '0.5' } } }, 'error')).toHaveLength(1);
    expect(messages({ type: 'Row', props: { currentProps: { p: '-200' } } }, 'error')).toHaveLength(1);
  });
});

describe('negative space steps', () => {
  it('lets a margin or an offset pull by a step, and refuses one on a padding or a gap', () => {
    for (const props of [{ mt: '-200' }, { mx: '-50' }, { top: '-400' }, { hoverProps: { ml: '-150' } }])
      expect(messages({ type: 'Column', props }, 'error'), JSON.stringify(props)).toEqual([]);
    for (const props of [{ p: '-200' }, { gap: '-100' }, { mt: '-210' }])
      expect(messages({ type: 'Column', props }, 'error'), JSON.stringify(props)).toHaveLength(1);
  });
});

describe('border width steps', () => {
  it('takes a step as a width, alone or in a border, and refuses a bare number that is not one', () => {
    for (const props of [
      { borderWidth: '200' },
      { border: '150 solid accent' },
      { hoverProps: { borderTop: '300 dashed border' } },
      { border: '2px solid accent' },
      { border: '0' },
    ])
      expect(messages({ type: 'Column', props }, 'error'), JSON.stringify(props)).toEqual([]);
    for (const props of [
      { borderWidth: '2' },
      { border: '2 solid accent' },
      { focusProps: { borderLeft: '350 solid x' } },
    ])
      expect(messages({ type: 'Column', props }, 'error'), JSON.stringify(props)).toHaveLength(1);
  });
});

describe('size steps', () => {
  it('lets an icon and an avatar take a step of the size scale, but not a step that is not one', () => {
    expect(messages({ type: 'we-icon', props: { size: '450' } }, 'warning')).toEqual([]);
    expect(messages({ type: 'we-avatar', props: { size: '850' } }, 'warning')).toEqual([]);
    expect(messages({ type: 'we-icon', props: { size: 'text' } }, 'warning')).toEqual([]);
    expect(messages({ type: 'we-icon', props: { size: '455' } }, 'warning').length).toBeGreaterThan(0);
  });
});

describe('a token worked out by an expression', () => {
  const errorsOf = (props: SchemaNode['props']) =>
    messages({ type: 'Column', props, $localState: { at: { type: 'string', initial: '13:30' } } }, 'error');

  it('is judged by what the expression can answer, not by every string in it', () => {
    expect(errorsOf({ top: { $: "`${split(local.at, ':')[0] * 60}px`" } })).toEqual([]);
    expect(errorsOf({ r: { $: "local.at == 'noon' ? 'pill' : 'surface'" } })).toEqual([]);
    expect(errorsOf({ r: { $: "['0 100% 0 0', '50%'][hash('curve ' + local.at, 2)]" } })).toEqual([]);
  });

  it('is still caught in an arm, after ??, and in a list or lookup it picks from', () => {
    for (const r of [
      "local.at ? 'card' : '400'",
      "local.at ?? 'card'",
      "['card', '400'][0]",
      "{ a: 'card' }[local.at]",
    ]) {
      expect(errorsOf({ r: { $: r } }), r).toHaveLength(1);
    }
  });
});

describe('a write wired to an event nobody causes', () => {
  const unasked = (node: SchemaNode) => messages(node, 'warning').filter((m) => m.includes('fires without anybody'));
  const create = { $invoke: 'record.create', args: ['TaskBlock', { title: 'x' }] };

  it('warns when an image loading would write', () => {
    expect(unasked({ type: 'img', props: { src: 'a.png', onLoad: create } })).toHaveLength(1);
  });

  it('finds the write inside a handler list and inside a lifecycle callback', () => {
    const nested = { $invoke: 'navigation.navigate', args: ['/'], onSuccess: [create] };
    expect(unasked({ type: 'details', props: { onToggle: [{ $setLocal: 'x', value: 1 }, nested] } })).toHaveLength(1);
  });

  it('says nothing about the same write on a press', () => {
    expect(unasked({ type: 'we-button', props: { onClick: create } })).toEqual([]);
  });

  it('says nothing about an action that may run unasked', () => {
    expect(
      unasked({ type: 'img', props: { src: 'a.png', onLoad: { $invoke: 'navigation.navigate', args: ['/'] } } }),
    ).toEqual([]);
    expect(unasked({ type: 'Grid', props: { onArrange: { $invoke: 'modules.call.setArrangement' } } })).toEqual([]);
  });

  it('says nothing about a blur, which counts as asking once somebody typed', () => {
    expect(unasked({ type: 'we-input', props: { onBlur: create } })).toEqual([]);
  });
});

describe('a dialog asking about what the host asks about anyway', () => {
  const twice = (node: SchemaNode, ctx = context) =>
    validateSemantic(node, ctx)
      .errors.filter((e) => e.severity === 'warning')
      .map((e) => e.message)
      .filter((m) => m.includes('two questions about one click'));
  const sheet = (children: unknown[]) =>
    ({ type: '$if', props: { condition: { $: 'true' }, then: { type: 'we-modal', children } } }) as SchemaNode;
  const deleteButton = {
    type: 'we-button',
    props: { onClick: { $invoke: 'weApp.spaces.removeSpace', args: ['s1'] } },
  };

  it('warns about a confirmation in front of a delete', () => {
    expect(twice(sheet([{ type: 'we-text', children: ['Delete this?'] }, deleteButton]))).toHaveLength(1);
  });

  it('says nothing about a delete pressed directly, which is the shape it asks for', () => {
    expect(twice(deleteButton as SchemaNode)).toEqual([]);
  });

  it('says nothing about a form whose Delete sits beside fields', () => {
    expect(twice(sheet([{ type: 'we-input', props: { value: 'x' } }, deleteButton]))).toEqual([]);
  });

  it('says nothing in host chrome, where no confirmation is raised for it', () => {
    expect(twice(sheet([deleteButton]), asHostChrome(context))).toEqual([]);
  });
});

describe('native elements outside the allowlist', () => {
  const errors = (node: SchemaNode) =>
    messages(node, 'error').filter((m) => m.includes('not an element a template may mount'));

  it('reports a script or an iframe, which render nothing', () => {
    expect(errors({ type: 'script', children: ['x'] })).toHaveLength(1);
    expect(errors({ type: 'Column', children: [{ type: 'iframe', props: { srcdoc: 'x' } }] })).toHaveLength(1);
  });

  it('says nothing about an element on the list', () => {
    expect(errors({ type: 'div', children: [{ type: 'img', props: { src: 'a.png', alt: '' } }] })).toEqual([]);
  });
});

describe('comparing an included relation as if it were an id', () => {
  const included = (m: string) => m.includes('is the included') || m.includes('compares the included');
  const listOf = (expression: string, include = true): SchemaNode => ({
    type: 'Column',
    $queries: {
      events: { entity: 'EventBlock', ...(include ? { include: { location: true } } : {}), limit: 20 },
    },
    children: [{ type: 'we-text', children: [{ $: expression }] }],
  });

  it('warns about a comprehension comparing the relation itself', () => {
    expect(
      messages(listOf("count(local.events.filter(e, e.location == 'p1'))"), 'warning').filter(included),
    ).toHaveLength(1);
  });

  it('warns about a where-object keyed by the relation', () => {
    expect(messages(listOf("find(local.events, { location: 'p1' }).title"), 'warning').filter(included)).toHaveLength(
      1,
    );
  });

  it('says nothing when the comparison reads the id', () => {
    expect(
      messages(listOf("count(local.events.filter(e, e.location.id == 'p1'))"), 'warning').filter(included),
    ).toEqual([]);
  });

  it('says nothing when the query does not include the relation, where it is an id', () => {
    expect(
      messages(listOf("count(local.events.filter(e, e.location == 'p1'))", false), 'warning').filter(included),
    ).toEqual([]);
  });
});

describe('invoking a declared operation', () => {
  const vote: OperationEntry = {
    name: 'polls.vote',
    description: 'Vote on a poll.',
    params: { poll: { type: 'string', required: true }, choice: { type: 'number' } },
    returns: true,
    effects: { entities: { Vote: ['create'] }, categories: {}, bulk: false, destructive: false },
  };
  const clear: OperationEntry = {
    name: 'polls.clear',
    description: 'Clear the votes.',
    params: {},
    returns: false,
    effects: { entities: { Vote: ['delete'] }, categories: {}, bulk: true, destructive: true },
  };
  const ctx = withOperations(context, [vote, clear]);
  const all = (node: SchemaNode, c = ctx) => validateSemantic(node, c).errors;
  const press = (invoke: Record<string, unknown>) =>
    ({ type: 'we-button', props: { onClick: invoke }, children: ['Vote'] }) as SchemaNode;

  it('accepts a call with its params written out', () => {
    expect(all(press({ $invoke: 'ops.polls.vote', args: [{ poll: { $: 'local.poll' }, choice: 2 }] }))).toEqual([]);
  });

  it('refuses an operation nobody registered, with the nearest name', () => {
    const [error] = all(press({ $invoke: 'ops.polls.vot', args: [{ poll: 'p' }] }));
    expect(error?.severity).toBe('error');
    expect(error?.message).toContain('Unknown operation "polls.vot"');
    expect(error?.message).toContain('did you mean "ops.polls.vote"?');
  });

  it('refuses a param it does not declare, a missing required one and a literal of the wrong type', () => {
    const errors = all(press({ $invoke: 'ops.polls.vote', args: [{ pol: 'p', choice: 'two' }] })).map((e) => e.message);
    expect(errors).toEqual([
      'ops.polls.vote has no param "pol" — did you mean "poll"; its params are poll, choice',
      'ops.polls.vote\'s param "choice" is a number, and this call gives a string',
      'ops.polls.vote needs the param "poll" (string), and this call does not give it',
    ]);
  });

  it('leaves params given as one expression to the runner', () => {
    expect(all(press({ $invoke: 'ops.polls.vote', args: [{ $: 'local.params' }] }))).toEqual([]);
  });

  it('warns about a call with no args to an operation that needs some', () => {
    const warnings = all(press({ $invoke: 'ops.polls.vote' })).filter((e) => e.severity === 'warning');
    expect(warnings.map((e) => e.message).join()).toContain('takes arguments');
  });

  it('counts an operation that writes as a write on an event nobody causes', () => {
    const unasked = all({
      type: 'img',
      props: { src: 'a.png', onLoad: { $invoke: 'ops.polls.vote', args: [{ poll: 'p' }] } },
    } as SchemaNode).filter((e) => e.message.includes('fires without anybody'));
    expect(unasked).toHaveLength(1);
  });

  it('knows a destructive operation is confirmed by the host', () => {
    expect(ctx.hostConfirmed?.has('ops.polls.clear')).toBe(true);
    expect(ctx.hostConfirmed?.has('ops.polls.vote')).toBe(false);
  });
});

describe('withEntities', () => {
  it('teaches a context kinds of record it did not know, without touching the original', () => {
    const query: SchemaNode = { type: 'Column', $queries: { rows: { entity: 'Sighting', limit: 5 } } };
    const unknown = (ctx: typeof context) =>
      validateSemantic(query, ctx).errors.filter((e) => e.message.includes('Sighting')).length;
    expect(unknown(context)).toBeGreaterThan(0);
    expect(unknown(withEntities(context, ['Sighting']))).toBe(0);
    expect(context.entityNames.has('Sighting')).toBe(false);
  });
});

/*
  Tokens inside the plain data a prop holds — a globe's layer entries, a menu's items — went
  unchecked: the prop walk opened lists and never an object's own fields, so a misspelt local or
  module member one level into an entry passed and showed up only as a control that did nothing.
*/
describe('tokens inside the data a prop holds', () => {
  const template = (children: SchemaNode[]) =>
    ({
      meta: { name: 'T', description: 'd', icon: 'globe' },
      type: 'Column',
      $localState: { showA: { type: 'boolean', initial: true } },
      children,
    }) as SchemaNode;

  it('checks a layer entry’s expressions and handlers', () => {
    const errors = messages(
      template([
        {
          type: 'CesiumGlobe',
          props: {
            planetLayers: [
              {
                factory: 'pointsLayer',
                enabled: { $: 'local.showB' },
                options: { onSelect: { $setLocal: 'picked', value: { $: 'event' } } },
              },
            ],
          },
        },
      ]),
      'error',
    ).join('\n');
    expect(errors).toContain('local.showB');
    expect(errors).toContain('"picked"');
  });

  it('checks a menu entry’s, inside a group too', () => {
    const errors = messages(
      template([
        {
          type: 'DropdownMenu',
          props: {
            items: [
              {
                type: 'group',
                id: 'g',
                label: 'G',
                hidden: { $: '!modules.globe.drawsSpacez' },
                items: [
                  {
                    type: 'toggle',
                    id: 'x',
                    label: 'X',
                    checked: { $: 'local.showC' },
                    onToggle: { $toggleLocal: 'showD' },
                  },
                ],
              },
            ],
          },
        },
      ]),
      'error',
    ).join('\n');
    expect(errors).toContain('drawsSpacez');
    expect(errors).toContain('local.showC');
    expect(errors).toContain('"showD"');
  });

  it('passes the same entries when every name is right', () => {
    expect(
      messages(
        template([
          { type: 'CesiumGlobe', props: { planetLayers: [{ factory: 'pointsLayer', enabled: { $: 'local.showA' } }] } },
          {
            type: 'DropdownMenu',
            props: {
              items: [
                {
                  type: 'toggle',
                  id: 'a',
                  label: 'A',
                  checked: { $: 'local.showA' },
                  hidden: { $: '!modules.globe.drawsSpace' },
                },
              ],
            },
          },
        ]),
        'error',
      ),
    ).toEqual([]);
  });

  it('does not judge a node-shaped value in an undeclared prop against the scope outside it', () => {
    // A prop the component does not declare as holding a node is data, handed over as it is, so
    // the names in it are the component's business.
    const node = template([{ type: 'GraphView', props: { tooltip: { type: 'Row', children: [{ $: 'row.title' }] } } }]);
    expect(messages(node, 'error')).toEqual([]);
  });

  it('judges a declared node prop as a node, in the scope of the node holding it', () => {
    // `emptyAction` is element-typed in GraphView's declaration: the renderer draws it where the
    // graph is, so it reads what the graph reads and nothing the graph binds.
    const node = template([
      { type: 'GraphView', props: { emptyAction: { type: 'Row', children: [{ $: 'row.title' }] } } },
    ]);
    expect(messages(node, 'error').some((m) => m.includes('row'))).toBe(true);
    const fine = template([{ type: 'GraphView', props: { emptyAction: { type: 'Row', children: ['Start'] } } }]);
    expect(messages(fine, 'error')).toEqual([]);
  });
});

describe('a template’s own record views', () => {
  const template = (recordViews: Record<string, unknown>) =>
    ({
      type: 'Column',
      meta: { name: 't', description: '', icon: 'x', recordViews },
      children: [],
    }) as unknown as SchemaNode;

  it('checks each view as a node of the template', () => {
    const result = validateSemantic(template({ TaskBlock: { type: 'we-nonexistent' } }), context);
    expect(result.errors.some((e) => e.path.startsWith('meta.recordViews.TaskBlock'))).toBe(true);
  });

  it('refuses a key the record page cannot match', () => {
    const result = validateSemantic(template({ 'task block': { type: 'Column' } }), context);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain('meta.recordViews.task block');
  });

  it('accepts an entity, an entity with a kind, and a view named by id', () => {
    const result = validateSemantic(
      template({
        TaskBlock: { type: 'Column' },
        'CollectionBlock:call': { type: 'Column' },
        Proposal: 'proposal-page',
      }),
      context,
    );
    expect(result.errors.filter((e) => e.path.startsWith('meta.recordViews'))).toEqual([]);
  });
});

/*
  Boards, Twitter, YouTube, Instagram and Discord each opened a record with `./board/${board.id}`.
  A record id is a URI, so the browser split it across segments, the route never matched, and every
  detail page opened on its fallback. Nothing said so anywhere.
*/
describe('a record id in the path of an address', () => {
  const PUT_IN_PATH = 'A record id is put into the path';
  const go = (to: unknown, ...rest: unknown[]): SchemaNode => ({
    type: 'we-button',
    props: { onClick: { $invoke: 'navigation.navigate', args: [to, ...rest] } },
  });
  const warned = (node: SchemaNode) => messages(node, 'warning').some((m) => m.startsWith(PUT_IN_PATH));

  it('is warned about, however the path is built', () => {
    expect(warned(go({ $: '`./board/${board.id}`' }))).toBe(true);
    expect(warned(go({ $: "'./photo/' + media.id" }))).toBe(true);
    expect(warned(go({ $: "'./channel/' + local.channelId" }))).toBe(true);
    expect(warned({ type: 'we-link', props: { href: { $: '`/post/${post.id}`' } } })).toBe(true);
  });

  it('is not warned about as a query value, or when what the path holds is no id', () => {
    expect(warned(go('./board', { $: '{ query: { id: board.id } }' }))).toBe(false);
    expect(warned(go({ $: '`./board?id=${board.id}`' }))).toBe(false);
    expect(warned(go({ $: '`/space/${space.uuid}/${nav.segment}`' }))).toBe(false);
    expect(warned(go('./board'))).toBe(false);
  });
});

/*
  A relative path is from the route the node is in (`resolvePath`). Five templates wrote `.` inside a
  route meaning "home", which is that route itself, so their back buttons did nothing.
*/
describe('a relative path that goes nowhere useful', () => {
  const button = (to: string): SchemaNode => ({
    type: 'we-button',
    props: { onClick: { $invoke: 'navigation.navigate', args: [to] } },
  });
  const template = (route: SchemaNode, chrome: SchemaNode[] = []) =>
    ({
      meta: { name: 'T', description: 'd', icon: 'users' },
      type: 'Column',
      children: [...chrome, { type: '$routes' }],
      routes: [{ path: '/board', type: 'Column', children: [route] }],
    }) as unknown as SchemaNode;
  const warned = (node: SchemaNode, words: string) => messages(node, 'warning').some((m) => m.includes(words));
  const SELF = 'goes to the page it is on';
  const CLIMB = 'climbs above the template';

  it('is warned about as . inside a route, or as a link to it', () => {
    expect(warned(template(button('.')), SELF)).toBe(true);
    expect(warned(template({ type: 'we-link', props: { href: './' } }), SELF)).toBe(true);
  });

  it('is warned about when it climbs above the template’s root', () => {
    expect(warned(template(button('../..')), CLIMB)).toBe(true);
    expect(warned(template({ type: 'Column' }, [button('../wall')]), CLIMB)).toBe(true);
  });

  it('is fine as the template’s root, the page above, a child, or . in chrome', () => {
    for (const to of ['~/', '~/wall', '..', '../wall', './cards']) {
      expect(warned(template(button(to)), SELF) || warned(template(button(to)), CLIMB), to).toBe(false);
    }
    expect(warned(template({ type: 'Column' }, [button('.')]), SELF)).toBe(false);
  });

  it('counts a section as a route, and leaves a fragment’s .. alone', () => {
    const view = { ...(button('..') as object), meta: { name: 'V', description: 'd', icon: 'x', role: 'view' } };
    expect(warned(view as SchemaNode, CLIMB)).toBe(false);
    expect(warned(button('../..'), CLIMB)).toBe(false);
  });
});

/*
  A box shaped as a control — `r: 'control'` — that holds nothing to press. A theme with pill buttons
  made every such box a pill: the create-space dialog's note, a task's waiting line.
*/
describe('a box shaped as a control', () => {
  const box = (children: SchemaNode[], r = 'control'): SchemaNode =>
    ({
      meta: { name: 'T', description: 'D', icon: 'i' },
      type: 'Column',
      children: [{ type: 'Row', props: { r, gap: '200' }, children }],
    }) as unknown as SchemaNode;
  const warnings = (node: SchemaNode) => messages(node, 'warning').filter((m) => m.includes('control family'));

  it('is a pill waiting to happen when it holds only words and an icon', () => {
    expect(
      warnings(
        box([
          { type: 'we-icon', props: { name: 'app-window' } },
          { type: 'we-text', children: ['Note'] },
        ]),
      ),
    ).toHaveLength(1);
  });

  it('is right when it holds something to press — a segmented switch, a chip with its remove', () => {
    expect(
      warnings(
        box([
          { type: 'we-button', children: ['Page'] },
          { type: 'we-button', children: ['Canvas'] },
        ]),
      ),
    ).toEqual([]);
    // However deep, and on either side of an `$if`.
    expect(
      warnings(
        box([{ type: '$if', props: { condition: true, then: { type: 'Row', children: [{ type: 'we-button' }] } } }]),
      ),
    ).toEqual([]);
  });

  it('gives a module part the benefit of the doubt — it may well be a button', () => {
    expect(warnings(box([{ type: '$part', props: { id: 'call.continueCallButton' } }]))).toEqual([]);
  });

  it('says nothing about a box in the surface family', () => {
    expect(warnings(box([{ type: 'we-text', children: ['Note'] }], 'surface'))).toEqual([]);
  });

  it('points a row at the item family, which takes it without a word', () => {
    const row = box([{ type: 'we-text', children: ['Inbox'] }]);
    expect(warnings(row)[0]).toContain("r: 'item'");
    const item = box([{ type: 'we-text', children: ['Inbox'] }], 'item');
    expect(messages(item, 'warning')).toEqual([]);
    expect(messages(item, 'error')).toEqual([]);
  });
});

describe('children that are never drawn', () => {
  const meta = { name: 'T', description: 'd', icon: 'house' };

  it('refuses children on $if, which draws then or else', () => {
    const node = {
      type: '$if',
      props: { condition: true, then: { type: 'we-text', children: ['shown'] } },
      children: [{ type: 'we-text', children: ['never'] }],
    } as SchemaNode;
    expect(messages(node, 'error').join(' ')).toMatch(/draws its "then" or its "else", never children/);
  });

  it('accepts an $if with then and else only', () => {
    const node = {
      type: '$if',
      props: {
        condition: true,
        then: { type: 'we-text', children: ['a'] },
        else: { type: 'we-text', children: ['b'] },
      },
    } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });

  it('refuses a $slot in a template, which has no anchors', () => {
    const node = {
      meta,
      type: 'Column',
      children: [{ type: '$slot', props: { anchor: 'call-controls' } }],
    } as SchemaNode;
    expect(messages(node, 'error').join(' ')).toMatch(/\$slot" \} is an outlet in a module's own chrome/);
  });

  it("accepts a $slot in a fragment, which may be a module's chrome", () => {
    const node = { type: 'Row', children: [{ type: '$slot', props: { anchor: 'call-controls' } }] } as SchemaNode;
    expect(messages(node, 'error')).toEqual([]);
  });
});

describe('leaveGuard', () => {
  const form = (leaveGuard: unknown): SchemaNode =>
    ({
      type: 'Column',
      $localState: { draft: { type: 'string', initial: '' } },
      leaveGuard,
      children: [{ type: 'we-text', children: [{ $: 'local.draft' }] }],
    }) as SchemaNode;

  it("reads `when` in the node's own scope, its locals included", () => {
    expect(messages(form({ when: { $: "local.draft != ''" }, message: 'Your note is not saved.' }), 'error')).toEqual(
      [],
    );
  });

  it('judges `when` as an expression, as it would a prop', () => {
    expect(messages(form({ when: { $: 'local.missing' } }), 'error').join(' ')).toMatch(/missing/);
  });

  it('refuses a guard with no `when`, and a message that is not text', () => {
    expect(messages(form({ message: 'Unsaved' }), 'error').join(' ')).toMatch(/leaveGuard is/);
    expect(messages(form({ when: true, message: 3 }), 'error').join(' ')).toMatch(/leaveGuard.message is text/);
  });
});

describe('the current dataset', () => {
  it("rejects a field read off currentDataset, the backend's own handle", () => {
    const node: SchemaNode = {
      type: '$if',
      props: { condition: { $: 'space.id == currentDataset.id' }, then: { type: 'we-text', children: ['x'] } },
    };
    expect(messages(node, 'error').some((m) => m.startsWith('currentDataset.id:'))).toBe(true);
  });

  it('accepts currentDataset as a value', () => {
    const node: SchemaNode = {
      type: '$if',
      props: { condition: { $: 'currentDataset' }, then: { type: 'we-text', children: ['x'] } },
    };
    expect(messages(node, 'error').filter((m) => m.startsWith('currentDataset'))).toEqual([]);
  });
});

describe('$page', () => {
  const template = (children: SchemaNode[]) =>
    ({ meta: { name: 'T', description: 'd', icon: 'bug' }, type: 'Column', children }) as SchemaNode;
  const inPanel = (page: SchemaNode) =>
    ({
      ...template([]),
      meta: { name: 'T', description: 'd', icon: 'bug', panels: [{ id: 'page', node: page }] },
    }) as SchemaNode;
  const pageErrors = (node: SchemaNode) => messages(node, 'error').filter((m) => m.includes('$page'));

  it('is accepted in a panel, with a path from the panel’s inputs or a string', () => {
    expect(
      pageErrors(
        inPanel({ type: '$page', props: { path: { $: 'panel.inputs.path' }, query: { $: 'panel.inputs.query' } } }),
      ),
    ).toEqual([]);
    expect(pageErrors(inPanel({ type: '$page', props: { path: '/space/abc/calls' } }))).toEqual([]);
  });

  it('needs a path, which would otherwise open at the template’s root', () => {
    expect(pageErrors(inPanel({ type: '$page' }))).toEqual([expect.stringContaining('needs a "path"')]);
    expect(pageErrors(inPanel({ type: '$page', props: { path: '' } }))).toEqual([
      expect.stringContaining('needs a "path"'),
    ]);
  });

  it('belongs in a panel: the template’s own flow draws its routes with $routes', () => {
    const node = { ...template([]), children: [{ type: '$page', props: { path: '/x' } }] } as SchemaNode;
    expect(pageErrors(node)).toEqual([expect.stringContaining('belongs in a panel')]);
  });
});

describe('inset families', () => {
  it('takes a family on each axis it has a length for', () => {
    for (const props of [
      { p: 'item' },
      { px: 'gutter' },
      { py: 'bar', px: 'item' },
      { gap: 'group' },
      { gap: 'lines' },
    ])
      expect(messages({ type: 'Column', props }, 'error'), JSON.stringify(props)).toEqual([]);
    for (const props of [{ py: 'gutter' }, { p: 'gutter' }, { gap: 'item' }])
      expect(messages({ type: 'Column', props }, 'error').length, JSON.stringify(props)).toBeGreaterThan(0);
  });
});

describe('keyword props', () => {
  it('takes the words a keyword prop knows, a CSS-wide keyword and a variable', () => {
    for (const node of [
      { type: 'Column', props: { display: 'table-cell', verticalAlign: 'middle' } },
      { type: 'we-badge', props: { verticalAlign: 'text-bottom', position: 'inherit' } },
      { type: 'Row', props: { hoverProps: { cursor: 'pointer' }, textAlign: 'var(--x)' } },
    ] as SchemaNode[])
      expect(messages(node, 'error'), JSON.stringify(node)).toEqual([]);
  });

  it('refuses a word it does not know, in a prop, a state bag or an expression', () => {
    for (const node of [
      { type: 'Column', props: { verticalAlign: 'center' } },
      { type: 'we-badge', props: { position: 'nope' } },
      { type: 'Row', props: { hoverProps: { cursor: 'hand' } } },
      { type: 'Row', props: { textAlign: { $: "local.wide ? 'middle' : 'left'" } } },
    ] as SchemaNode[])
      expect(
        messages(node, 'error').filter((m) => m.includes('is not a value of')),
        JSON.stringify(node),
      ).toHaveLength(1);
  });
});

describe('keyword props that take more than their words', () => {
  it('takes a variable weight, a logical alignment and an empty answer', () => {
    for (const node of [
      { type: 'we-text', props: { fontWeight: '480', textAlign: 'start' } },
      { type: 'we-text', props: { fontWeight: { $: "local.on ? 'semibold' : ''" }, textAlign: 'end' } },
    ] as SchemaNode[])
      expect(messages(node, 'error'), JSON.stringify(node)).toEqual([]);
    expect(messages({ type: 'we-text', props: { fontWeight: '1200' } }, 'error')).toHaveLength(1);
  });
});
