import { describe, expect, it } from 'vitest';

import type { ContextData } from '../src/contextTypes';
import type { ValidationContext } from '../src/semanticValidation';
import {
  asBuiltIn,
  buildValidationContext,
  requiresIssues,
  validateSchema,
  validateSemantic,
} from '../src/semanticValidation';
import { TEMPLATE_SCHEMA_VERSION } from '../src/templateFormat';

// ── Test helpers ───────────────────────────────────────────────────

function makeContext(overrides?: Partial<ContextData>): ContextData {
  return {
    primitives: [
      {
        tagName: 'we-button',
        className: 'Button',
        superclass: 'DesignSystemElement',
        ownProps: [
          { name: 'text', type: 'string', optional: true },
          { name: 'variant', type: 'ButtonVariant', optional: true },
          { name: 'disabled', type: 'boolean', optional: true },
          { name: 'loading', type: 'boolean', optional: true },
        ],
      },
      {
        tagName: 'we-text',
        className: 'Text',
        superclass: 'DesignSystemElement',
        ownProps: [
          { name: 'tag', type: 'string', optional: true },
          { name: 'inline', type: 'boolean', optional: true },
        ],
      },
      {
        tagName: 'we-icon',
        className: 'Icon',
        superclass: 'LayoutElement',
        ownProps: [
          { name: 'name', type: 'string', optional: false },
          { name: 'size', type: 'string', optional: true },
          { name: 'color', type: 'string', optional: true },
        ],
      },
      {
        tagName: 'we-animated-icon',
        className: 'AnimatedIcon',
        superclass: 'LayoutElement',
        ownProps: [{ name: 'size', type: 'string', optional: true }],
      },
    ],
    components: [
      {
        name: 'Column',
        props: [
          { name: 'gap', type: 'string', optional: true },
          { name: 'width', type: 'string', optional: true },
          { name: 'height', type: 'string', optional: true },
          { name: 'ax', type: 'string', optional: true },
          { name: 'ay', type: 'string', optional: true },
          { name: 'bg', type: 'string', optional: true },
        ],
        source: 'components',
      },
      {
        name: 'Row',
        props: [
          { name: 'gap', type: 'string', optional: true },
          { name: 'ay', type: 'string', optional: true },
        ],
        source: 'components',
      },
    ],
    models: [
      { name: 'TaskBlock', className: 'TaskBlock', fields: [], relations: [] },
      { name: 'PostBlock', className: 'PostBlock', fields: [], relations: [] },
    ],
    tokens: [],
    storeEntries: [
      {
        name: 'sessionStore',
        state: { loading: { type: 'boolean' }, me: { type: 'object' } },
        actions: ['login'],
      },
      // WE's own app contracts, each area an entry of its own, as the generated context has them.
      {
        name: 'weApp.session',
        state: { bootState: { type: 'string' } },
        actions: [],
        homes: { bootState: 'sessionStore' },
      },
      { name: 'weApp.chrome', state: {}, actions: ['setCreateSpaceOpen'], homes: { setCreateSpaceOpen: 'shellStore' } },
      {
        name: 'navigation',
        state: { currentPath: { type: 'string' } },
        actions: ['navigate'],
        homes: { currentPath: 'routeStore', navigate: 'routeStore' },
      },
      { name: 'routeStore', state: {}, actions: [] },
      {
        name: 'themeStore',
        state: { themes: { type: 'array' }, currentTheme: { type: 'string' } },
        actions: ['setThemes', 'setCurrentTheme'],
      },
      { name: 'spaceStore', state: { taskStates: { type: 'array' } }, actions: ['copyShareLink'] },
      { name: 'datasetStore', state: { currentDataset: { type: 'object' } }, actions: [] },
    ],
    ...overrides,
  };
}

function ctx(overrides?: Partial<ContextData>): ValidationContext {
  return buildValidationContext(makeContext(overrides));
}

// ── Tests ──────────────────────────────────────────────────────────

describe('buildValidationContext', () => {
  it('builds component names from primitives and components', () => {
    const c = ctx();
    expect(c.componentNames.has('we-button')).toBe(true);
    expect(c.componentNames.has('we-text')).toBe(true);
    expect(c.componentNames.has('Column')).toBe(true);
    expect(c.componentNames.has('Row')).toBe(true);
    expect(c.componentNames.has('we-unknown')).toBe(false);
  });

  it('merges DS props per layer for primitives', () => {
    const c = ctx();
    // DesignSystemElement gets all layers
    const buttonProps = c.componentProps.get('we-button')!;
    expect(buttonProps.has('text')).toBe(true); // own prop
    expect(buttonProps.has('bg')).toBe(true); // visual DS prop
    expect(buttonProps.has('gap')).toBe(true); // flex DS prop
    expect(buttonProps.has('fontSize')).toBe(true); // typography DS prop

    // LayoutElement gets layout only
    const iconProps = c.componentProps.get('we-icon')!;
    expect(iconProps.has('name')).toBe(true); // own prop
    expect(iconProps.has('width')).toBe(true); // layout DS prop
    expect(iconProps.has('bg')).toBe(false); // visual — not on LayoutElement
    expect(iconProps.has('gap')).toBe(false); // flex — not on LayoutElement
  });

  it('builds store names and members', () => {
    const c = ctx();
    expect(c.storeNames.has('sessionStore')).toBe(true);
    expect(c.storeNames.has('routeStore')).toBe(true);
    expect(c.storeNames.has('unknownStore')).toBe(false);

    const adamMembers = c.storeMembers.get('sessionStore')!;
    expect(adamMembers.has('loading')).toBe(true);
    expect(adamMembers.has('login')).toBe(true);

    const navigation = c.storeMembers.get('navigation')!;
    expect(navigation.has('navigate')).toBe(true);
    expect(c.storeMembers.get('routeStore')!.has('navigate')).toBe(false);
    expect(c.movedMembers.get('routeStore.navigate')).toBe('navigation.navigate');
  });

  it('builds model names', () => {
    const c = ctx();
    expect(c.entityNames.has('TaskBlock')).toBe(true);
    expect(c.entityNames.has('PostBlock')).toBe(true);
    expect(c.entityNames.has('Unknown')).toBe(false);
  });

  it('builds prop type map', () => {
    const c = ctx();
    const buttonTypes = c.componentPropTypes.get('we-button')!;
    expect(buttonTypes.get('disabled')).toBe('boolean');
    expect(buttonTypes.get('text')).toBe('string');
    // ButtonVariant is a named type → classified as 'string'
    expect(buttonTypes.get('variant')).toBe('string');
  });
});

describe('foreign elements a seed allows', () => {
  const withRating = () =>
    buildValidationContext(
      makeContext({
        foreignElements: [
          {
            tagName: 'sl-rating',
            package: '@shoelace-style/shoelace',
            props: [
              { name: 'value', type: 'number', optional: true },
              { name: 'max', type: 'number', optional: true },
            ],
            events: ['sl-change'],
          },
        ],
      }),
    );

  it('accepts the tag, its documented props and an exact-name event handler', () => {
    const result = validateSemantic(
      {
        type: 'sl-rating',
        props: {
          value: 3,
          max: 5,
          'on:sl-change': { $invoke: 'navigation.navigate', args: [{ $: 'event.target.value' }] },
        },
      },
      withRating(),
    );
    expect(result.errors.filter((e) => e.severity === 'error')).toEqual([]);
    expect(result.errors.filter((e) => e.message.includes('Unknown prop'))).toEqual([]);
  });

  it('warns on a prop the element does not document — a design-system prop included', () => {
    const result = validateSemantic({ type: 'sl-rating', props: { vlaue: 3 } }, withRating());
    expect(result.errors.map((e) => e.message).join('\n')).toContain('Unknown prop "vlaue"');
  });

  it('still refuses a hyphenated tag nobody allowed', () => {
    const result = validateSemantic({ type: 'sl-button' }, withRating());
    expect(result.errors[0]?.message).toContain('Unknown component "sl-button"');
  });
});

describe('unknown component', () => {
  it('errors for unknown component type', () => {
    const result = validateSemantic({ type: 'we-buttn' }, ctx());
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].severity).toBe('error');
    expect(result.errors[0].message).toContain('Unknown component "we-buttn"');
  });

  it('suggests close matches', () => {
    const result = validateSemantic({ type: 'we-buttn' }, ctx());
    expect(result.errors[0].message).toContain('Did you mean "we-button"?');
  });

  it('no suggestion for distant names', () => {
    const result = validateSemantic({ type: 'completely-wrong' }, ctx());
    expect(result.errors[0].message).not.toContain('Did you mean');
  });

  it('passes for known primitive', () => {
    const result = validateSemantic({ type: 'we-button' }, ctx());
    const typeErrors = result.errors.filter((e) => e.path.endsWith('.type'));
    expect(typeErrors).toHaveLength(0);
  });

  it('passes for known component', () => {
    const result = validateSemantic({ type: 'Column' }, ctx());
    const typeErrors = result.errors.filter((e) => e.path.endsWith('.type'));
    expect(typeErrors).toHaveLength(0);
  });

  it('skips $if operator nodes', () => {
    const result = validateSemantic({ type: '$if', props: { condition: true, then: 'hi' } }, ctx());
    const typeErrors = result.errors.filter((e) => e.message.includes('Unknown component'));
    expect(typeErrors).toHaveLength(0);
  });

  it('skips $each operator nodes', () => {
    const result = validateSemantic({ type: '$each', props: { source: [], as: 'item' } }, ctx());
    const typeErrors = result.errors.filter((e) => e.message.includes('Unknown component'));
    expect(typeErrors).toHaveLength(0);
  });

  it('skips native HTML elements', () => {
    const result = validateSemantic({ type: 'div' }, ctx());
    expect(result.errors).toHaveLength(0);

    const result2 = validateSemantic({ type: 'span' }, ctx());
    expect(result2.errors).toHaveLength(0);

    const result3 = validateSemantic({ type: 'h1' }, ctx());
    expect(result3.errors).toHaveLength(0);
  });
});

describe('unknown prop', () => {
  it('warns for unknown prop on known component', () => {
    const result = validateSemantic({ type: 'we-button', props: { colour: 'red' } }, ctx());
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].severity).toBe('warning');
    expect(result.errors[0].message).toContain('Unknown prop "colour"');
  });

  it('passes for known own prop', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: 'Click me' } }, ctx());
    expect(result.errors).toHaveLength(0);
  });

  it('passes an ARIA attribute and a role on anything, as it does a data attribute', () => {
    const result = validateSemantic(
      { type: 'Row', props: { role: 'button', 'aria-current': 'page', 'aria-label': 'Back', 'data-we-handle': '' } },
      ctx(),
    );
    expect(result.errors).toHaveLength(0);
    // Only those: a near-miss of one is still a word nobody reads.
    const typo = validateSemantic({ type: 'Row', props: { arialabel: 'Back' } }, ctx());
    expect(typo.errors.map((e) => e.message).join('\n')).toContain('Unknown prop "arialabel"');
  });

  it('passes for valid DS prop on DesignSystemElement', () => {
    const result = validateSemantic({ type: 'we-button', props: { bg: 'accent-500', gap: '300' } }, ctx());
    expect(result.errors).toHaveLength(0);
  });

  it('warns for DS prop from unsupported layer with helpful message', () => {
    // we-icon extends LayoutElement — only has layout layer
    const result = validateSemantic({ type: 'we-icon', props: { name: 'check', bg: 'red' } }, ctx());
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('"bg" requires the visual layer');
  });

  it('skips unknown components (already errored)', () => {
    const result = validateSemantic({ type: 'we-unknown', props: { anything: 'goes' } }, ctx());
    // Should have unknown component error, but NOT unknown prop warning
    const propErrors = result.errors.filter((e) => e.message.includes('Unknown prop'));
    expect(propErrors).toHaveLength(0);
  });

  it('styles prop is always valid', () => {
    const result = validateSemantic({ type: 'we-button', props: { styles: { color: 'red' } } }, ctx());
    const propErrors = result.errors.filter((e) => e.message.includes('Unknown prop'));
    expect(propErrors).toHaveLength(0);
  });

  it('event handlers are always valid', () => {
    const result = validateSemantic(
      { type: 'we-button', props: { onClick: { $invoke: 'navigation.navigate' } } },
      ctx(),
    );
    const propErrors = result.errors.filter((e) => e.message.includes('Unknown prop'));
    expect(propErrors).toHaveLength(0);
  });
});

describe('prop type mismatch', () => {
  it('warns when boolean expected but string given', () => {
    const result = validateSemantic({ type: 'we-button', props: { disabled: 'yes' } }, ctx());
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].severity).toBe('warning');
    expect(result.errors[0].message).toContain('expects boolean, got string');
  });

  it('warns when string expected but number given', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: 42 } }, ctx());
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('expects string, got number');
  });

  it('skips token objects', () => {
    const result = validateSemantic(
      { type: 'we-button', props: { disabled: { $store: 'sessionStore.loading' } } },
      ctx(),
    );
    const typeErrors = result.errors.filter((e) => e.message.includes('expects'));
    expect(typeErrors).toHaveLength(0);
  });

  it('passes for correct type', () => {
    const result = validateSemantic({ type: 'we-button', props: { disabled: true, text: 'hello' } }, ctx());
    expect(result.errors).toHaveLength(0);
  });
});

describe('unknown store', () => {
  it('errors for a read of an unknown store', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: { $: 'userStore.name' } } }, ctx());
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('Unknown store "userStore"'))).toBe(
      true,
    );
  });

  it('passes for known store', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: { $: 'sessionStore.loading' } } }, ctx());
    const storeErrors = result.errors.filter((e) => e.message.includes('Unknown store'));
    expect(storeErrors).toHaveLength(0);
  });

  // Which modules exist is a property of the deployment's seed, not of this build, so `modules` is a
  // namespace with nothing to check members against. Without it a module's own fragments — the only
  // schemas that *have* to reference their store this way — failed on their first token and could not
  // be validated at all.
  it('accepts the modules namespace, whatever the module id', () => {
    const result = validateSemantic(
      {
        type: 'we-button',
        props: {
          text: { $: 'modules.transcribe.pending' },
          onClick: { $invoke: 'modules.somethingNobodyHasWrittenYet.toggle' },
        },
      },
      ctx(),
    );
    expect(result.errors.filter((e) => e.message.includes('Unknown store'))).toHaveLength(0);
    expect(result.errors.filter((e) => e.message.includes('Unknown member'))).toHaveLength(0);
    expect(result.errors.filter((e) => e.message.includes('Unknown method'))).toHaveLength(0);
  });
});

describe('$slot outlet', () => {
  it('accepts a named anchor', () => {
    const result = validateSemantic({ type: '$slot', props: { anchor: 'call-controls' } }, ctx());
    expect(result.errors.filter((e) => e.path.includes('anchor'))).toHaveLength(0);
  });

  // The host resolves the marker before the renderer sees it, so a missing anchor renders nothing and
  // looks exactly like an anchor nobody contributed to. Nothing else would ever report it.
  it.each([
    ['no props at all', { type: '$slot' }],
    ['no anchor', { type: '$slot', props: {} }],
    ['an empty anchor', { type: '$slot', props: { anchor: '' } }],
    ['a non-string anchor', { type: '$slot', props: { anchor: 42 } }],
  ])('errors on %s', (_case, node) => {
    const result = validateSemantic(node, ctx());
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('$slot'))).toBe(true);
  });

  it('is found nested inside other chrome, where a module actually puts it', () => {
    const result = validateSemantic(
      { type: 'Row', children: [{ type: 'we-button' }, { type: '$slot', props: {} }] },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('$slot'))).toBe(true);
  });
});

describe('unknown store member', () => {
  it('warns for unknown member path', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: { $: 'sessionStore.nonExistent' } } }, ctx());
    expect(
      result.errors.some((e) => e.severity === 'warning' && e.message.includes('Unknown member "nonExistent"')),
    ).toBe(true);
  });

  it('passes for known member', () => {
    const result = validateSemantic({ type: 'we-button', props: { text: { $: 'sessionStore.loading' } } }, ctx());
    const memberErrors = result.errors.filter((e) => e.message.includes('Unknown member'));
    expect(memberErrors).toHaveLength(0);
  });
});

describe('a read status', () => {
  const unknown = (result: { errors: { message: string }[] }) =>
    result.errors.filter((e) => e.message.includes('Unknown member') || e.message.includes('not declared'));

  it("names a state member's status beside it", () => {
    const result = validateSemantic(
      { type: 'we-text', props: { text: { $: "sessionStore.loadingStatus.state == 'ready'" } } },
      ctx(),
    );
    expect(unknown(result)).toHaveLength(0);
  });

  it('names nothing for a member that does not exist', () => {
    const result = validateSemantic({ type: 'we-text', props: { text: { $: 'sessionStore.nopeStatus' } } }, ctx());
    expect(result.errors.some((e) => e.message.includes('Unknown member "nopeStatus"'))).toBe(true);
  });

  it("names a hoisted query's status, and only the query's", () => {
    const tree = (expr: string) => ({
      type: 'Column',
      $queries: { tasks: { entity: 'TaskBlock' } },
      children: [{ type: 'we-text', props: { text: { $: expr } } }],
    });
    expect(unknown(validateSemantic(tree('answered(local.tasksStatus)'), ctx()))).toHaveLength(0);
    expect(unknown(validateSemantic(tree('local.tasksLoaded'), ctx())).length).toBeGreaterThan(0);
  });
});

describe('the retired spelling', () => {
  it('refuses the old token by name, saying what it is now', () => {
    const old = { ['$' + 'action']: 'navigation.navigate', args: ['/'] };
    const result = validateSemantic({ type: 'we-button', props: { onClick: old } }, ctx());
    expect(result.errors).toContainEqual(
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('is now $invoke') }),
    );
  });
});

describe('an action called with nothing', () => {
  const needs = () =>
    ctx({
      storeEntries: [{ name: 'navigation', state: {}, actions: ['navigate', 'back'], needsArgs: ['navigate'] }],
    });
  const warned = (token: Record<string, unknown>) =>
    validateSemantic({ type: 'we-button', props: { onClick: token } }, needs()).errors.some(
      (e) => e.severity === 'warning' && e.message.includes('takes arguments'),
    );

  it('warns when an action that needs arguments is given none, or an empty list', () => {
    expect(warned({ $invoke: 'navigation.navigate' })).toBe(true);
    expect(warned({ $invoke: 'navigation.navigate', args: [] })).toBe(true);
  });

  it('says nothing when the arguments are written, or the action needs none', () => {
    expect(warned({ $invoke: 'navigation.navigate', args: ['/home'] })).toBe(false);
    expect(warned({ $invoke: 'navigation.back' })).toBe(false);
  });
});

describe('unknown action', () => {
  it('errors for $invoke with unknown store', () => {
    const result = validateSemantic({ type: 'we-button', props: { onClick: { $invoke: 'userStore.save' } } }, ctx());
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('Unknown store "userStore"'))).toBe(
      true,
    );
  });

  it('warns for $invoke with unknown method on known store', () => {
    const result = validateSemantic({ type: 'we-button', props: { onClick: { $invoke: 'sessionStore.goTo' } } }, ctx());
    expect(result.errors.some((e) => e.severity === 'warning' && e.message.includes('Unknown method "goTo"'))).toBe(
      true,
    );
  });

  it('passes for known action', () => {
    const result = validateSemantic(
      { type: 'we-button', props: { onClick: { $invoke: 'navigation.navigate' } } },
      ctx(),
    );
    const actionErrors = result.errors.filter((e) => e.message.includes('Unknown'));
    expect(actionErrors).toHaveLength(0);
  });
});

describe('event/arg inside $invoke args', () => {
  const nested = (args: unknown[]) =>
    validateSemantic(
      { type: 'we-button', props: { onClick: { $invoke: 'navigation.navigate', args } } },
      ctx(),
    ).errors.filter((e) => e.severity === 'error' && e.message.includes('nested inside another token'));

  it('errors when an expression about the event is nested inside another token', () => {
    // The bug this exists for: args resolve once at render time, so a token wrapping the expression
    // evaluates before any event exists. The argument is a constant, and a switch bound to it only
    // ever sends one value. Nothing throws.
    expect(nested(['notes', { $setLocal: 'x', merge: { a: { $: 'event.detail' } } }])).toHaveLength(1);
  });

  it('errors however deeply the expression is buried', () => {
    expect(nested([{ $query: { entity: 'TaskBlock', where: { id: { $: 'arg.value' } } } }])).toHaveLength(1);
  });

  it('allows a top-level event expression, which is the form that reaches call time', () => {
    expect(nested(['notes', { $: 'event.detail' }])).toHaveLength(0);
    expect(nested([{ $: 'arg' }])).toHaveLength(0);
    expect(nested([{ $: '!arg.detail.value' }])).toHaveLength(0);
  });

  it('leaves nested tokens alone when no event is involved', () => {
    expect(nested([{ $query: { entity: 'TaskBlock', where: { id: { $: 'sessionStore.me' } } } }])).toHaveLength(0);
  });

  it('rejects the old string spelling of a reference in args', () => {
    const errors = validateSemantic(
      { type: 'we-button', props: { onClick: { $invoke: 'navigation.navigate', args: ['$event.detail'] } } },
      ctx(),
    ).errors.filter((e) => e.message.includes('old string spelling'));
    expect(errors).toHaveLength(1);
  });
});

describe('unknown model', () => {
  it('errors for $query.model with unknown model name', () => {
    const result = validateSemantic({ type: 'we-button', props: { data: { $query: { entity: 'Taks' } } } }, ctx());
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('Unknown model "Taks"'))).toBe(true);
  });

  it('suggests close model matches', () => {
    const result = validateSemantic({ type: 'we-button', props: { data: { $query: { entity: 'TasBlock' } } } }, ctx());
    expect(result.errors.some((e) => e.message.includes('Did you mean "TaskBlock"'))).toBe(true);
  });

  it('passes for known model', () => {
    const result = validateSemantic({ type: 'we-button', props: { data: { $query: { entity: 'TaskBlock' } } } }, ctx());
    const modelErrors = result.errors.filter((e) => e.message.includes('Unknown model'));
    expect(modelErrors).toHaveLength(0);
  });
});

describe('$local scope', () => {
  const meta = { name: 'T', description: '', icon: 'gear' };

  it('errors for a local read with no $localState in scope', () => {
    const result = validateSemantic({ meta, type: 'we-button', props: { text: { $: 'local.name' } } }, ctx());
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('name'))).toBe(true);
  });

  it('stays silent for a fragment, whose scope belongs to whatever page composes it', () => {
    // `meta` is what makes a schema self-contained. A bare node is a piece of something else, and
    // `$localState` is scoped to the node declaring it — so a section reading state its host page
    // owns is correct, and judging it standalone reports an error about working code. The shell's
    // language settings section was flagged three times for reading a field the `/languages` route
    // declares. The check still runs in full against that route, where the answer is knowable.
    const result = validateSemantic({ type: 'we-button', props: { text: { $: 'local.name' } } }, ctx());
    expect(result.errors.filter((e) => e.severity === 'error')).toEqual([]);
  });

  it('still catches an undeclared field in a fragment that declares some state', () => {
    // Only the "nothing in scope" case is unknowable standalone. Once a fragment declares its own
    // state, a reference outside it is wrong no matter what composes it.
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { text: { $: 'local.other' } } }],
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('other'))).toBe(true);
  });

  it('errors for a read of an undeclared field', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { text: { $: 'local.nme' } } }],
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('nme'))).toBe(true);
  });

  it('passes for declared field', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { text: { $: 'local.name' } } }],
      },
      ctx(),
    );
    expect(result.errors.filter((e) => e.severity === 'error')).toHaveLength(0);
  });

  it('works with nested $localState (merged scope)', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [
          {
            type: 'Column',
            $localState: { email: { type: 'string', initial: '' } },
            children: [
              { type: 'we-button', props: { text: { $: 'local.name' } } },
              { type: 'we-button', props: { text: { $: 'local.email' } } },
            ],
          },
        ],
      },
      ctx(),
    );
    expect(result.errors.filter((e) => e.severity === 'error')).toHaveLength(0);
  });

  it('checks the field named by error() against scope', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-text', props: { tag: { $: "error('nme')" } } }],
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('nme'))).toBe(true);
  });

  it('checks $setLocal token against scope', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { onClick: { $setLocal: 'typo', from: '$event.detail' } } }],
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.severity === 'error' && e.message.includes('$setLocal references "typo"'))).toBe(
      true,
    );
  });

  it('skips $touch: "$all"', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { onClick: { $touch: '$all' } } }],
      },
      ctx(),
    );
    const touchErrors = result.errors.filter((e) => e.message.includes('$touch'));
    expect(touchErrors).toHaveLength(0);
  });

  it('skips $formValid: "$scope"', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        $localState: { name: { type: 'string', initial: '' } },
        children: [{ type: 'we-button', props: { disabled: { $formValid: '$scope' } } }],
      },
      ctx(),
    );
    const formErrors = result.errors.filter((e) => e.message.includes('$formValid'));
    expect(formErrors).toHaveLength(0);
  });
});

describe('route validation', () => {
  it('warns for duplicate route paths', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        routes: [
          { type: 'div', path: '/home' },
          { type: 'div', path: '/settings' },
          { type: 'div', path: '/settings' },
        ],
        children: [{ type: '$routes' }],
      },
      ctx(),
    );
    expect(
      result.errors.some((e) => e.severity === 'warning' && e.message.includes('Duplicate route path "/settings"')),
    ).toBe(true);
  });

  it('warns for routes without $routes outlet', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        routes: [{ type: 'div', path: '/home' }],
        children: [{ type: 'we-text' }],
      },
      ctx(),
    );
    expect(
      result.errors.some((e) => e.severity === 'warning' && e.message.includes('no { type: "$routes" } in children')),
    ).toBe(true);
  });

  it('warns for orphaned $routes', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        children: [{ type: '$routes' }],
      },
      ctx(),
    );
    expect(
      result.errors.some((e) => e.severity === 'warning' && e.message.includes('no "routes" array on any ancestor')),
    ).toBe(true);
  });

  it('passes when routes and $routes outlet match', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        routes: [
          { type: 'div', path: '/home' },
          { type: 'div', path: '/settings' },
        ],
        children: [{ type: '$routes' }],
      },
      ctx(),
    );
    const routeErrors = result.errors.filter((e) => e.message.includes('routes') || e.message.includes('$routes'));
    expect(routeErrors).toHaveLength(0);
  });

  it('errors when routes array is on a non-root child node', () => {
    // The AI mistake: routes defined on an inner Column child instead of the root.
    // The router never reads routes from arbitrary children — they are dead code.
    const result = validateSemantic(
      {
        type: 'Column',
        children: [
          {
            type: 'Column',
            routes: [{ type: 'div', path: '/posts' }],
            children: [{ type: '$routes' }],
          },
        ],
      },
      ctx(),
    );
    expect(
      result.errors.some(
        (e) =>
          e.severity === 'error' &&
          e.message.includes('non-root, non-route child node') &&
          e.message.includes('routes'),
      ),
    ).toBe(true);
  });

  it('errors when a route entry uses type "$routes"', () => {
    // The AI mistake: { "path": "/posts", "type": "$routes" } renders null as a leaf route.
    const result = validateSemantic(
      {
        type: 'Column',
        routes: [
          { type: '$routes', path: '/posts' },
          { type: 'div', path: '/home' },
        ],
        children: [{ type: '$routes' }],
      },
      ctx(),
    );
    expect(
      result.errors.some(
        (e) =>
          e.severity === 'error' && e.message.includes('renders null as a leaf route') && e.message.includes('/posts'),
      ),
    ).toBe(true);
  });

  it('passes for nested routes on a route entry', () => {
    // A route entry itself (not a plain child) is allowed to have its own routes array.
    const result = validateSemantic(
      {
        type: 'Column',
        routes: [
          {
            type: 'Row',
            path: '/space',
            routes: [
              { type: 'div', path: '/' },
              { type: 'div', path: '/posts' },
            ],
            children: [{ type: '$routes' }],
          },
        ],
        children: [{ type: '$routes' }],
      },
      ctx(),
    );
    const routeErrors = result.errors.filter(
      (e) => e.message.includes('non-root') || e.message.includes('renders null'),
    );
    expect(routeErrors).toHaveLength(0);
  });
});

describe('nested detection', () => {
  it('finds a store inside a ternary test', () => {
    const result = validateSemantic(
      { type: 'we-button', props: { disabled: { $: 'unknownStore.value ? true : false' } } },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('unknownStore'))).toBe(true);
  });

  it('finds a store inside an interpolation', () => {
    const result = validateSemantic({ type: 'we-text', props: { tag: { $: '`Hello ${badStore.name}`' } } }, ctx());
    expect(result.errors.some((e) => e.message.includes('badStore'))).toBe(true);
  });

  it('finds a store on either side of a comparison', () => {
    const result = validateSemantic(
      { type: 'we-button', props: { disabled: { $: 'sessionStore.loading == fakeStore.val' } } },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('fakeStore'))).toBe(true);
  });

  it('finds a store inside a handler conditional', () => {
    const result = validateSemantic(
      {
        type: 'we-button',
        props: {
          onClick: { $if: { condition: { $: 'unknownStore.value' }, then: { $invoke: 'navigation.navigate' } } },
        },
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('unknownStore'))).toBe(true);
  });
});

describe('deep tree', () => {
  it('validates children recursively', () => {
    const result = validateSemantic(
      {
        type: 'Column',
        children: [
          {
            type: 'Row',
            children: [{ type: 'we-buttn' }],
          },
        ],
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('Unknown component "we-buttn"'))).toBe(true);
  });

  it('validates slots', () => {
    const result = validateSemantic(
      {
        type: 'we-button',
        slots: {
          icon: { type: 'we-icn', props: { name: 'check' } },
        },
      },
      ctx(),
    );
    expect(result.errors.some((e) => e.message.includes('Unknown component "we-icn"'))).toBe(true);
  });
});

describe('$each validation', () => {
  it('$each without as prop is valid (defaults to "item")', () => {
    const result = validateSemantic({ type: '$each', props: { source: [] } }, ctx());
    const eachErrors = result.errors.filter((e) => e.message.includes('$each'));
    expect(eachErrors).toHaveLength(0);
  });

  it('$each with explicit as prop is valid', () => {
    const result = validateSemantic({ type: '$each', props: { source: [], as: 'item' } }, ctx());
    const eachErrors = result.errors.filter((e) => e.message.includes('$each'));
    expect(eachErrors).toHaveLength(0);
  });

  it('warns when the item is named for what a handler is given', () => {
    // A row named `event` reads as the click inside the row's onClick, so `event.id` is undefined.
    for (const as of ['event', 'result', 'arg']) {
      const row = { type: 'we-button', props: { onClick: { $setLocal: 'picked', value: { $: `${as}.id` } } } };
      const result = validateSemantic({ type: '$each', props: { source: [], as }, children: [row] }, ctx());
      const hidden = result.errors.filter((e) => e.path.endsWith('props.as'));
      expect(hidden).toHaveLength(1);
      expect(hidden[0]!.severity).toBe('warning');
    }
  });

  it('leaves an item named event alone when no handler reads it', () => {
    const row = { type: 'we-text', props: { text: { $: 'event.title' } } };
    const result = validateSemantic({ type: '$each', props: { source: [], as: 'event' }, children: [row] }, ctx());
    expect(result.errors.filter((e) => e.path.endsWith('props.as'))).toHaveLength(0);
  });
});

describe('composed validation', () => {
  it('validateSchema skips semantic on structural failure', () => {
    // Invalid meta type — structural failure for template schema
    const result = validateSchema({ type: 'root', meta: { name: 123 } }, ctx());
    expect(result.valid).toBe(false);
    // Should have structural errors only
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('judges the format version before expanding shared shapes', () => {
    // Each shape uses the next twice: expanded, this is 2^40 nodes. A template in a format this
    // build does not read must be refused on its version without the expansion ever running.
    const depth = 40;
    const $defs: Record<string, unknown> = { [`d${depth}`]: { type: 'Text' } };
    for (let i = depth - 1; i >= 1; i--) {
      const use = { type: '$ref', props: { def: `d${i + 1}` } };
      $defs[`d${i}`] = { type: 'Column', children: [use, use] };
    }
    const template = {
      schemaVersion: TEMPLATE_SCHEMA_VERSION + 1,
      meta: { name: 'Test', description: 'test', icon: 'test' },
      type: 'Column',
      $defs,
      children: [{ type: '$ref', props: { def: 'd1' } }],
    };
    const result = validateSchema(template, ctx());
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([
      {
        path: 'schemaVersion',
        message: expect.stringContaining(`template format ${TEMPLATE_SCHEMA_VERSION + 1}`),
        severity: 'error',
      },
    ]);
  });

  it('returns combined errors when structural passes', () => {
    const result = validateSchema(
      {
        type: 'we-buttn',
        meta: { name: 'Test', description: 'test', icon: 'test' },
      },
      ctx(),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.message.includes('Unknown component'))).toBe(true);
  });
});

describe('$resetLocal', () => {
  it('takes "$scope" or a field in scope, and refuses a field nothing declares', () => {
    const node = (value: string) => ({
      type: 'Column',
      $localState: { email: { type: 'string', initial: '' } },
      children: [{ type: 'we-button', props: { onClick: { $resetLocal: value } } }],
    });
    const resetErrors = (value: string) =>
      validateSemantic(node(value), ctx()).errors.filter((e) => e.path.endsWith('.$resetLocal'));
    expect(resetErrors('$scope')).toEqual([]);
    expect(resetErrors('email')).toEqual([]);
    expect(resetErrors('missing')).toEqual([
      { path: expect.stringContaining('onClick'), message: expect.stringContaining('"missing"'), severity: 'error' },
    ]);
  });
});

describe('severity', () => {
  it('errors make result invalid', () => {
    const result = validateSemantic({ type: 'we-buttn' }, ctx());
    expect(result.valid).toBe(false);
  });

  it('warnings keep result valid', () => {
    const result = validateSemantic({ type: 'we-button', props: { unknownProp: 'value' } }, ctx());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].severity).toBe('warning');
  });
});

describe('$if branch slots', () => {
  // The renderer hands `then`/`else` straight to renderNode, so only a node renders. Both
  // spellings of a conditional look interchangeable — `{ $if: … }` is the prop-level operator,
  // `{ type: '$if', props: … }` is the node — and the wrong one in a branch slot renders nothing
  // at all, silently and only at runtime. It shipped in WE's boot screen and blanked the sign-in
  // form with every check passing.

  it('rejects an operator token where a node belongs', () => {
    const schema = {
      type: '$if',
      props: {
        condition: true,
        then: { type: 'we-text', children: ['yes'] },
        else: { $if: { condition: true, then: { type: 'we-text', children: ['no'] } } },
      },
    };
    const result = validateSemantic(schema, ctx());
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Operator token "$if" used where a schema node is required');
    expect(result.errors[0].path).toBe('.props.else');
  });

  it('accepts a properly nested $if node', () => {
    const schema = {
      type: '$if',
      props: {
        condition: true,
        then: { type: 'we-text', children: ['yes'] },
        else: {
          type: '$if',
          props: { condition: false, then: { type: 'we-text', children: ['no'] } },
        },
      },
    };
    expect(validateSemantic(schema, ctx()).valid).toBe(true);
  });

  it('accepts a node that merely carries $localState alongside its type', () => {
    // "Has a $-prefixed key" does not make something a token: $localState and $queries are
    // siblings of `type`. Treating them as tokens skipped the whole subtree beneath them.
    const schema = {
      type: '$if',
      props: {
        condition: true,
        then: {
          type: 'Column',
          $localState: { open: { type: 'boolean', initial: false } },
          children: [{ type: 'we-text', children: ['hi'] }],
        },
      },
    };
    expect(validateSemantic(schema, ctx()).valid).toBe(true);
  });

  it('still reports errors inside a branch subtree', () => {
    // The point of walking it: a typo under a $localState-carrying branch used to be invisible.
    const schema = {
      type: '$if',
      props: {
        condition: true,
        then: {
          type: 'Column',
          $localState: { open: { type: 'boolean', initial: false } },
          children: [{ type: 'we-nonexistent' }],
        },
      },
    };
    const result = validateSemantic(schema, ctx());
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.message.includes('Unknown component "we-nonexistent"'))).toBe(true);
  });
});

describe('local dot paths', () => {
  it('accepts a read into an object-typed field', () => {
    // Documented: `local.name.nested.path` reads into an object-typed local. Only the root segment
    // is a declaration.
    const schema = {
      type: 'Column',
      $localState: { location: { type: 'object', initial: null } },
      children: [{ type: 'we-text', props: { text: { $: 'local.location.city' } } }],
    };
    expect(validateSemantic(schema, ctx()).valid).toBe(true);
  });

  it('still rejects an undeclared root', () => {
    const schema = {
      type: 'Column',
      $localState: { location: { type: 'object', initial: null } },
      children: [{ type: 'we-text', props: { text: { $: 'local.somewhereElse.city' } } }],
    };
    expect(validateSemantic(schema, ctx()).valid).toBe(false);
  });
});

describe('a role named in its TypeScript spelling', () => {
  /*
    This failure is silent, which is why it is worth an error rather than a warning. `tokenVar`
    recognises roles kebab-cased, so `surfaceSunken` emits `var(--we-color-surfaceSunken)` — a
    variable that does not exist — and the browser drops the declaration: nothing painted, nothing
    logged, and a symptom that reads as a layout bug somewhere else. Migrating this repo's templates
    to roles hit it on hundreds of call sites at once, and typecheck and validation both passed.
  */
  const errorsFor = (props: Record<string, unknown>) => validateSemantic({ type: 'Column', props }, ctx()).errors;

  it('is an error, naming the spelling a schema actually wants', () => {
    expect(errorsFor({ bg: 'surfaceSunken' }).some((e) => e.message.includes('"surface-sunken"'))).toBe(true);
  });

  it('is caught on a foreground and inside a border shorthand', () => {
    expect(errorsFor({ color: 'textMuted' }).some((e) => e.message.includes('"text-muted"'))).toBe(true);
    expect(errorsFor({ border: '1px solid borderStrong' }).some((e) => e.message.includes('"border-strong"'))).toBe(
      true,
    );
  });

  it('is caught inside an expression, where a colour just as often lives', () => {
    const errors = errorsFor({ bg: { $: "local.open ? 'accentSoft' : 'surface'" } });
    expect(errors.some((e) => e.message.includes('"accent-soft"'))).toBe(true);
  });

  it('leaves the right spelling alone — including roles that read the same either way', () => {
    for (const bg of ['surface-sunken', 'text-muted', 'page', 'surface', 'accent', 'neutral-100', '#ff0000']) {
      expect(errorsFor({ bg })).toEqual([]);
    }
  });
});

describe('a colour a theme names for itself', () => {
  // Only what is said about colours: the test catalog's Column lacks some layers a colour prop needs.
  const issuesFor = (props: Record<string, unknown>, theme?: Record<string, unknown>, context = ctx()) =>
    validateSemantic({ type: 'Column', ...(theme ? { theme } : {}), props }, context).errors.filter((e) =>
      e.message.includes('role'),
    );

  it('is a warning with no theme in reach, since it draws only under a theme that names it', () => {
    const issues = issuesFor({ bg: 'wash' });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning', path: '.props.bg' });
    expect(issues[0].message).toContain('"wash" is no built-in role');
  });

  it('is caught on a foreground, a border and inside an expression, and says the role it is near', () => {
    expect(issuesFor({ color: 'text-mutd' })[0].message).toContain('Did you mean the role "text-muted"?');
    expect(issuesFor({ border: '1px solid gutter' })).toHaveLength(1);
    expect(issuesFor({ bg: { $: "local.open ? 'wash' : 'surface'" } })).toHaveLength(1);
  });

  it('is known where a theme on the node or around it names it', () => {
    expect(
      issuesFor({ bg: 'wash', color: 'text-strong' }, { roles: { wash: 'accent-50', textStrong: '#222' } }),
    ).toEqual([]);
    const nested = {
      type: 'Column',
      theme: { roles: { wash: 'accent-50' } },
      children: [{ type: 'Column', props: { bg: 'wash' } }],
    };
    expect(validateSemantic(nested, ctx()).errors.filter((e) => e.message.includes('role'))).toEqual([]);
  });

  it('is an error against a known theme that does not name it, and fine where it does', () => {
    const judged = {
      ...ctx(),
      themeNames: { colors: new Set(['wash']), typeRoles: new Set<string>(), variants: new Map() },
    };
    expect(issuesFor({ bg: 'wash' }, undefined, judged)).toEqual([]);
    const issues = issuesFor({ bg: 'gutter' }, undefined, judged);
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('error');
  });

  it('leaves built-in roles, ramp steps, CSS colours and gradients alone', () => {
    for (const bg of ['surface', 'accent-soft', 'teal-400', 'white', 'transparent', 'gradient-accent', '#123']) {
      expect(issuesFor({ bg })).toEqual([]);
    }
  });
});

describe('a variant or type role a theme names for itself', () => {
  const variantCtx = (themeNames?: ValidationContext['themeNames']) => ({
    ...ctx({
      primitives: [
        {
          tagName: 'we-text',
          className: 'Text',
          superclass: 'DesignSystemElement',
          ownProps: [{ name: 'variant', type: "'' | 'caption' | 'body'", optional: true }],
        },
        {
          tagName: 'we-button',
          className: 'Button',
          superclass: 'DesignSystemElement',
          ownProps: [{ name: 'variant', type: "'solid' | 'ghost'", optional: true }],
        },
      ],
    }),
    ...(themeNames ? { themeNames } : {}),
  });
  const variantIssues = (node: Record<string, unknown>, context = variantCtx()) =>
    validateSemantic(node, context).errors.filter((e) => e.message.includes('Invalid value'));

  it('is a warning with no theme in reach, saying how a theme would name it', () => {
    const issues = variantIssues({ type: 'we-button', props: { variant: 'pill' } });
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('warning');
    expect(issues[0].message).toContain('components.button.variants.pill');
    const text = variantIssues({ type: 'we-text', props: { variant: 'kicker' } });
    expect(text[0].message).toContain('typeStyles.kicker');
  });

  it('is known where a theme on the node or around it names it', () => {
    expect(
      variantIssues({
        type: 'we-button',
        theme: { components: { button: { variants: { pill: { radius: 'pill' } } } } },
        props: { variant: 'pill' },
      }),
    ).toEqual([]);
    const nested = {
      type: 'Column',
      theme: { typeStyles: { pullQuote: { fontStyle: 'italic' } } },
      children: [
        { type: 'we-text', props: { variant: 'pull-quote' } },
        { type: 'we-text', props: { variant: 'pullQuote' } },
      ],
    };
    expect(variantIssues(nested)).toEqual([]);
    // A button's variant is not a we-text one.
    expect(
      variantIssues({
        type: 'Column',
        theme: { components: { button: { variants: { pill: {} } } } },
        children: [{ type: 'we-text', props: { variant: 'pill' } }],
      }),
    ).toHaveLength(1);
  });

  it('is known against a theme the template is judged against, and told apart where it is not', () => {
    const judged = variantCtx({
      colors: new Set(),
      typeRoles: new Set(['kicker']),
      variants: new Map([['button', new Set(['pill'])]]),
    });
    expect(variantIssues({ type: 'we-button', props: { variant: 'pill' } }, judged)).toEqual([]);
    expect(variantIssues({ type: 'we-text', props: { variant: 'kicker' } }, judged)).toEqual([]);
    const issues = variantIssues({ type: 'we-button', props: { variant: 'chunky' } }, judged);
    expect(issues[0].message).toContain('does not name it either');
  });

  it("takes a link's variant only where a theme names it, a link having none of its own", () => {
    const linkCtx = ctx({
      primitives: [
        {
          tagName: 'we-link',
          className: 'Link',
          superclass: 'DesignSystemElement',
          ownProps: [{ name: 'variant', type: 'string', optional: true }],
        },
      ],
    });
    const linkIssues = (node: Record<string, unknown>) =>
      validateSemantic(node, linkCtx).errors.filter((e) => e.message.includes('no variants of its own'));
    const issues = linkIssues({ type: 'we-link', props: { variant: 'quiet' } });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning' });
    expect(issues[0].message).toContain('components.link.variants.quiet');
    expect(
      linkIssues({
        type: 'we-link',
        theme: { components: { link: { variants: { quiet: { text: 'text-muted' } } } } },
        props: { variant: 'quiet' },
      }),
    ).toEqual([]);
  });

  it('leaves the built-in variants alone', () => {
    expect(variantIssues({ type: 'we-button', props: { variant: 'ghost' } })).toEqual([]);
    expect(variantIssues({ type: 'we-text', props: { variant: 'caption' } })).toEqual([]);
  });
});

/**
 * `$if` in a value position is refused; `$if` in a handler position is the statement layer's one
 * conditional and must be let through.
 *
 * Which of the two a prop is, is a question with two spellings. `onClick` is the delegated DOM
 * event and was always exempt. `on:submit` is Solid's direct-listener syntax — how a schema reaches
 * a custom event a Lit primitive declares, and what the design system's guidance tells authors to
 * prefer there, since delegation is unreliable across a shadow boundary. That one was not exempt,
 * so guarding a custom-event handler was refused with advice to use a ternary, which cannot hold a
 * handler. `$invoke` in the same position was always accepted, so the rule contradicted itself.
 */
describe('$if in a handler position', () => {
  const errorsFor = (props: Record<string, unknown>) => validateSemantic({ type: 'we-button', props }, ctx()).errors;
  const guard = { $if: { condition: { $: 'local.ready' }, then: { $invoke: 'navigation.navigate', args: ['/'] } } };

  it('is allowed on a delegated DOM event', () => {
    expect(errorsFor({ onClick: guard })).toEqual([]);
  });

  it('is allowed on a custom event reached with the on: spelling', () => {
    expect(errorsFor({ 'on:submit': guard })).toEqual([]);
  });

  it('is still refused in a value position, which is what the rule is for', () => {
    const errors = errorsFor({ loading: guard });
    expect(errors.some((e) => e.message.includes('Use a ternary instead'))).toBe(true);
  });
});

describe("WE's own app contracts", () => {
  const template = (children: unknown[], meta: Record<string, unknown> = {}) => ({
    type: 'Column',
    schemaVersion: 1,
    meta: { name: 'T', description: '', icon: 'x', ...meta },
    children,
  });
  const errors = (schema: unknown, context: ValidationContext = ctx()) =>
    validateSemantic(schema, context).errors.filter((e) => e.severity === 'error');

  it('refuses a contract member named under the store that holds it, naming the namespace', () => {
    const schema = template([
      { type: 'we-text', children: [{ $: 'routeStore.currentPath' }] },
      { type: 'we-button', props: { onClick: { $invoke: 'routeStore.navigate', args: ['~/'] } } },
    ]);
    expect(errors(schema).map((e) => e.message)).toEqual([
      expect.stringContaining(
        'routeStore.currentPath is not reachable under its store: it is a contract member, written navigation.currentPath',
      ),
      expect.stringContaining(
        'routeStore.navigate is not reachable under its store: it is a contract member, written navigation.navigate',
      ),
    ]);
  });

  it("refuses a member of WE's own named under its store, naming its app contract's name", () => {
    const schema = template([{ type: 'we-text', children: [{ $: 'sessionStore.bootState' }] }]);
    expect(errors(schema).map((e) => e.message)).toEqual([
      expect.stringContaining(
        'sessionStore.bootState is not reachable under its store: it is a contract member, written weApp.session.bootState',
      ),
    ]);
  });

  it('reads and calls a member under weApp.<area>, in a template written for WE', () => {
    const schema = template([
      { type: 'we-text', children: [{ $: "weApp.session.bootState == 'ready'" }] },
      { type: 'we-button', props: { onClick: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [true] } } },
    ]);
    expect(errors(schema)).toEqual([]);
  });

  it('refuses an area WE does not have, and a member its area does not hold', () => {
    const schema = template([
      { type: 'we-text', children: [{ $: 'weApp.nowhere.thing' }] },
      { type: 'we-text', children: [{ $: 'weApp.session.notAMember' }] },
      { type: 'we-button', props: { onClick: { $invoke: 'weApp.session.notAnAction' } } },
    ]);
    expect(errors(schema)).toHaveLength(3);
  });

  it('leaves a store a schema declares for itself alone, whatever the host keeps under the name', () => {
    const schema = template([{ type: 'we-text', children: [{ $: 'routeStore.currentPath' }] }], {
      stores: { routeStore: { state: ['currentPath'] } },
    });
    expect(errors(schema)).toEqual([]);
  });

  describe('in a template that says what it requires', () => {
    const uses = [
      { type: 'we-text', children: [{ $: 'weApp.session.bootState' }] },
      { type: 'we-text', children: [{ $: "currentDataset ? 'in a space' : ''" }] },
    ];

    it('must list each app contract it names, as it lists any contract', () => {
      const found = errors(template(uses, { requires: { catalogs: { core: '^1' }, contracts: [] } }));
      expect(found.map((e) => e.path)).toEqual(['meta.requires.contracts']);
      expect(found[0].message).toContain('a member of the "we://app/session" contract');
    });

    it('is valid listing it, which says the template needs WE', () => {
      expect(
        errors(template(uses, { requires: { catalogs: { core: '^1' }, contracts: ['we://app/session'] } })),
      ).toEqual([]);
    });
  });

  describe('a built-in template', () => {
    it('must declare what it requires', () => {
      const found = requiresIssues(template([]), asBuiltIn(ctx()));
      expect(found).toHaveLength(1);
      expect(found[0].message).toContain('write meta.requires.contracts');
      expect(
        requiresIssues(template([], { requires: { catalogs: { core: '^1' }, contracts: [] } }), asBuiltIn(ctx())),
      ).toEqual([]);
    });

    it('is exempt when it is an app, or a fragment', () => {
      expect(requiresIssues(template([], { role: 'app' }), asBuiltIn(ctx()))).toEqual([]);
      expect(requiresIssues({ type: 'Column' }, asBuiltIn(ctx()))).toEqual([]);
    });
  });
});

describe('a view slot', () => {
  const ctx = () => buildValidationContext(makeContext());
  const meta = { name: 't', description: '', icon: 'x' };
  const slot = (props: Record<string, unknown>) => ({
    schemaVersion: 1,
    meta,
    type: 'Column',
    children: [{ type: '$viewSlot', props }],
  });
  const errorsAt = (schema: unknown, at: string) =>
    validateSemantic(schema, ctx()).errors.filter((e) => e.severity === 'error' && e.path.includes(at));

  it('accepts a slot with an id, a type, a subject and a default that reads the subject', () => {
    const schema = slot({
      id: 'flow',
      accepts: { subject: 'record', entity: 'Workflow' },
      subject: { $: "{ type: 'record', entity: 'Workflow', id: 'x' }" },
      default: { type: 'we-text', children: [{ $: 'subject.id' }] },
    });
    expect(validateSemantic(schema, ctx()).errors.filter((e) => e.severity === 'error')).toEqual([]);
  });

  it('says what a slot is missing, since a malformed one expands to nothing', () => {
    const schema = slot({ id: 'Flow!', accepts: { subject: 'page' } });
    expect(errorsAt(schema, 'props.id')).toHaveLength(1);
    expect(errorsAt(schema, 'props.accepts')).toHaveLength(1);
    expect(errorsAt(schema, 'props.subject')).toHaveLength(1);
  });

  it('lets a view read `subject`, which its slot binds, and nothing else does', () => {
    const read = { type: 'we-text', children: [{ $: 'subject.id' }] };
    const view = { schemaVersion: 1, meta: { ...meta, role: 'view' }, type: 'Column', children: [read] };
    const space = { schemaVersion: 1, meta, type: 'Column', children: [read] };
    expect(validateSemantic(view, ctx()).errors.filter((e) => e.severity === 'error')).toEqual([]);
    expect(validateSemantic(space, ctx()).errors.some((e) => e.message.includes('subject'))).toBe(true);
  });
});
