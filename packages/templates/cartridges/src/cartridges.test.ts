/**
 * The cartridges, judged as the validator would judge any template — and with what it cannot know.
 *
 * A cartridge's sections query kinds of record the cartridge defines itself. The validator learns
 * entity names from the generated context, which knows WE's own models and nothing a space defines,
 * so it reports every one of those queries as an unknown entity. This test says what is left once
 * the cartridge's own shapes are counted as known: the errors that are really the template's.
 */
import { createHash } from 'node:crypto';

import { resolveStyle } from '@we/graph-core';
import {
  assetProblems,
  assetRefsIn,
  buildValidationContext,
  bundleNameSources,
  bundleThemes,
  contextData,
  evaluateExpression,
  expandViewSlots,
  listFunctions,
  normalizeRequires,
  parseExpression,
  readBundle,
  type SchemaNode,
  type ThemeOverrides,
  themeProblems,
  validateSemantic,
  withBundle,
  withEntities,
} from '@we/schema-shared';
import {
  FOCUS_DIM,
  NEW_FLOW_TITLE,
  openRecord,
  OTHER_APP_CLASS_NAMES,
  SPACE_TEMPLATE_CHOICES,
  templateChoice,
  themeChoice,
  VOCABULARY_OPENS,
} from '@we/template-kit';
import { appSettingsPanel, settingsTemplate } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

import { type AssetFile, INLINE_BELOW, takeOutAssets } from './assetFiles.ts';
import { coasysApp } from './coasys/app.ts';
import { coasysBase } from './coasys/base.ts';
import { coasysBrand } from './coasys/brand.ts';
import { coasysFirstRun } from './coasys/firstRun.ts';
import { callCanvasPane, canvasPane } from './coasys/space/canvas.ts';
import {
  CLASS_GROUPS,
  CLASS_ICON,
  CLASS_ROWS,
  CLASS_ROWS_COUNT,
  DNA_AT,
  dnaCrumbs,
  editDna,
  OTHER_CLASSES,
} from './coasys/space/dna.ts';
import {
  callPath,
  CLOSE_INSPECTOR,
  DNA_FOCUS,
  IN_CANVAS,
  INSPECTOR_PANEL,
  panesOn,
  panesToggled,
  SELECTED_EXPR,
  slotIcon,
  slotTitle,
} from './coasys/space/paths.ts';
import { coasysSpace } from './coasys/space/template.ts';
import { KNOWLEDGE_ROOT, ROW_PAGE, treeSection } from './coasys/space/tree.ts';
import {
  callBarAside,
  callPage,
  CANVAS_SHOWN,
  COLUMN_MIN,
  PANE,
  PANES_STATE,
  spaceRoutes,
} from './coasys/space/views.ts';
import { WE_VOCABULARY } from './coasys/space/vocabulary.ts';
import { examples, toExampleFile } from './examples/index.ts';
import { type Cartridge, cartridgeBundles, coasys, fieldGuide, toBundle, toolLibrary } from './index.ts';
import { ADD_LOCALS } from './parts.ts';

/*
  The canvas page draws one of two graphs, whichever the address asks for: a canvas somebody made, and the
  space's own. Each is its own GraphView, because what they read and where they write differ; one is
  mounted at a time. A call's canvas is a third, on the call's page (`callCanvasPane`), beside its transcript.
*/
/** What a label says in the Coasys app: text as it is, an expression read with Coasys's own words. */
const saidInCoasys = (label: unknown): string =>
  label && typeof label === 'object' && '$' in label
    ? String(
        evaluateExpression(parseExpression((label as { $: string }).$), {
          root: (name) => ({ bound: name === 'appearance', value: { brand: coasysBrand } }),
          call: (name, args) =>
            listFunctions()
              .find((f) => f.name === name)
              ?.impl(args, { context: {}, stores: {} }),
        }),
      )
    : String(label);

const canvasGraphs = findAll(canvasPane, (n) => n.type === 'GraphView');
const callCanvasGraph = findAll(callCanvasPane, (n) => n.type === 'GraphView')[0]!;
const madeCanvasGraph = canvasGraphs.find((g) => JSON.stringify(g).includes('"neighbours":true'))!;
const spaceCanvasGraph = canvasGraphs.find((g) => g !== madeCanvasGraph)!;

/**
 * A cartridge's space template and sections, judged as the bundle carries them — with every name they
 * use listed in `meta.requires`, filled from the body as the bundle is built — and with the bundle's
 * own names known. Without them, its sources as written, judged by a validator that knows none of its
 * shapes.
 */
function errorsFor(cartridge: Cartridge, withShapes: boolean): string[] {
  const base = buildValidationContext(contextData);
  const bundle = toBundle(cartridge);
  const [context, templates] = withShapes
    ? [withBundle(base, bundleNameSources(bundle)), bundle.templates ?? []]
    : [base, [cartridge.spaceTemplate, ...cartridge.views]];
  return templates.flatMap((template) =>
    validateSemantic(template, context)
      .errors.filter((e) => e.severity === 'error')
      .map((e) => `${template.id}: ${e.path}: ${e.message}`),
  );
}

describe.each([fieldGuide, toolLibrary])('the $name cartridge', (cartridge) => {
  it('is valid once its own shapes are known', () => {
    expect(errorsFor(cartridge, true)).toEqual([]);
  });

  it('is reported as broken by a validator that does not know them — the gap this records', () => {
    const errors = errorsFor(cartridge, false);
    expect(errors.length).toBeGreaterThan(0);
    for (const shape of cartridge.shapes) expect(errors.join('\n')).toContain(shape.name);
  });
});

describe('the Coasys cartridge', () => {
  /*
    The landing page is an overlay over whatever template is behind it, at the root address — for a
    space, the spaces as cards. A rail button that closed the overlay and then navigated exposed that
    page for as long as the switch took, which on the first space after a boot was long enough to see.
    `navigateToSpace` closes the overlay itself, once the space has switched.
  */
  it('never closes an overlay ahead of going to a space, which shows what is behind it', () => {
    const offenders: string[] = [];
    (function walk(node: unknown, path: string) {
      if (Array.isArray(node)) {
        const invoked = node.map((step) => (step as { $invoke?: string } | null)?.$invoke);
        const close = invoked.indexOf('shell.closeView');
        if (close >= 0 && invoked.indexOf('navigation.navigateToSpace') > close) offenders.push(path);
        node.forEach((item, i) => walk(item, `${path}[${i}]`));
      } else if (node && typeof node === 'object')
        for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
    })(coasys.app, 'app');
    expect(offenders).toEqual([]);
  });

  // Each a row of its own, opened in one press: a menu choosing between the two cost every new space
  // a second click, and kept joining — which a desktop build has nowhere else to start — out of sight.
  it('offers creating and joining a space as rows of the rail, each opening its dialog', () => {
    const rail = JSON.stringify(coasys.app);
    for (const [label, opens] of [
      ['Create a space', 'shell.openCreateSpace'],
      ['Join a space', 'shell.openJoinSpace'],
    ]) {
      const row = findNode(coasys.app!, (n) => (n.props as { label?: unknown } | undefined)?.label === label);
      expect(row, label).toBeDefined();
      expect(JSON.stringify(row)).toContain(opens);
    }
    expect(rail).not.toContain('Add a space');
  });

  /*
    The AI chat sparkle sat in the rail's `header`, which `railShell` places without the `px` the
    items and footer columns get — a railItem's own `railInset` is measured *against* that edge
    padding, so without it the glyph sat one inset left of every row below. The header keeps its
    place; the row inside it regains the edge it was counted against.
  */
  it('aligns the AI chat row with the rail rows below it', () => {
    const path = pathTo(coasys.app!, (n) => (n.props as { label?: unknown } | undefined)?.label === 'AI chat')!;
    expect(path.at(-1), 'no AI chat row in the rail').toBeDefined();
    const edge = path
      .slice(0, -1)
      .reverse()
      .find((n) => (n.props as { px?: unknown } | undefined)?.px !== undefined);
    expect((edge?.props as { px?: unknown } | undefined)?.px, 'no ancestor restores the rail edge').toBe('200');
  });

  /*
    It defines no kinds of record of its own, so there is no gap to record: every template it brings
    must validate as it stands — the app around every space, the space template with its pages, and
    the pages of the app's own.
  */
  it('is valid as it stands, with every name its templates use listed as the bundle carries them', () => {
    const bundle = toBundle(coasys);
    const context = withBundle(buildValidationContext(contextData), bundleNameSources(bundle));
    const errors = [bundle.app!, ...(bundle.templates ?? []), ...(bundle.pages ?? [])].flatMap((template) =>
      validateSemantic(template, context)
        .errors.filter((e) => e.severity === 'error')
        .map((e) => `${template.id}: ${e.path}: ${e.message}`),
    );
    expect(errors).toEqual([]);
  });

  const run = (source: string, roots: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in roots, value: roots[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });

  /*
    The call page's main view is the call's media or its canvas, one at a time, with the Transcript and the
    Interpretation beside it as side panes. Each is a switch in the bar: pressed while on, and pressing one
    flips it in the page's `panes` or `view` local — it goes nowhere.
  */
  it('has a switch in a call’s bar for each side pane and for the main view, in the order the page draws them', () => {
    const aside = { children: callBarAside("'call-1'") };
    const switches = findAll(
      aside,
      (n) => n.type === 'we-button' && '$setLocal' in (((n.props ?? {}) as { onClick?: object }).onClick ?? {}),
    );
    type Switch = { label: unknown; pressed: { $: string }; onClick: { $setLocal: string; value: { $: string } } };
    const props = switches.map((n) => n.props as Switch);
    expect(props).toHaveLength(3);
    expect(props[0].label).toBe('Transcript');
    expect((props[1].label as { $: string }).$).toContain('Show canvas');
    expect((props[2].label as { $: string }).$).toContain('Interpretation');
    for (const [i, pane] of ['transcript', undefined, 'interpretation'].entries()) {
      if (!pane) continue;
      expect(props[i].pressed.$).toContain(`'${pane}' in (`);
      expect(props[i].onClick.$setLocal).toBe('panes');
      expect(props[i].onClick.value.$).toContain(`p == ('${pane}')`);
    }
    // The main view's switch is lit while the canvas shows and writes the view, not a pane.
    expect(props[1].onClick.$setLocal).toBe('view');
    expect(props[1].pressed.$).toContain("local.view) == 'canvas'");
    // "Interpretation" is the word the team agreed on, on the tooltip too; no button navigates.
    expect(JSON.stringify(aside)).not.toContain('Extraction');
    expect(JSON.stringify(aside)).not.toContain('navigation.navigate');
    expect(JSON.stringify(aside)).not.toContain('shell.launchModule');
    const tips = findAll(aside, (n) => n.type === 'we-tooltip').map((n) => (n.props as { content: unknown }).content);
    // Only the three switches' own: mute and leave are the floating stage's, not the bar's.
    expect(tips.map((tip) => (typeof tip === 'string' ? tip : (tip as { $: string }).$))).toEqual([
      'Transcript',
      expect.stringContaining('Show call'),
      'Interpretation',
    ]);
  });

  /*
    "This call's canvas does nothing": the old Canvas switch was one of three panes with a rule that the
    last one on stays on, so with the canvas the only pane on, pressing it did nothing. Now the main view is
    one of two, and pressing the switch always swaps them.
  */
  it('swaps the main view with the bar’s switch, for somebody in the call and nobody else', () => {
    const aside = { children: callBarAside("'call-1'") };
    const gate = findNode(aside, (n) => n.type === '$if' && JSON.stringify(n.props).includes('Show canvas')) as {
      props: { condition: { $: string } };
    };
    const button = findNode(
      aside,
      (n) => n.type === 'we-button' && JSON.stringify(n.props).includes('Show canvas'),
    ) as {
      props: { label: { $: string }; pressed: { $: string }; onClick: { value: { $: string } } };
    };
    const roots = (inCall: boolean, view: string) => ({
      modules: { call: { callRecordId: inCall ? 'call-1' : 'other' } },
      local: { view },
    });
    // Not in the call: it has no media, so no switch.
    expect(run(gate.props.condition.$, roots(false, ''))).toBe(false);
    expect(run(gate.props.condition.$, roots(true, ''))).toBe(true);
    // In it, the media first: the switch offers the canvas and is not lit; pressed, it writes `canvas`.
    expect(run(button.props.label.$, roots(true, ''))).toBe('Show canvas');
    expect(run(button.props.pressed.$, roots(true, ''))).toBe(false);
    expect(run(button.props.onClick.value.$, roots(true, ''))).toBe('canvas');
    // With the canvas up it is lit, offers the call, and writes `media`.
    expect(run(button.props.label.$, roots(true, 'canvas'))).toBe('Show call');
    expect(run(button.props.pressed.$, roots(true, 'canvas'))).toBe(true);
    expect(run(button.props.onClick.value.$, roots(true, 'canvas'))).toBe('media');
  });

  /*
    With the canvas up the page places no stage, so the call's floating stage (the call module's panel, which
    steps aside only while a page draws the `call.stage` part) is up in its corner with its own mute and
    leave. The bar carries none of its own: two sets of the same controls would be two places to mean one thing.
  */
  it('leaves mute and leave to the floating stage: the bar has none in either view', () => {
    const json = JSON.stringify({ children: callBarAside("'call-1'") });
    expect(json).not.toContain('modules.call.toggleAudio');
    expect(json).not.toContain('modules.call.leave');
    expect(json).not.toContain('Leave the call');
  });

  it('places the stage part only in the media view, so the floating stage is the one copy in the canvas view', () => {
    const stages = findAll(callPage, (n) => n.type === '$part' && (n.props as { id?: string }).id === 'call.stage');
    expect(stages).toHaveLength(2);
    // Each sits in the `else` of the canvas gate: the part is not drawn where `CANVAS_SHOWN` holds.
    const gates = findAll(
      callPage,
      (n) => n.type === '$if' && (n.props as { condition?: { $?: string } } | undefined)?.condition?.$ === CANVAS_SHOWN,
    );
    expect(gates).toHaveLength(2);
    for (const gate of gates) {
      const props = gate.props as { then: unknown; else: unknown };
      expect(JSON.stringify(props.then)).not.toContain('call.stage');
      expect(JSON.stringify(props.else)).toContain('call.stage');
    }
  });

  it('keeps the panes and the view in the address, the panes on the device, and draws transcript, main view, interpretation', () => {
    expect(PANES_STATE.panes).toMatchObject({
      type: 'string',
      initial: '',
      syncParam: 'panes',
      persist: 'coasys.call.panes',
    });
    // Which main view a call opens on follows whether you are in it, so the choice is the address's alone.
    expect(PANES_STATE.view).toEqual({ type: 'string', initial: '', syncParam: 'view' });
    const parts = findAll(
      callPage,
      (n) => n.type === '$part' || (n.type === 'we-graph-view' && JSON.stringify(n).includes('callGraph')),
    );
    const json = JSON.stringify(callPage);
    // The row layout is the second of the two (the stacked one is first, with the main view on top).
    const at = (needle: string) => json.lastIndexOf(needle);
    expect(parts.length).toBeGreaterThan(0);
    expect(at('feed.callFeed')).toBeGreaterThan(0);
    expect(at('feed.callFeed')).toBeLessThan(at('"via":"extracted"'));
    expect(at('"via":"extracted"')).toBeLessThan(at('transcribe.interpretation'));
  });

  it('draws the main view as the stage or the canvas, never both', () => {
    const gate = findNode(
      callPage,
      (n) =>
        n.type === '$if' &&
        (n.props as { condition?: { $?: string } } | undefined)?.condition?.$ === CANVAS_SHOWN &&
        JSON.stringify((n.props as { else?: unknown } | undefined)?.else ?? '').includes('call.stage'),
    ) as { props: { condition: { $: string } } };
    const canvas = (callRecordId: string, view: string) =>
      run(gate.props.condition.$, {
        modules: { call: { callRecordId } },
        local: { view },
        navigation: { params: { id: 'c1' } },
      });
    // In the call, the media until the canvas is asked for; anywhere else the canvas, whatever the address says.
    expect(canvas('c1', '')).toBe(false);
    expect(canvas('c1', 'media')).toBe(false);
    expect(canvas('c1', 'canvas')).toBe(true);
    expect(canvas('', '')).toBe(true);
    expect(canvas('c2', 'media')).toBe(true);
    // One copy of each in the wide layout and in the stacked one.
    expect(JSON.stringify(callPage).match(/"call\.stage"/g)).toHaveLength(2);
  });

  it('says which side panes are on: the address, else the interpretation, with the transcript while live', () => {
    const roots = (live: boolean) => ({ modules: { call: { liveCalls: live ? [{ recordId: 'c1' }] : [] } } });
    const live = "find(modules.call.liveCalls, { recordId: 'c1' })";
    const on = (param: string, isLive: boolean) => run(panesOn(JSON.stringify(param), live), roots(isLive));
    expect(on('', false)).toEqual(['interpretation']);
    expect(on('', true)).toEqual(['transcript', 'interpretation']);
    expect(on('transcript', false)).toEqual(['transcript']);
    expect(on('interpretation,transcript', false)).toEqual(['transcript', 'interpretation']);
    // Both put away is a choice too, not the default; an address from before the canvas was a view names none.
    expect(on('none', true)).toEqual([]);
    expect(on('canvas', true)).toEqual([]);
  });

  it('flips one side pane and keeps the order, and says none when both are put away', () => {
    const toggled = (on: string[], pane: string) => run(panesToggled(JSON.stringify(on), JSON.stringify(pane)), {});
    expect(toggled(['interpretation'], 'transcript')).toBe('transcript,interpretation');
    expect(toggled(['transcript', 'interpretation'], 'transcript')).toBe('interpretation');
    expect(toggled(['interpretation'], 'interpretation')).toBe('none');
    expect(toggled([], 'interpretation')).toBe('interpretation');
  });

  it('lights a call’s rows on its page, and flips them there rather than leaving', () => {
    const row = (part: string) =>
      findNode(
        treeSection,
        (n) =>
          n.type === 'we-tree-item' &&
          JSON.stringify((n.props as { value?: unknown } | undefined)?.value) ===
            JSON.stringify({ $: `'callpart|' + call.id + '|${part}'` }),
      )!;
    expect(row('transcript')).toBeDefined();
    const pressed = (part: string, roots: Record<string, unknown>) =>
      run((row(part).props as { pressed: { $: string } }).pressed.$, {
        call: { id: 'c1' },
        modules: { call: { liveCalls: [], callRecordId: 'c1' } },
        ...roots,
      });
    const page = { templateSegments: ['record'], params: { id: 'c1', panes: 'transcript', view: 'canvas' } };
    expect(pressed('transcript', { navigation: page })).toBe(true);
    expect(pressed('interpretation', { navigation: page })).toBe(false);
    // The Canvas row is the main view's switch: lit while the canvas shows, not while the media does.
    expect(pressed('canvas', { navigation: page })).toBe(true);
    expect(pressed('canvas', { navigation: { ...page, params: { id: 'c1' } } })).toBe(false);
    // A call nobody here is in has no media, so its canvas always shows.
    expect(
      pressed('canvas', {
        navigation: { ...page, params: { id: 'c1' } },
        modules: { call: { liveCalls: [], callRecordId: '' } },
      }),
    ).toBe(true);
    // Another call's page, or another page, lights nothing.
    expect(pressed('canvas', { navigation: { ...page, params: { id: 'c2', view: 'canvas' } } })).toBe(false);
    expect(pressed('canvas', { navigation: { ...page, templateSegments: ['canvas'] } })).toBe(false);
    // On the page, a press is the page with that switch flipped and the other kept; from elsewhere, that call's page.
    const pageOf = (value: string, navigation: Record<string, unknown>, callRecordId = 'c1') =>
      run(ROW_PAGE, {
        event: { detail: { value } },
        navigation: { spacePath: '/s', ...navigation },
        modules: { call: { liveCalls: [], callRecordId } },
      });
    const at = (query: Record<string, string>) => ({
      path: '/s/record/CollectionBlock',
      query: { kind: 'call', id: 'c1', call: 'c1', ...query },
    });
    expect(pageOf('callpart|c1|interpretation', page)).toEqual(
      at({ panes: 'transcript,interpretation', view: 'canvas' }),
    );
    expect(pageOf('callpart|c1|canvas', page)).toEqual(at({ panes: 'transcript', view: 'media' }));
    expect(pageOf('callpart|c1|canvas', { ...page, params: { id: 'c1' } })).toEqual(at({ panes: '', view: 'canvas' }));
    expect(pageOf('callpart|c1|canvas', { templateSegments: [], params: {} })).toEqual(
      at({ panes: '', view: 'canvas' }),
    );
    expect(pageOf('callpart|c1|interpretation', { templateSegments: [], params: {} })).toEqual(
      at({ panes: 'none', view: '' }),
    );
  });

  it('puts the transcript export in the transcript pane’s header, and nowhere else', () => {
    const page = JSON.stringify(callPage);
    // Once in the side-by-side layout, once in the stacked one: only one is drawn.
    expect(page.match(/modules\.transcribe\.exportTranscript/g)).toHaveLength(2);
    const header = findNode(callPage, (n) => JSON.stringify(n).includes('exportTranscript') && n.type === 'Row');
    expect(JSON.stringify(header)).toContain('Transcript');
  });

  /* A side pane's width is the person's, kept on the device, and moved by a separator that takes the arrow keys. */
  it('lets a side pane be resized, keeps its width per person, and holds it between a least and a most', () => {
    expect(PANES_STATE.paneWidth).toMatchObject({ type: 'number', persist: 'coasys.call.paneWidth' });
    type Node = { type?: string; props?: Record<string, unknown> };
    const handles = findAll(callPage, (n) => n.type === 'we-resize-handle') as Node[];
    // The transcript's edge and the interpretation's, in the wide layout (the stacked one has none).
    expect(handles.map((h) => h.props?.['aria-label'])).toEqual(['Resize the transcript', 'Resize the interpretation']);
    const [transcript, interpretation] = handles;
    expect(transcript.props).toMatchObject({ orientation: 'vertical', right: '0' });
    expect(interpretation.props).toMatchObject({ orientation: 'vertical', left: '0' });
    const aria = (name: string, surface: number) =>
      run((interpretation.props?.[name] as { $: string }).$, { surface: { width: surface } });
    expect([aria('aria-valuemin', 1200), aria('aria-valuemax', 1200)]).toEqual([PANE.min, 480]);
    expect([aria('aria-valuemin', 0), aria('aria-valuemax', 0)]).toEqual([PANE.min, 720]);
    expect(JSON.stringify(interpretation.props?.['aria-valuenow'])).toContain('local.paneWidth');
    const width = (handle: Node, from: number, delta: number) =>
      run(((handle.props?.onResize as { value: { $: string } }).value as { $: string }).$, {
        local: { paneFrom: from },
        event: { detail: { delta } },
      });
    // The interpretation's edge is on its left: dragging left widens it.
    expect(width(interpretation, 360, -100)).toBe(460);
    expect(width(interpretation, 360, 9999)).toBe(PANE.min);
    expect(width(interpretation, 360, -9999)).toBe(720);
    // The transcript's is on its right: dragging right widens it.
    expect(width(transcript, 360, 100)).toBe(460);
    expect(width(transcript, 360, -9999)).toBe(PANE.min);
  });

  /* With all three on in a narrow window the two side panes took the whole row and the canvas was drawn 10px wide. */
  it('keeps the main view a floor of width and lets the side panes give way before it', () => {
    type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };
    const columns = findAll(
      callPage,
      (n) =>
        n.type === 'Column' &&
        (Object.hasOwn((n.props as object | undefined) ?? {}, 'borderLeft') ||
          Object.hasOwn((n.props as object | undefined) ?? {}, 'borderRight')),
    ) as Node[];
    // The wide layout's two side panes, in order: transcript, interpretation.
    expect(columns).toHaveLength(2);
    const main = findNode(
      callPage,
      (n) => n.type === 'Column' && (n.props as { minWidth?: string } | undefined)?.minWidth === `${COLUMN_MIN.main}px`,
    ) as Node;
    expect(main.props).toMatchObject({ flex: '1 1 0%' });
    for (const side of columns) {
      // Never narrower than its header and controls need.
      expect(side.props?.minWidth).toBe(`${COLUMN_MIN.side}px`);
      // A side pane's width is where it starts; it shrinks, rather than holding its width against the main view.
      expect(side.props?.flex).toBe('0 1 auto');
    }
  });

  it('stacks the panes on a phone and wherever the page is too narrow for a row of them', () => {
    const gate = findNode(callPage, (n) => n.type === '$if' && JSON.stringify(n.props).includes('surface.width')) as {
      props: { condition: { $: string } };
    };
    // `panes` as the page keeps it, the main view's floor always, and each open side pane's.
    const stacked = (surface: Record<string, unknown>, panes = 'transcript,interpretation') =>
      run(gate.props.condition.$, {
        surface,
        local: { panes },
        modules: { call: { callRecordId: '', liveCalls: [] }, transcribe: {} },
        navigation: { params: { id: 'c1' } },
      });
    const { main, side } = COLUMN_MIN;
    expect(stacked({ tier: 'base', width: 420 })).toBe(true);
    expect(stacked({ tier: 'sm', width: 578 })).toBe(true);
    // One rule: the page stacks where the open columns at their floors do not fit side by side.
    const three = 2 * side + main;
    expect(stacked({ tier: 'md', width: three - 1 })).toBe(true);
    expect(stacked({ tier: 'md', width: three })).toBe(false);
    // Panes that are off do not count: the main view alone, or with one side pane.
    expect(stacked({ tier: 'md', width: main }, 'none')).toBe(false);
    expect(stacked({ tier: 'md', width: main - 1 }, 'none')).toBe(true);
    expect(stacked({ tier: 'md', width: main + side }, 'transcript')).toBe(false);
    expect(stacked({ tier: 'md', width: main + side - 1 }, 'transcript')).toBe(true);
    // The product's ~930px page, at 1280 with the dock, holds all three.
    expect(stacked({ tier: 'md', width: 930 })).toBe(false);
    expect(stacked({ tier: 'lg', width: 1280 })).toBe(false);
    // Not yet measured is not narrow.
    expect(stacked({ tier: 'lg', width: 0 })).toBe(false);
    // The width read is the page's own box (a docked inspector narrows it), so the gate is inside a surface.
    const surface = findNode(callPage, (n) => n.type === '$surface');
    expect(JSON.stringify(surface)).toContain('surface.width');
  });

  it('offers the Interpretation switch and pane only where the host has transcription', () => {
    type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };
    const aside = callBarAside("'call-1'") as Node[];
    const gate = aside.find((n) => n.type === '$if' && JSON.stringify(n.props).includes('Interpretation')) as Node;
    expect((gate.props?.condition as { $?: string }).$).toBe('!!modules.transcribe');
    const pageGates = findAll(
      callPage,
      (n) =>
        n.type === '$if' &&
        JSON.stringify((n.props as { then?: unknown } | undefined)?.then).includes('transcribe.interpretation'),
    ).filter((n) => (n.props as { condition: { $?: string } }).condition.$ === '!!modules.transcribe');
    expect(pageGates).toHaveLength(2);
    // The transcript and the canvas are drawn whatever the host has.
    expect(JSON.stringify(callPage)).toContain('feed.callFeed');
  });

  /*
    A call's page names its call to the modules, not only to the record view: the panel, its count
    on the button and the transcript read `navigation.params.call`, so an address without it showed
    the joined call (or the space) on another call's page.
  */
  it('puts the call on its page’s address the way the modules read it', () => {
    const url = new URL(
      evaluateExpression(parseExpression(callPath("'c9'")), {
        root: (name) => ({
          bound: name === 'spaceStore' || name === 'routeStore',
          value: name === 'spaceStore' ? { spacePath: '/space/s1' } : { params: {}, query: {}, templateSegments: [] },
        }),
        call: (name, args) =>
          listFunctions()
            .find((f) => f.name === name)
            ?.impl(args, { context: {}, stores: {} }),
      }) as string,
      'http://we.test',
    );
    expect(url.searchParams.get('id')).toBe('c9');
    expect(url.searchParams.get('call')).toBe('c9');
  });

  /*
    What the panel holds, on the button that opens it: how many suggestions are waiting for somebody
    to keep or drop them, and a spinner while a pass runs — both at once. Counted for the conversation
    the panel itself shows, so the number is what opening it will list. No badge at zero: a 0 is a
    mark with nothing to say. Evaluated by the expression engine the renderer uses.
  */
  it('shows on its button how many suggestions wait, and that a pass is running', () => {
    const evaluate = (source: string, roots: Record<string, unknown>) =>
      evaluateExpression(parseExpression(source), {
        root: (name) => ({ bound: name in roots, value: roots[name] }),
        call: (name, args) =>
          listFunctions()
            .find((f) => f.name === name)
            ?.impl(args, { context: {}, stores: {} }),
      });
    const roots = (waiting: number, running = false) => ({
      navigation: { params: { call: 'call-1' } },
      spaceSettings: { currentSpace: { root: 'space-root' } },
      modules: {
        transcribe: {
          callId: '',
          passRunning: running,
          proposalsFor: { 'call-1': Array.from({ length: waiting }, (_, i) => ({ id: `p${i}` })) },
        },
      },
    });
    type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };
    const button = findNode(
      { children: callBarAside("'call-1'") },
      (n) => n.type === 'we-button' && JSON.stringify(n.props).includes("p == ('interpretation')"),
    ) as Node;
    const subject =
      'navigation.params.call ? navigation.params.call : (modules.transcribe.callId ? modules.transcribe.callId : ' +
      'spaceSettings.currentSpace.root)';
    expect(JSON.stringify(button)).toContain(`modules.transcribe.proposalsFor[${subject}]`);

    const badgeGate = findNode(button, (n) => n.type === '$if' && JSON.stringify(n).includes('we-badge')) as Node;
    const gate = (badgeGate.props!.condition as { $: string }).$;
    expect(evaluate(gate, roots(0))).toBeFalsy();
    expect(evaluate(gate, roots(3))).toBeTruthy();
    const badge = findNode(badgeGate.props!.then, (n) => n.type === 'we-badge') as Node;
    expect(evaluate((badge.children![0] as { $: string }).$, roots(3))).toBe(3);

    // Its name says the count, since a screen reader is not shown the badge.
    const label = (button.props!.label as { $: string }).$;
    expect(evaluate(label, roots(0))).toBe('Interpretation');
    expect(evaluate(label, roots(1))).toBe('Interpretation, 1 suggestion to review');
    expect(evaluate(label, roots(3))).toBe('Interpretation, 3 suggestions to review');

    // Square while it holds one glyph; widened to take the badge beside it.
    const square = (button.props!.square as { $: string }).$;
    expect(evaluate(square, roots(0))).toBe(true);
    expect(evaluate(square, roots(3))).toBe(false);

    // The spinner takes the glyph's place while a pass runs, and the badge stays.
    const busyGate = findNode(
      button,
      (n) => n.type === '$if' && JSON.stringify(n).includes('we-animated-icon'),
    ) as Node;
    const busy = (busyGate.props!.condition as { $: string }).$;
    expect(evaluate(busy, roots(3, true))).toBe(true);
    expect(evaluate(busy, roots(3, false))).toBe(false);
    expect(evaluate(gate, roots(3, true))).toBeTruthy();
  });

  /*
    "Find or ask" asks the space's chat. It names no space: from a space's template the host always
    opens the chat of the space on screen, by the dataset this device holds it as, whatever the
    request says. Naming one was how it once named `Space.uuid` — the creator's own local uuid,
    synced verbatim into every member's copy — and so ran against nobody's graph on a joined space.
    Evaluated as the renderer does.
  */
  it('asks the space chat without naming a space, which the host pins to the one on screen', () => {
    const input = findNode(
      treeSection,
      (n) => (n.props as { placeholder?: unknown } | undefined)?.placeholder === 'Find or ask',
    )!;
    const enter = (input.props as { onKeyDown: { $if: { then: { $invoke?: string; args?: { $: string }[] }[] } } })
      .onKeyDown.$if.then[0];
    expect(enter.$invoke).toBe('shell.openChat');
    const source = enter.args![0].$;
    expect(source).not.toContain('datasetId');
    expect(source).not.toContain('spaceSettings.currentSpace.uuid');

    const asked = evaluateExpression(parseExpression(source), {
      root: (name) => ({
        bound: true,
        value: {
          spaceSettings: { currentSpace: { uuid: 'creator-uuid', name: 'Garden club' } },
          local: { findQuery: 'what is growing?' },
        }[name],
      }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
    expect(asked).toEqual({ spaceName: 'Garden club', draft: 'what is growing?' });
  });

  /*
    A call's page is where somebody outside the call, or reading it after it ended, finds it. Its body
    is the call's Feed — the space's Feed scoped to this call: everything said, typed and answered in
    it, with the box to write into it — for everyone, and not behind the gate that offers a way in.
  */
  it('draws the call’s Feed as its body, pointed at the call the address names, to everyone', () => {
    const parts = findAll(callPage, (n) => n.type === '$part').map(
      (n) => (n.props as { id?: unknown } | undefined)?.id,
    );
    expect(parts).toContain('feed.callFeed');
    // One stream, not a transcript beside a second list.
    expect(parts).not.toContain('transcribe.transcriptFeed');
    expect(parts).not.toContain('transcribe.callMessages');

    const placement = findNode(
      callPage,
      (n) => n.type === '$part' && (n.props as { id?: unknown } | undefined)?.id === 'feed.callFeed',
    );
    expect((placement!.props as { subject?: unknown }).subject).toEqual({ $: 'navigation.params.id' });

    // The stage — the call's video — is the main view only for somebody in the call, and the canvas anywhere
    // else (`CANVAS_SHOWN`); the Feed is for everyone (a transcript pane that is on), outside the call or
    // reading it after it ended.
    const gated = findAll(
      callPage,
      (n) =>
        n.type === '$if' &&
        JSON.stringify((n.props as { condition?: unknown }).condition).includes('modules.call.callRecordId') &&
        JSON.stringify((n.props as { else?: unknown }).else ?? '').includes('call.stage'),
    );
    // Once for each layout, side by side and stacked.
    expect(gated).toHaveLength(2);
    const feedGates = findAll(
      callPage,
      (n) =>
        n.type === '$if' &&
        JSON.stringify((n.props as { condition?: unknown }).condition).includes("'transcript' in (") &&
        // Not the page's row-or-stack gate, whose condition counts the open panes too.
        !JSON.stringify((n.props as { condition?: unknown }).condition).includes('surface.') &&
        JSON.stringify(n.props).includes('feed.callFeed'),
    );
    expect(feedGates).toHaveLength(2);
  });

  it('keeps the call page’s bar, its way in, and no fixed-width column that a phone cannot hold', () => {
    const json = JSON.stringify(callPage);
    expect(json).toContain('"call.renameCallButton"');
    expect(json).toContain('modules.call.continueCall');
    expect(json).not.toContain('"22rem"');
  });

  it('offers the way into the call in its bar, before Live and the transcript, to somebody not in it', () => {
    const aside = callBarAside('id');
    const way = aside[0] as SchemaNode;
    expect((way.props as { condition?: unknown }).condition).toEqual({ $: 'modules.call.callRecordId != id' });
    expect(JSON.stringify(way)).toContain('modules.call.continueCall');
    expect(JSON.stringify(way)).toContain('Pick it back up');
    expect(JSON.stringify(aside[1])).toContain('Live');
    // No sentence about the call above the Feed: the bar's Live badge and the Feed say it.
    expect(JSON.stringify(callPage)).not.toMatch(/This call (has ended|is happening now)/);
  });

  it('brings its own name, mark, sign-in screen and theme', () => {
    const bundle = cartridgeBundles().find((b) => b.id === 'coasys')!;
    expect(bundle.brand?.name).toBe('Coasys');
    expect(bundle.brand?.mark).toMatch(/^<svg/);
    // WE's sign-in form, placed with Coasys's words, rather than a copy of it: the form holds the
    // host's password field, and every step of signing in arrives with it.
    expect(JSON.stringify(bundle.bootScreen)).toContain('"id":"host.signIn.form"');
    expect(JSON.stringify(bundle.bootScreen)).toContain('"unlockLabel":"Unlock"');
    // The tabbed space settings it has always had, kept by name: WE's own default panel can change
    // without changing Coasys.
    expect(bundle.spacePanel).toEqual({ type: '$part', props: { id: 'host.spacePanel.settings' } });
    expect(bundle.createSpace).toEqual({ type: '$part', props: { id: 'host.createSpace.form' } });
    // Its About is a page of its own, which the bundle carries; the Markdown stays as the fallback. The
    // map of the spec family is the other.
    expect(bundle.pages?.map((page) => page.id)).toEqual([bundle.brand?.aboutPage, 'specs']);
    expect(bundle.brand?.about).toBeTruthy();
    const [glowTheme, coasysTheme] = bundleThemes(bundle);
    expect(bundle.app?.meta.themeId).toBe(glowTheme.id);
    expect(Object.keys(coasysTheme.overrides)).toEqual(expect.arrayContaining(['light', 'dark']));
  });

  it('names its own pieces by the ids they have in the bundle', () => {
    for (const { cartridge } of examples) {
      const bundle = toBundle(cartridge);
      const templates = new Set(bundle.templates?.map((t) => t.id));
      const themes = new Set(bundleThemes(bundle).map((t) => t.id));
      for (const template of bundle.templates ?? []) {
        for (const view of Object.values(template.meta.recordViews ?? {})) {
          if (typeof view === 'string') expect(templates, `${cartridge.id} record view`).toContain(view);
        }
      }
      for (const { settings } of bundle.starters ?? []) {
        if (settings?.defaultTemplateId) expect(templates).toContain(settings.defaultTemplateId);
        if (settings?.defaultThemeId) expect(themes).toContain(settings.defaultThemeId);
      }
    }
    const hollyhock = toBundle(examples.find((e) => e.cartridge.id === 'hollyhock')!.cartridge);
    expect(hollyhock.templates?.[0].meta.recordViews).toMatchObject({ 'CollectionBlock:event': 'events' });
  });

  it('leads with Glow and offers Coasys beside it, Glow carrying its font rather than fetching it', () => {
    const bundle = cartridgeBundles().find((b) => b.id === 'coasys')!;
    const themes = bundleThemes(bundle);
    expect(themes.map((t) => t.name)).toEqual(['Coasys Glow', 'Coasys']);
    expect(bundle.app?.meta.themeIds).toEqual(themes.map((t) => t.id));
    const glow = themes[0];
    const faces = (glow.overrides as { fontFaces?: { family: string; src: string }[] }).fontFaces ?? [];
    expect(faces.map((f) => f.family)).toEqual(['Bricolage Grotesque']);
    expect(faces.every((f) => f.src.startsWith('data:font/woff2;base64,'))).toBe(true);
    // Nothing in it reaches out: no stylesheet carrying a url(), and no face that is not data.
    expect(glow.css ?? '').not.toMatch(/url\(/);
  });

  /*
    The identity window sends a person whose email is not checked to Settings to check it later, so
    the card that does so must be in the Settings of both Coasys cartridges: the full-page Security
    page of Coasys and the Account page of WE's panel that Coasys (new) uses.
  */
  it('offers "Check my email" in the Settings of both Coasys cartridges', () => {
    for (const settings of [settingsTemplate, appSettingsPanel]) {
      expect(JSON.stringify(settings)).toContain('"$invoke":"weApp.keys.checkEmail"');
    }
  });

  describe('the first run', () => {
    /** The doors of the card, by the store method a press invokes. */
    const doorsByInvoke = () => {
      const doors = new Map<string, SchemaNode>();
      const walk = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        const n = node as SchemaNode;
        const invoke = (n.props?.onClick as { $invoke?: string } | undefined)?.$invoke;
        if (n.type === 'we-button' && invoke) doors.set(invoke, n);
        Object.values(n).forEach(walk);
      };
      walk(coasysFirstRun);
      return doors;
    };

    it('is titled "Set up Coasys" and offers the three identity doors, then "Continue as guest"', () => {
      const json = JSON.stringify(coasysFirstRun);
      expect(json).toContain('Set up Coasys');
      expect([...doorsByInvoke().keys()]).toEqual([
        'weApp.keys.makeIdentity',
        'weApp.keys.linkToDevice',
        'weApp.keys.restoreIdentity',
        'weApp.keys.refresh',
        'weApp.keys.startWithoutIdentity',
      ]);
      for (const text of [
        'Create new identity',
        'Link to another device',
        'Restore with recovery phrase',
        'Continue as guest',
        'No identity yet. Set one up later in Settings.',
      ]) {
        expect(json).toContain(text);
      }
    });

    it('draws no "Coming soon" row and no Coasys account login', () => {
      const json = JSON.stringify(coasysFirstRun);
      expect(json).not.toContain('Coming soon');
      expect(json).not.toContain('Log in with');
      expect(json).not.toContain('Make my identity here');
    });

    it('draws the identity doors disabled, with the reason, on a build that cannot make one', () => {
      const make = doorsByInvoke().get('weApp.keys.makeIdentity')!;
      expect((make.props?.disabled as { $: string }).$).toContain("weApp.keys.changeBlocked != ''");
      // The detail line reads the reason first.
      expect(JSON.stringify(make.children)).toContain('weApp.keys.changeBlocked ? weApp.keys.changeBlocked');
    });

    it('draws "Try again" only while the identity is unknown, and says the reason once, not in the alert too', () => {
      const conditions = new Map<string, SchemaNode>();
      const walk = (node: unknown): void => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        const n = node as SchemaNode;
        const condition = (n.props?.condition as { $?: string } | undefined)?.$;
        if (n.type === '$if' && condition) conditions.set(condition, n);
        Object.values(n).forEach(walk);
      };
      walk(coasysFirstRun);
      const retry = conditions.get('weApp.keys.identityUnknown')!;
      expect(JSON.stringify(retry)).toContain('Try again');
      expect(JSON.stringify(retry)).toContain('weApp.keys.refresh');
      const alert = [...conditions.keys()].find((c) => c.includes('lastOutcome'))!;
      expect(alert).toContain("weApp.keys.error != '' && !weApp.keys.identityUnknown");
    });

    it('turns the link and restore doors off by the existing capability flags, on a platform without them', () => {
      const doors = doorsByInvoke();
      const link = (doors.get('weApp.keys.linkToDevice')!.props?.disabled as { $: string }).$;
      const restore = (doors.get('weApp.keys.restoreIdentity')!.props?.disabled as { $: string }).$;
      expect(link).toContain('!weApp.session.identityCapabilities.linkDevice');
      expect(restore).toContain('!weApp.session.identityCapabilities.recoveryWords');
      // "Continue as guest" never waits on a capability.
      expect(JSON.stringify(doors.get('weApp.keys.startWithoutIdentity')!.props?.disabled)).not.toContain(
        'identityCapabilities',
      );
    });
  });

  /*
    The canvas is the workshop's, from the kit: it was drawn once more by hand and had no suggestions,
    no card toolbar and no lines, and a double-click wrote an empty audio block where it should have
    asked what to make.
  */
  it('draws the workshop’s canvas, on the space’s canvas landmark', () => {
    const graph = spaceCanvasGraph;
    const props = graph.props as Record<string, unknown>;
    const options = (props.seeds as { options: Record<string, unknown> }).options;
    expect(JSON.stringify(options.canvas)).toContain("{ name: 'canvas' }).node");
    // Every interpretable kind, as "This call" reads, plus the canvases filed in the space (which draw
    // as cards that open).
    const contains = (options.contains as { $: string }).$;
    expect(contains).toContain('recordTypes.interpretable');
    expect(contains).not.toContain('k != ');
    expect(contains).toContain("'CollectionBlock'");
    expect(options.connections).toBe('Relationship');
    expect(options.pending).toBeTruthy();
    expect((props.nodeActions as { id: string }[]).map((a) => a.id)).toEqual(
      expect.arrayContaining(['accept', 'reject', 'review', 'color', 'delete']),
    );
    expect(props.onEdgeCreate).toBeTruthy();
    expect(JSON.stringify(props.onCanvasDoubleClick)).toContain('chooserOpen');
    // Reviewing a suggested change opens the record in the inspector beside the canvas.
    expect(JSON.stringify(props.onNodeAction)).toContain('"cardType"');
    // Accepting a suggestion changes trust only: placing it is a drag from the tray, a separate act.
    const accept = (props.onNodeAction as { $if?: { condition: { $: string }; then: unknown } }[]).find((a) =>
      a.$if?.condition.$.includes("'accept'"),
    );
    expect(JSON.stringify(accept?.$if?.then)).toContain('acceptProposal');
    expect(JSON.stringify(accept?.$if?.then)).not.toContain('placeCard');
    expect(JSON.stringify(canvasPane)).toContain('Add to the canvas');
  });

  /*
    Templates and themes in the tree: what a row is comes from the template kit, as the rail's pickers
    have it, so the two lists offer the same things; the tree's list is the ones somebody would switch
    between in this space, not every built-in the deployment carries.
  */
  describe('a call running in the space', () => {
    it('shows as its row under Calls, with a Live tag, and nowhere else in the tree', () => {
      const json = JSON.stringify(treeSection);
      // The row under Calls is the way back in; a second entry above the tree only repeated it.
      expect(json).toContain('"Live"');
      expect(json).not.toContain('Call running');
    });

    it("draws who is in it on its row: their faces, and everyone's picture and name on hover", () => {
      // The call's own stack: the members' strip above the tree is a stack too.
      const stack = findNode(
        treeSection,
        (n) => n.type === 'AvatarStack' && JSON.stringify(n.props).includes('modules.call.liveCalls'),
      );
      expect(JSON.stringify(stack?.props)).toContain('find(modules.call.liveCalls, { recordId: call.id }).faces');
      const roster = findNode(
        treeSection,
        (n) => n.type === 'we-tooltip' && JSON.stringify(n).includes('modules.call.liveCalls'),
      );
      expect(roster, 'the faces have no roster on hover').toBeTruthy();
      expect(JSON.stringify(roster)).toContain('person.initials');
    });
  });

  describe('templates and themes in the tree', () => {
    const evaluate = (source: string, roots: Record<string, unknown>) =>
      evaluateExpression(parseExpression(source), {
        root: (name) => ({ bound: name in roots, value: roots[name] }),
        call: (name, args) =>
          listFunctions()
            .find((f) => f.name === name)
            ?.impl(args, { context: {}, stores: {} }),
      });

    it("offers the space's built-in, its own templates and the agent's, and not every built-in", () => {
      const row = (id: string) => ({ id, name: id });
      const roots = {
        appearance: {
          currentSwitcherId: 'coasys-space',
          switcherGroups: [
            { label: 'Space templates', items: [row('space::ours')] },
            { label: 'My templates', items: [row('mine')] },
            { label: 'Built-in', items: [row('coasys-space'), row('workshop'), row('default')] },
          ],
        },
        spaceSettings: { currentSpace: { defaultTemplateId: 'coasys-space' } },
      };
      const ids = (evaluate(SPACE_TEMPLATE_CHOICES, roots) as { id: string }[]).map((t) => t.id);
      expect(ids).toEqual(['coasys-space', 'space::ours', 'mine']);
    });

    // The Look section draws them as the pickers do: the same ticked row, the same actions.
    it("draws the templates and themes under Look with the pickers' rows and actions, and nowhere else", () => {
      const tree = JSON.stringify(treeSection);
      const look = JSON.stringify((treeSection.children as { children?: unknown[] }[])[3].children?.at(-1));
      expect(look).toContain(JSON.stringify(templateChoice().selected));
      expect(look).toContain(JSON.stringify(themeChoice().selected));
      expect(look).toContain("'template|' + template.id");
      expect(look).toContain("'theme|' + theme.id");
      for (const action of [...templateChoice().actions, ...themeChoice().actions]) {
        expect(look).toContain(JSON.stringify(action.onClick));
      }
      expect(tree.split("'template|' + template.id")).toHaveLength(2);
    });
  });

  describe('the tree, the canvas and Social DNA', () => {
    const at = (path: string[], params: Record<string, string>, extra: Record<string, unknown> = {}) => {
      const roots: Record<string, unknown> = {
        navigation: { templateSegments: path, params, spacePath: '/space/s1' },
        spaceStore: { policy: { sentences: [] } },
        workflows: { details: {} },
        shapeStore: { spaceDefined: [] },
        local: { others: 'dim', spaceLandmarks: [{ id: 'l1', name: 'canvas', node: 'c1' }] },
        // The app's own words, as the shell gives them: a record type is a shape type here.
        appearance: { brand: coasysBrand },
        ...extra,
      };
      return (prop: unknown) =>
        evaluateExpression(parseExpression((prop as { $: string }).$), {
          root: (name) => ({ bound: name in roots, value: roots[name] }),
          call: (name, args) =>
            listFunctions()
              .find((f) => f.name === name)
              ?.impl(args, { context: {}, stores: {} }),
        });
    };
    const graph = spaceCanvasGraph;

    it('says what to do on an empty canvas, rather than the canvas’s address', () => {
      const empty = (graph.props as { empty: unknown }).empty;
      expect(at(['canvas'], {})(empty)).toMatch(/^Nothing on this canvas yet\. Double-click/);
      const noCanvas = at(['canvas'], {}, { local: { others: 'dim', spaceLandmarks: [] } });
      expect(noCanvas(empty)).toMatch(/^This space has no canvas/);
    });

    // A page of the space like the Feed, at `/canvas`: the main view is always the routes.
    it('is a route, so the main view is the routes whatever page it is', () => {
      const view = (coasys.spaceTemplate.children as SchemaNode[])[1];
      expect(view.children).toEqual([{ type: '$routes' }]);
      const route = coasys.spaceTemplate.routes?.find((r) => r.path === '/canvas');
      expect(route).toBeDefined();
      expect(findNode(route as SchemaNode, (n) => n.type === 'GraphView')).toBeDefined();
      expect(JSON.stringify(coasys.spaceTemplate)).not.toContain('params.view ==');
    });

    it('is in the address as a page, and lights the space row in Knowledge, or the card chosen', () => {
      expect(at(['canvas'], {})({ $: IN_CANVAS })).toBe(true);
      expect(at([], {})({ $: IN_CANVAS })).toBe(false);
      expect(at(['canvas'], {})({ $: SELECTED_EXPR })).toBe(KNOWLEDGE_ROOT);
      expect(at(['canvas'], { card: 'c1', cardType: 'TaskBlock' })({ $: SELECTED_EXPR })).toBe('item|TaskBlock|c1');
      // Not a parameter any more: an old address with one is the Feed.
      expect(at([], { view: 'canvas' })({ $: IN_CANVAS })).toBe(false);
    });

    it('keeps the selection expression short enough to be an expression', () => {
      expect(SELECTED_EXPR.length).toBeLessThan(4000);
    });

    // A call in the tree opens into its Transcript, its Interpretation and its Canvas.
    describe('a call row’s three children', () => {
      const pageOf = (value: string) => at(['feed'], {}, { event: { detail: { value } } })({ $: ROW_PAGE });
      const rows = () =>
        findNode(
          treeSection,
          (n) =>
            n.type === 'we-tree-item' &&
            JSON.stringify((n as SchemaNode).props?.value) === JSON.stringify({ $: "'call|' + call.id" }),
        );

      it('are rows of the call, nested, with the call’s id and their own glyph', () => {
        const call = rows();
        expect(call).toBeDefined();
        const children = (((call as SchemaNode | undefined)?.children ?? []) as SchemaNode[]).filter(
          (c) => c.slot === 'children',
        );
        expect(children.map((c) => c.props?.value)).toEqual(
          ['transcript', 'canvas', 'interpretation'].map((part) => ({ $: `'callpart|' + call.id + '|${part}'` })),
        );
        expect(children.map((c) => c.props?.label)).toEqual(['Transcript', 'Canvas', 'Interpretation']);
        expect(children.map((c) => /"name":"([a-z-]+)"/.exec(JSON.stringify(c))?.[1])).toEqual([
          'waveform',
          'squares-four',
          'sparkle',
        ]);
        // Each is a switch for a pane, lit apart from the one selected row.
        for (const child of children) expect(child.props).toHaveProperty('pressed');
        expect(call?.props).toMatchObject({ expandable: true });
      });

      it('go to the call page with that switch flipped from its defaults', () => {
        expect(pageOf('callpart|c1|transcript')).toMatchObject({
          path: '/space/s1/record/CollectionBlock',
          query: { kind: 'call', id: 'c1', call: 'c1', panes: 'transcript,interpretation' },
        });
        expect(pageOf('callpart|c1|interpretation')).toMatchObject({ query: { id: 'c1', panes: 'none' } });
        // Canvas is the main view's, not a pane: the panes are as the address has them.
        expect(pageOf('callpart|c1|canvas')).toMatchObject({ query: { id: 'c1', panes: '' } });
      });

      it('light the call’s own row on its page, its pane rows being switches apart from it', () => {
        const lit = (path: string[], params: Record<string, string>) => at(path, params)({ $: SELECTED_EXPR });
        const page = { kind: 'call', id: 'c1' };
        expect(lit(['record'], page)).toBe('call|c1');
        expect(lit(['record'], { ...page, panes: 'canvas' })).toBe('call|c1');
        // A canvas asked for as a call's is no longer a thing: it is the space's.
        expect(lit(['canvas'], { canvas: 'call', call: 'c1' })).toBe(KNOWLEDGE_ROOT);
        expect(lit(['canvas'], { canvas: 'k1' })).toBe('canvas|k1');
      });

      it('open the call when pressed, without closing it', () => {
        const treeProps = findNode(treeSection, (n) => n.type === 'we-tree')!.props as Record<string, unknown>;
        const handler = (treeProps.onSelect as { $if: { condition: { $: string } } }[]).find((s) =>
          s.$if.condition.$.includes("'call|'"),
        );
        expect(handler).toBeDefined();
        expect(JSON.stringify(handler)).toContain('openRows');
      });
    });

    it('lights a view shown in the part on screen, and the page itself with no view', () => {
      expect(at([], { 'view-channel': 'v1' })({ $: SELECTED_EXPR })).toBe('view|channel|v1');
      expect(at(['calls'], { 'view-calls': 'v2' })({ $: SELECTED_EXPR })).toBe('view|calls|v2');
      expect(at(['calls'], {})({ $: SELECTED_EXPR })).toBe('group|calls');
    });

    describe('a row dragged out of the tree', () => {
      const treeNodeProps = () => findNode(treeSection, (n) => n.type === 'we-tree')!.props as Record<string, unknown>;
      const rowAt = (value: string) => at(['feed'], {}, { event: { detail: { value } } });
      const pageOf = (value: string) => rowAt(value)({ $: ROW_PAGE });

      it('is one mapping from a row to its page, which pressing and dragging both read', () => {
        expect(pageOf(KNOWLEDGE_ROOT)).toEqual({ path: '/space/s1/canvas', query: { canvas: 'space' } });
        expect(pageOf('canvas|k1')).toEqual({ path: '/space/s1/canvas', query: { canvas: 'k1' } });
        expect(pageOf('bundle|space')).toEqual({ path: '/space/s1/dna', query: { dna: 'all', bundle: 'space' } });
        expect(pageOf('bundle|pm')).toEqual({ path: '/space/s1/dna', query: { dna: 'all', bundle: 'pm' } });
        expect(pageOf('bundle|all')).toEqual({ path: '/space/s1/dna', query: { dna: 'all', bundle: 'all' } });
        expect(pageOf('group|calls')).toEqual({ path: '/space/s1/calls' });
        expect(pageOf('call|c1')).toMatchObject({ path: expect.stringContaining('c1') });
        expect(pageOf('workflow|review')).toMatchObject({ query: { flow: 'review' } });
        expect(pageOf('dna|model|SignalType')).toMatchObject({ query: { dna: 'model|SignalType' } });
        // Rows that go nowhere: template and theme rows do not drag out.
        expect(pageOf('template|x')).toBe('');
        expect(pageOf('theme|x')).toBe('');
        // Press navigates by the same mapping.
        expect(JSON.stringify(treeNodeProps().onSelect)).toContain(JSON.stringify(ROW_PAGE).slice(1, -1));
      });

      it('opens the page in a panel of its own, from the pointer that dragged it', () => {
        const { onRowDrag } = treeNodeProps() as { onRowDrag: { $if: { condition: unknown; then: unknown } } };
        const detail = { value: 'group|calls', label: 'Calls', clientX: 12, clientY: 34, pointerId: 5 };
        const evaluate = at(['feed'], {}, { event: { detail } });
        expect(evaluate(onRowDrag.$if.condition)).toBeTruthy();
        const then = onRowDrag.$if.then as { $invoke: string; args: unknown[] };
        expect(then.$invoke).toBe('viewState.dragPanel');
        expect(then.args[0]).toBe('page');
        expect(evaluate(then.args[1])).toEqual({ path: '/space/s1/calls', query: {} });
        expect(evaluate(then.args[2])).toEqual({ x: 12, y: 34, pointerId: 5 });
        // Titled as its row reads.
        expect(evaluate(then.args[3])).toEqual({ title: 'Calls' });
        const none = at(['feed'], {}, { event: { detail: { ...detail, value: 'theme|x' } } });
        expect(none(onRowDrag.$if.condition)).toBeFalsy();
      });

      describe('with the page of the main view', () => {
        // `onSuccess` is a list, as the schema has it: here one `$if`.
        type Handler = {
          $invoke: string;
          args: unknown[];
          onSuccess: [{ $if: { condition: unknown; then: unknown } }];
        };
        const root = { spaceSettings: { currentSpace: { root: 'r1' } } };
        const drag = () => (treeNodeProps().onRowDrag as { $if: { then: Handler } }).$if.then;
        const after = (value: string, result: string, path: string[], params: Record<string, string>) => {
          const evaluate = at(path, params, { ...root, result, event: { detail: { value } } });
          const { condition, then } = drag().onSuccess[0].$if;
          return evaluate(condition) ? evaluate((then as { args: unknown[] }).args[0]) : undefined;
        };

        it('sends main to the Feed once the page it shows is docked', () => {
          expect(after('group|calls', 'template:page~x', ['calls'], {})).toBe('/space/s1?channel=r1');
        });

        it('sends main to the canvas when the docked page is the Feed', () => {
          expect(after('channel|r1', 'template:page~x', [], { channel: 'r1' })).toBe('/space/s1/canvas');
        });

        it('leaves main be when nothing was docked, or the page is not the one main shows', () => {
          expect(after('group|calls', '', ['calls'], {})).toBeUndefined();
          expect(after('group|calls', 'template:page~x', ['feed'], {})).toBeUndefined();
        });

        it('brings an open page forward on a press, and navigates only when there is none', () => {
          const select = (treeNodeProps().onSelect as { $if: { condition: unknown; then: unknown } }[]).find(
            (step) => (step.$if.then as { $invoke?: string }).$invoke === 'viewState.revealPanel',
          )!;
          const then = select.$if.then as Handler;
          const evaluate = at(['feed'], {}, { event: { detail: { value: 'group|calls' } } });
          // Social DNA's rows have a step of their own (a focus over the canvas): this one leaves them be.
          const pressed = (value: string) => rowAt(value)(select.$if.condition);
          expect(pressed('group|calls')).toBe(true);
          expect(pressed('dna|model|SignalType')).toBe(false);
          expect(pressed('group|dna')).toBe(false);
          expect(pressed('theme|x')).toBe(false);
          expect(then.$invoke).toBe('viewState.revealPanel');
          expect(then.args[0]).toBe('page');
          expect(evaluate(then.args[1])).toEqual({ path: '/space/s1/calls', query: {} });
          const result = (value: string) => at(['feed'], {}, { result: value });
          expect(result('')(then.onSuccess[0].$if.condition)).toBe(true);
          expect(result('template:page~x')(then.onSuccess[0].$if.condition)).toBe(false);
        });

        it('brings a docked Social DNA page forward too, and over the canvas only focuses the map', () => {
          type Step = { $if: { condition: { $: string }; then: unknown[] } };
          const step = (treeNodeProps().onSelect as Step[]).find(
            (s) => s.$if.condition.$ === "startsWith(event.detail.value, 'dna|')",
          )!;
          const row = step.$if.then[0] as { $if: { condition: unknown; then: unknown; else: Handler } };
          const detail = { event: { detail: { value: 'dna|model|SignalType' } } };
          expect(at(['canvas'], {}, detail)(row.$if.condition)).toBe(true);
          expect(JSON.stringify(row.$if.then)).toContain('navigation.setParam');
          const away = at(['feed'], {}, detail);
          expect(away(row.$if.condition)).toBe(false);
          // The same inputs a drag of the row docks it with.
          expect(row.$if.else.$invoke).toBe('viewState.revealPanel');
          expect(away(row.$if.else.args[1])).toEqual({ path: '/space/s1/dna', query: { dna: 'model|SignalType' } });
          expect(JSON.stringify(row.$if.else.onSuccess[0].$if.then)).toContain("'/dna'");
        });
      });

      it('is a panel the template declares, drawing the page at the path it is opened with', () => {
        const panel = coasys.spaceTemplate.meta?.panels?.find((p) => p.id === 'page');
        expect(panel).toBeDefined();
        expect(panel?.node).toMatchObject({
          type: '$page',
          props: { path: { $: 'panel.inputs.path' }, query: { $: 'panel.inputs.query' } },
        });
      });
    });

    /*
      Resolved by the graph's own style resolver, over a few nodes of the map, rather than only
      evaluated: rules of a shape the graph could not read once passed a check of their shape, and the
      space's template failed the moment a definition was chosen.
    */
    it('shows Social DNA on the vocabulary map: its kind and the chosen definition open, the rest dimmed', () => {
      const map = findNode(canvasPane, (n) => n.type === '$if' && JSON.stringify(n).includes('source":"vocabulary'));
      const vocab = findNode(map, (n) => n.type === 'GraphView')!;
      const props = vocab.props as { nodeStyle: unknown[]; open: unknown };
      const node = (id: string, data: Record<string, string>, kind = 'entity', type = 'SignalType') => ({
        id,
        kind,
        type,
        data,
      });
      const nodes = [
        node('signals', { bucket: 'signals' }, 'cluster', 'vocabulary'),
        node('like', { bucket: 'signals', recordId: 'like' }),
        node('rating', { bucket: 'signals', recordId: 'rating' }),
        node('like-mode', {}, 'property', 'mode'),
        node('states', { bucket: 'states' }, 'cluster', 'vocabulary'),
        node('rule', { bucket: 'policy', item: 'Members can make anything.' }, 'cluster', 'vocabulary-item'),
      ];
      const dimmed = (params: Record<string, string>) => {
        const evaluate = at(['canvas'], { ...params });
        const rules = props.nodeStyle.map((rule) =>
          rule && typeof rule === 'object' && '$' in rule ? evaluate(rule) : rule,
        );
        return nodes
          .filter((n) => (resolveStyle(n as never, rules as never) as { opacity?: number }).opacity === FOCUS_DIM)
          .map((n) => n.id);
      };
      // A class: the others dimmed, and nothing of its own.
      expect(dimmed({ dna: 'model|SignalType' })).toEqual(['states', 'rule']);
      // One of its records: its siblings as well, while what it opened into stays whole.
      expect(dimmed({ dna: 'model|SignalType|like' })).toEqual(['rating', 'states', 'rule']);
      // The policy is Social DNA too: one rule, by its words.
      expect(dimmed({ dna: 'policy|Members can make anything.' })).toEqual(['signals', 'like', 'rating', 'states']);
      // All of it, nothing dimmed.
      expect(dimmed({ dna: 'all' })).toEqual([]);

      // What the tree chose is centred: a definition, or a kind's bucket; all of it, nothing.
      const focus = (vocab.props as { focus: unknown; focusCentre: boolean }).focus;
      expect((vocab.props as { focusCentre: boolean }).focusCentre).toBe(true);
      expect(at(['canvas'], { dna: 'model|SignalType|like' })(focus)).toBe('like');
      expect(at(['canvas'], { dna: 'model|SignalType' })(focus)).toBe('we-graph://cluster/vocabulary/signals');
      expect(at(['canvas'], { dna: 'policy|Members can make anything.' })(focus)).toBe(
        'policy:Members can make anything.',
      );
      expect(at(['canvas'], { dna: 'all' })(focus)).toBe('');

      // The chosen record is opened into what it is, beside its class's bucket.
      expect(at(['canvas'], { dna: 'model|SignalType|like' })(props.open)).toEqual([
        'we-graph://cluster/vocabulary/signals',
        'like',
      ]);
      // A class of the space's own or of another app is a model on the map: centred, and opened into its records.
      const models = { recordTypes: { creatable: [{ value: 'Sighting', group: 'This space' }] } };
      expect(at(['canvas'], { dna: 'model|Sighting' }, models)(focus)).toBe('Sighting');
      expect(at(['canvas'], { dna: 'model|Sighting' }, models)(props.open)).toEqual([
        'we-graph://cluster/vocabulary/models',
        'Sighting',
      ]);
      expect(at(['canvas'], { dna: 'model|Question' }, models)(props.open)).toEqual([
        'we-graph://cluster/vocabulary/other',
        'Question',
      ]);
    });

    /*
      A definition opens in the inspector beside the view, in either mode, and lights its row there;
      on the canvas, a press on a definition or on one of its uses opens it too, while a model — a
      type, not a record — does not.
    */
    it('opens a definition in the inspector, from the tree or the map', () => {
      const map = findNode(canvasPane, (n) => n.type === '$if' && JSON.stringify(n).includes('source":"vocabulary'));
      const vocab = findNode(map, (n) => n.type === 'GraphView')!;
      // Pressing only selects: it moves the focus and opens nothing.
      const press = (vocab.props as { onNodeClick: { $if: { then: { $invoke: string } } } }).onNodeClick;
      expect(JSON.stringify(press)).not.toContain('openTemplatePanel');
      expect(press.$if.then.$invoke).toBe('navigation.setParam');
      // A double-click opens the definition, and takes the place of the map's open-or-close.
      expect((vocab.props as { behaviours: string[] }).behaviours).toContain('node-double-click');
      expect((vocab.props as { behaviours: string[] }).behaviours).not.toContain('expand-on-double-click');
      const onNodeClick = (vocab.props as { onNodeDoubleClick: { $if: { condition: unknown; then: unknown } } })
        .onNodeDoubleClick;
      expect(onNodeClick.$if.then).toEqual([
        { $invoke: 'navigation.setParam', args: ['cardType', { $: 'event.recordType' }] },
        { $invoke: 'navigation.setParam', args: ['card', { $: 'event.recordId' }] },
        // Not opened from a canvas of cards.
        { $invoke: 'navigation.setParam', args: ['cardOn', ''] },
        { $invoke: 'viewState.openTemplatePanel', args: ['inspector'] },
      ]);
      const pressed = (recordId: string, recordType: string) =>
        at(['canvas'], {}, { event: { recordId, recordType } })(onNodeClick.$if.condition);
      expect(pressed('like', 'SignalType')).toBe(true);
      expect(pressed('Recipe', '$schema')).toBe(false);

      // Read beside a page, a definition lights its own row.
      expect(at(['feed'], { card: 'like', cardType: 'SignalType' })({ $: SELECTED_EXPR })).toBe('dna|model|SignalType');
      expect(at(['feed'], { card: 't1', cardType: 'TaskBlock' })({ $: SELECTED_EXPR })).not.toContain('dna|');
      // The policy is still lit by its words on the canvas.
      expect(at(['canvas'], { dna: 'policy|Members can make anything.' })({ $: SELECTED_EXPR })).toBe(
        'dnaprop|policy|Members can make anything.',
      );
    });

    // The inspector reads a record, so only a node that stands for one opens it; the vocabulary map's
    // definitions (`$schema`) and clusters are not records.
    it('opens a card in the inspector, and not a node that is no record', () => {
      const graph = spaceCanvasGraph;
      const { onNodeClick, onNodeDoubleClick } = graph.props as {
        onNodeClick?: unknown;
        onNodeDoubleClick: { $if: { else: { $if: { condition: unknown } } } };
      };
      // A press only selects; the double-click opens.
      expect(onNodeClick).toBeUndefined();
      const opens = onNodeDoubleClick.$if.else;
      const pressed = (event: Record<string, string>) => at(['canvas'], {}, { event })(opens.$if.condition);
      expect(pressed({ recordId: 't1', recordType: 'TaskBlock' })).toBeTruthy();
      expect(pressed({ recordId: 'x', recordType: '$schema' })).toBeFalsy();
      expect(pressed({ recordId: '', recordType: '' })).toBeFalsy();
    });

    /*
      "This call" is a canvas of its own, in a graph of its own: asked for in the address (`?canvas=call`)
      and offered only while in the call. The space's nodes are where people put them, and a call that
      drew into them would have to move some. A call is never a card, on this canvas or any other.
    */
    describe('the call canvas', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- props read at any depth
      type Props = Record<string, any>;
      const feed = graph.props as Props;
      const view = () => callCanvasGraph.props as Props;
      /** Evaluated on the page of the call `callId`, whether or not this agent is in it. */
      const onFeed = (callId: string, extra: Record<string, unknown> = {}) =>
        at(['record'], { id: callId, call: callId }, { local: { spaceLandmarks: feedCanvas }, ...extra });
      const feedCanvas = [{ id: 'l1', name: 'canvas', node: 'space-canvas' }];

      it('leaves the space graph alone: nothing on it opens a call', () => {
        expect(feed.open).toBeUndefined();
        expect(feed.onNodeOpen).toBeUndefined();
        expect(feed.expansion.expanders).toBeUndefined();
        expect(JSON.stringify(feed)).not.toContain('callView');
        expect((feed.nodeActions as { id: string }[]).map((a) => a.id)).not.toContain('open-call');
        // The choice of canvas is the address's, not a local the page keeps.
        expect(JSON.stringify(canvasPane.$localState)).not.toContain('callView');
      });

      // Calls, channels and boards are places: they have pages, and are not records to arrange. A canvas
      // is a place on every canvas but the space's, where it is a card that opens.
      it('draws no call, channel or board as a card, and no canvas but on the space’s own', () => {
        // `hideWhere` is an expression now (it adds the shapes the bar switched off); with none off, it is the places.
        const hidden = (props: Props) =>
          (at(['canvas'], {})(props.seeds.options.hideWhere) as Props[]).map((h) => h['data.kind']);
        expect(hidden(view())).toEqual(['call', 'channel', 'board', 'canvas']);
        expect(hidden(madeCanvasGraph.props as Props)).toEqual(['call', 'channel', 'board', 'canvas']);
        expect(hidden(feed)).toEqual(['call', 'channel', 'board']);
        // A canvas card on the space's canvas opens that canvas, on a fresh address.
        expect(JSON.stringify(feed.onNodeDoubleClick)).toContain("event.data.kind == 'canvas'");
        expect(JSON.stringify(feed.onNodeDoubleClick)).toContain('canvas: event.recordId');
        // Any other card opens in the inspector, and never navigates: its page is the inspector's button.
        expect(JSON.stringify(feed.onNodeDoubleClick)).toContain('openTemplatePanel');
        expect(JSON.stringify((feed.onNodeDoubleClick as Props).$if.else)).not.toContain('navigation.navigate');
        // A press only selects.
        expect(feed.onNodeClick).toBeUndefined();
        expect(view().onNodeClick).toBeUndefined();
        expect((madeCanvasGraph.props as Props).onNodeClick).toBeUndefined();
      });

      // Narrowing the finds: only unaccepted cards of the shapes switched off in the address are left off.
      it('leaves off the unaccepted finds of the shapes switched off, on every canvas', () => {
        for (const props of [feed, madeCanvasGraph.props as Props, spaceCanvasGraph.props as Props]) {
          const hideWhere = props.seeds.options.hideWhere;
          const places = (at(['canvas'], {})(hideWhere) as Props[]).length;
          const off = at(['canvas'], { hideShapes: 'Question,StateOfAffair' })(hideWhere) as Props[];
          expect(off).toHaveLength(places + 1);
          expect(off.at(-1)).toEqual({ 'data.pending': true, type: { in: ['Question', 'StateOfAffair'] } });
        }
      });

      it('offers the shape filter on the bar, over the call’s own suggestions on the call’s canvas', () => {
        const json = JSON.stringify(callCanvasPane);
        expect(json).toContain("'Suggested ' + lower((appearance.brand.words.records ?? 'Records'))");
        expect(json).toContain(
          "modules.transcribe.proposalsFor[(navigation.params.call ? navigation.params.call : (modules.call.callRecordId ?? ''))]",
        );
        expect(JSON.stringify(canvasPane)).toContain('modules.transcribe.pendingProposals');
      });

      // A call's canvas is the call's page's own: the call the address names, ended or not, held or not.
      it('is drawn for the call the page names, ended or not', () => {
        const ended = at(['record'], { id: 'ended-1', call: 'ended-1' }, { modules: { call: { callRecordId: '' } } });
        expect(ended(view().seeds.options.canvas)).toBe('ended-1');
        expect(ended(view().seeds.options.members.id)).toBe('ended-1');
        // It is a pane of the call's page, and not a branch of the canvas page.
        expect(JSON.stringify(canvasPane)).not.toContain('"via":"extracted"');
        expect(JSON.stringify(callPage)).toContain('"via":"extracted"');
      });

      /*
        The fresh finds of an interpretation pass are cards nobody has placed. They are drawn on this canvas, in
        rows below the cards that are placed, rather than in the tray the space's canvas keeps, and nothing is
        written for it: the spot is decided by the view, so every peer sees the same one.
      */
      it('draws a fresh find on the canvas, below the placed cards, and not in a tray', () => {
        const { options } = view().layout as Props;
        expect(options.unplacedBelow).toBe(true);
        expect(options.unplacedLabel).toBeUndefined();
        // The space's canvas keeps its tray, unchanged.
        const space = JSON.stringify((spaceCanvasGraph.props as Props).layout);
        expect(space).not.toContain('unplacedBelow');
        // A find is styled as a suggestion until it is agreed.
        expect(JSON.stringify(view().nodeStyle)).toContain('data.pending');
      });

      describe('linking to the space canvas', () => {
        const act = (id: string) => (view().nodeActions as { id: string }[]).find((a) => a.id === id);
        const handler = (list: unknown, action: string) =>
          (list as { $if: { condition: { $: string }; then: Props } }[]).find((h) =>
            h.$if.condition.$.includes(`'${action}'`),
          )!.$if.then;
        const spaceCanvasArg = { local: { spaceLandmarks: feedCanvas } };

        it('offers Link to space canvas on a card and on a selection, and writes nothing else', () => {
          expect(act('link')).toMatchObject({ title: 'Link to space canvas' });
          expect((view().selectionActions as { id: string }[]).map((a) => a.id)).toContain('link');
          // A card still waiting to be accepted is not offered it.
          expect(act('link')).toMatchObject({ when: { 'data.pending': { exists: false } } });
          const one = handler(view().onNodeAction, 'link');
          expect(one.$invoke).toBe('weApp.content.linkToSpaceCanvas');
          const ev = (event: unknown) =>
            at(['canvas'], {}, { ...spaceCanvasArg, event, modules: { transcribe: { unconfirmedIds: [] } } });
          expect(ev({ recordId: 'r1', recordType: 'GoalBlock' })(one.args[0])).toBe('space-canvas');
          expect(ev({ recordId: 'r1', recordType: 'GoalBlock' })(one.args[1])).toEqual([
            { id: 'r1', entity: 'GoalBlock' },
          ]);
        });

        it('links a selection as it is, the write leaving out finds nobody has agreed yet', () => {
          const many = handler(view().onSelectionAction, 'link');
          expect(many.$invoke).toBe('weApp.content.linkToSpaceCanvas');
          const evaluate = at(
            ['canvas'],
            {},
            {
              ...spaceCanvasArg,
              // What the page believes about suggestions decides nothing: the write reads them itself.
              modules: { transcribe: { unconfirmedIds: ['r2'] } },
              event: {
                records: [
                  { recordId: 'r1', recordType: 'GoalBlock' },
                  { recordId: 'r2', recordType: 'Question' },
                ],
              },
            },
          );
          expect(evaluate(many.args[1])).toEqual([
            { id: 'r1', entity: 'GoalBlock' },
            { id: 'r2', entity: 'Question' },
          ]);
        });

        it('has a Link all control in the call canvas’s header, handing the write the call', () => {
          const control = findNode(
            callCanvasPane,
            (n) =>
              n.type === 'we-button' &&
              JSON.stringify((n.props as Props).ariaLabel ?? n.props)?.includes('Link all to space canvas'),
          )!;
          expect(control).toBeDefined();
          const evaluate = (p: Record<string, string>, extra: Record<string, unknown> = {}) =>
            at(['record'], p, { ...spaceCanvasArg, ...extra });
          const params = { id: 'c1', call: 'c1' };
          const { args, $invoke } = (control.props as Props).onClick;
          expect($invoke).toBe('weApp.content.linkCallToSpaceCanvas');
          // The canvas and the call — never rows, so there is no page to run out of, and never a list of kinds:
          // the store reads those itself, when it writes.
          expect(args).toHaveLength(2);
          expect(evaluate(params)(args[0])).toBe('space-canvas');
          expect(evaluate(params)(args[1])).toBe('c1');
          // Never waiting on a read: nothing it does depends on one.
          expect((control.props as Props).disabled).toBeUndefined();
          expect(JSON.stringify(view())).not.toContain('proposalsKnown');
        });

        it('gates a card or a selection link on nothing the page knows about suggestions', () => {
          for (const list of [view().onNodeAction, view().onSelectionAction]) {
            const found = (list as { $if: { condition: { $: string } } }[]).find((h) =>
              h.$if.condition.$.includes("'link'"),
            )!;
            expect(found.$if.condition.$).toBe("event.action == 'link'");
          }
        });

        it('puts the call’s own history on the call canvas’s Undo and Redo, the space’s elsewhere', () => {
          // The key the bar's Undo presses: the argument of its `history.undo`.
          const pressed = (value: unknown): { $: string } | undefined => {
            if (!value || typeof value !== 'object') return undefined;
            const record = value as Record<string, unknown>;
            if (record.$invoke === 'history.undo') return (record.args as { $: string }[])[0];
            for (const inner of Object.values(record)) {
              const found = pressed(inner);
              if (found) return found;
            }
            return undefined;
          };
          const expr = pressed(callCanvasPane);
          expect(expr).toBeTruthy();
          expect(at(['record'], { id: 'c1', call: 'c1' }, { local: { spaceLandmarks: feedCanvas } })(expr)).toBe(
            'canvas:c1',
          );
          const spaceKey = pressed(canvasPane);
          expect(spaceKey).toBeTruthy();
          expect(at(['canvas'], { canvas: 'space' }, { local: { spaceLandmarks: feedCanvas } })(spaceKey)).toBe(
            'canvas:space-canvas',
          );
        });
      });

      it('is that call’s own canvas: what it found, placed by its own placements', () => {
        const { source, options } = view().seeds;
        const opened = onFeed('call-1');
        expect(source).toBe('canvas');
        expect(opened(options.canvas)).toBe('call-1');
        expect(opened(options.members.id)).toBe('call-1');
        expect(options.members.via).toBe('extracted');
        expect(options.group).toBeUndefined();
      });

      it('drags, sweeps and joins its cards, as the Feed canvas does', () => {
        expect(view().behaviours).toEqual(
          expect.arrayContaining([
            { type: 'drag-node', options: { pin: true } },
            { type: 'connect-nodes', options: { button: 'secondary' } },
            'marquee-select',
            'select',
            'pan-zoom',
          ]),
        );
      });

      it('writes what is arranged in it against the call, and nothing against the Feed', () => {
        const moved = onFeed('call-1', { event: { cards: [{ recordId: 't1', recordType: 'TaskBlock', x: 1, y: 2 }] } });
        const canvasWritten = (props: Props) => (moved(props.onNodeDragEnd.$if.then.args[0]) as Props).canvas;
        expect(canvasWritten(view())).toBe('call-1');
        expect(canvasWritten(feed)).toBe('space-canvas');
        // Nothing is carried in or out: what a call's canvas holds is what the call found.
        expect(view().onDrop).toBeUndefined();
        expect(view().carry).toBeUndefined();
        // And deleting what is selected there goes through the contract, which the host confirms.
        expect(view().onDeleteSelection[0].$if.then.$invoke).toBe('ops.core.deleteRecords');
      });

      /*
        A press selects and a double-click looks inside; Escape puts the inspector away. The record's
        own page is the inspector's "Open the full page", and a card's toolbar has "Inspect".
      */
      describe('the inspector, and the keys that reach it', () => {
        const panels = coasysSpace.meta.panels as { id: string; node?: SchemaNode }[];
        const inspector = panels.find((p) => p.id === INSPECTOR_PANEL)!.node!;
        const graphs = [feed, view(), madeCanvasGraph.props as Props];

        it('opens nothing on a press of a card, on any canvas', () => {
          for (const props of graphs) expect(props.onNodeClick).toBeUndefined();
        });

        it('opens the inspector on a double-click, on every canvas, and navigates nowhere from one', () => {
          for (const props of graphs) {
            expect(JSON.stringify(props.onNodeDoubleClick)).toContain('viewState.openTemplatePanel');
          }
          // Only a canvas card goes anywhere: to that canvas, on the space's own.
          expect(JSON.stringify(view().onNodeDoubleClick)).not.toContain('navigation.navigate');
          expect(JSON.stringify((madeCanvasGraph.props as Props).onNodeDoubleClick)).not.toContain(
            'navigation.navigate',
          );
          expect(JSON.stringify(feed.onNodeDoubleClick)).toContain('canvas: event.recordId');
        });

        it('offers Inspect on a card, which does what the double-click does', () => {
          for (const props of graphs) {
            expect((props.nodeActions as { id: string }[]).map((a) => a.id)).toContain('inspect');
            expect(JSON.stringify(props.onNodeAction)).toContain("event.action == 'inspect'");
            expect(JSON.stringify(props.onNodeAction)).toContain('viewState.openTemplatePanel');
          }
        });

        it('puts the inspector away on Escape from the canvas, and only while one is open', () => {
          for (const props of graphs) {
            expect(props.onEscape).toEqual({
              $if: { condition: { $: 'navigation.params.card' }, then: CLOSE_INSPECTOR },
            });
          }
          expect(JSON.stringify(CLOSE_INSPECTOR)).toContain('closeTemplatePanel');
        });

        it('puts the inspector away on Escape from inside it, and on nothing else', () => {
          // On the panel's own node, around the slot: a bundle's view standing in for the kit's
          // inspector closes the same way. A press inside focuses it, so the keys reach it.
          const props = inspector.props as Props;
          expect(inspector.children?.[0]).toMatchObject({ type: '$viewSlot' });
          expect(props.tabIndex).toBe(-1);
          const onKeyDown = props.onKeyDown;
          const pressed = (key: string) => at(['canvas'], {}, { event: { key } })(onKeyDown.$if.condition);
          expect(pressed('Escape')).toBe(true);
          expect(pressed('Enter')).toBe(false);
          expect(onKeyDown.$if.then).toBe(CLOSE_INSPECTOR);
        });

        // The page of a record that the double-click used to open is reached from the inspector, with
        // the id a query value so the address encodes it.
        it("has the record's full page one press away", () => {
          const open = findNode(inspector, (n) => (n.props as Props | undefined)?.label === 'Open the full page')!;
          const onClick = (open.props as Props).onClick;
          expect(onClick.$invoke).toBe('navigation.navigate');
          expect(onClick.args[0].$).toContain("'/record/' + navigation.params.cardType");
          expect(onClick.args[1].$).toContain('query: { id: navigation.params.card }');
        });
      });

      /*
        A delete forgets the undo of the canvas the card was opened from: left behind, "undo move
        card" would move the placement of a card nobody can see. Where the card was found says nothing
        about that: a call's finds are loose on the Feed while the call's own node is filtered out.
      */
      describe('deleting from the inspector', () => {
        const panels = coasysSpace.meta.panels as { id: string; node?: SchemaNode }[];
        const inspector = panels.find((p) => p.id === INSPECTOR_PANEL)!.node!;
        // Its label says the app's word for a record ("Delete this shape" in Coasys), so found by its start.
        const button = findNode(inspector, (n) =>
          JSON.stringify((n.props as Props | undefined)?.label ?? '').includes("'Delete this '"),
        )!;
        const callOpen = 'call-1';
        const spaceKey = { history: 'canvas:space-canvas', label: 'delete' };
        const callKey = { history: 'canvas:call-1', label: 'delete' };

        /** The address after a handler runs for `event`, over what it already named. */
        const press = (handler: unknown, event: Record<string, unknown>, before: Record<string, string> = {}) => {
          const evaluate = onFeed(callOpen, { event });
          const params = { ...before };
          const run = (action: unknown): void => {
            if (Array.isArray(action)) return action.forEach(run);
            const { $if, $invoke, args } = action as Props;
            if ($if) return evaluate($if.condition) ? run($if.then) : $if.else ? run($if.else) : undefined;
            if ($invoke !== 'navigation.setParam') return;
            const [name, value] = args as [string, unknown];
            const written = typeof value === 'string' ? value : String(evaluate(value) ?? '');
            if (written) params[name] = written;
            else delete params[name];
          };
          run(handler);
          return params;
        };
        /** The key the inspector's delete runs under, with `params` in the address. The card was found in a call. */
        const underKey = (params: Record<string, string>) =>
          at([], params, { local: { card: [{ extractedFrom: { id: 'call-1' } }], spaceLandmarks: feedCanvas } })(
            (button.props as Props).onClick.args[1],
          );
        const card = (recordId: string) => ({ recordId, recordType: 'TaskBlock', kind: 'entity', data: {} });

        it('uses the call canvas for a card opened from the call’s frame', () => {
          expect(underKey(press(view().onNodeDoubleClick, card('t1')))).toEqual(callKey);
          const review = { ...card('t1'), action: 'review' };
          expect(underKey(press(view().onNodeAction, review))).toEqual(callKey);
        });

        // Its call hidden or filtered out, a find sits loose on the Feed and is arranged there.
        it('uses the space canvas for a card opened from the Feed, a call’s find included', () => {
          const fromFrame = press(view().onNodeDoubleClick, card('t1'));
          expect(underKey(press(feed.onNodeDoubleClick, card('t1'), fromFrame))).toEqual(spaceKey);
          const review = { ...card('t1'), action: 'review' };
          expect(underKey(press(feed.onNodeAction, review, fromFrame))).toEqual(spaceKey);
          expect(underKey(press(feed.onNodeDoubleClick, card('by-hand')))).toEqual(spaceKey);
        });

        // On a canvas somebody made, the card's delete is that canvas's, not the space's.
        it('uses a made canvas for a card opened from it', () => {
          const made = madeCanvasGraph.props as Props;
          const evaluate = at(
            ['canvas'],
            { canvas: 'k1' },
            { local: { spaceLandmarks: feedCanvas }, modules: { call: { callRecordId: '' } }, event: card('t1') },
          );
          const run = (action: unknown): Record<string, string> => {
            const params: Record<string, string> = {};
            const walk = (a: unknown): void => {
              if (Array.isArray(a)) return a.forEach(walk);
              const { $if, $invoke, args } = a as Props;
              if ($if) return evaluate($if.condition) ? walk($if.then) : $if.else ? walk($if.else) : undefined;
              if ($invoke !== 'navigation.setParam') return;
              const [name, value] = args as [string, unknown];
              params[name] = typeof value === 'string' ? value : String(evaluate(value) ?? '');
            };
            walk(action);
            return params;
          };
          const key = at([], run(made.onNodeDoubleClick), { local: { card: [{}], spaceLandmarks: feedCanvas } })(
            (button.props as Props).onClick.args[1],
          );
          expect(key).toEqual({ history: 'canvas:k1', label: 'delete' });
        });

        // A connection's other end, or a row of a page: opened with no canvas, after one that had one.
        it('does not carry a canvas over to a card opened some other way', () => {
          const fromFrame = press(view().onNodeDoubleClick, card('t1'));
          const elsewhere = press(openRecord("'t2'", 'TaskBlock'), {}, fromFrame);
          expect(elsewhere.card).toBe('t2');
          expect(underKey(elsewhere)).toEqual(spaceKey);
        });

        // Out to a connection's other end and back again is a new way in, though the card is the same.
        it('forgets the canvas once the inspector has moved on, even back to the same card', () => {
          const fromFrame = press(view().onNodeDoubleClick, card('t1'));
          const away = press(openRecord("'t2'", 'TaskBlock'), {}, fromFrame);
          const back = press(openRecord("'t1'", 'TaskBlock'), {}, away);
          expect(back.card).toBe('t1');
          expect(underKey(back)).toEqual(spaceKey);
        });
      });

      // Nothing found in a call is placed until somebody places it, and `styleCards` refuses a card with
      // no placement.
      it.each([
        ['the call canvas', () => view(), 'call-1'],
        ['the space canvas', () => feed, 'space-canvas'],
      ])('saves a size given to a card nobody has placed, on %s', (_name, drawn, canvas) => {
        const { then } = drawn().onNodeResize.$if;
        expect(then.$invoke).toBe('ops.core.placeCard');
        const written = onFeed('call-1', {
          event: { recordId: 't1', recordType: 'TaskBlock', x: 5, y: 6, width: 300, height: 200 },
        })(then.args[0]);
        expect(written).toEqual({
          canvas,
          node: 't1',
          nodeType: 'TaskBlock',
          fields: { width: 300, height: 200, x: 5, y: 6 },
        });
      });
    });

    /*
      Pressing a node of the map only opened the inspector, so the map stayed lit for whatever the tree
      had chosen and the tree lit nothing new. It moves the focus now, as the tree does, and the tree
      opens its rows around what is lit.
    */
    it('moves the focus to what is pressed on the map, and opens the tree around it', () => {
      const map = findNode(canvasPane, (n) => n.type === '$if' && JSON.stringify(n).includes('source":"vocabulary'));
      const vocab = findNode(map, (n) => n.type === 'GraphView')!;
      const press = (vocab.props as { onNodeClick: { $if: { condition: unknown; then: { args: unknown[] } } } })
        .onNodeClick.$if;
      const focusOf = (event: Record<string, unknown>) => {
        const evaluate = at(['canvas'], { dna: 'model|TaskState' }, { event });
        return evaluate(press.condition) ? [press.then.args[0], evaluate(press.then.args[1])] : null;
      };
      expect(focusOf({ type: 'vocabulary', kind: 'cluster', data: { bucket: 'signals' } })).toEqual([
        'dna',
        'model|SignalType',
      ]);
      expect(focusOf({ type: 'SignalType', recordId: 'like', data: { bucket: 'signals' } })).toEqual([
        'dna',
        'model|SignalType|like',
      ]);
      expect(focusOf({ type: '$schema', data: { bucket: 'other', entity: 'Question' } })).toEqual([
        'dna',
        'model|Question',
      ]);
      expect(focusOf({ type: '$schema', data: { bucket: 'models', entity: 'TaskBlock' } })).toEqual([
        'dna',
        'model|TaskBlock',
      ]);
      expect(focusOf({ type: 'vocabulary-item', data: { bucket: 'policy', item: 'A rule.' } })).toEqual([
        'dna',
        'policy|A rule.',
      ]);
      // What a definition is used for leaves the focus where it was.
      expect(focusOf({ type: 'TaskBlock', recordId: 't1', data: {} })).toBeNull();

      // A bundle's row is open only when it is among the open rows: a class in focus holds nothing open.
      const bundle = findNode(
        treeSection,
        (n) =>
          JSON.stringify((n.props as { value?: unknown } | undefined)?.value) === '{"$":"\'bundle|\' + bundle.id"}',
      )!;
      const open = (openRows: string[], params: Record<string, string>) =>
        at(['canvas'], params, { local: { openRows }, bundle: { id: 'b1' } })((bundle.props as { open: unknown }).open);
      expect(open(['bundle|b1'], {})).toBe(true);
      expect(open([], { dna: 'model|SignalType|like' })).toBe(false);
    });

    /*
      The tree is short until somebody opens it: one list of open rows, empty at the start, and every fold
      in the tree (the space's own row, a card, a group, a call, a bundle, a class) is open only when its
      value is on that list. There was a second list, rows open unless closed, which made it long.
    */
    it('starts with every row closed, and a row opens by its value being in the one list', () => {
      const state = (treeSection.$localState ?? {}) as Record<string, { initial: unknown; persist?: string }>;
      expect(Object.keys(state)).toEqual(['openRows']);
      expect(state.openRows.initial).toEqual([]);
      expect(state.openRows.persist).toBe('coasys.tree.open');
      expect(JSON.stringify(treeSection)).not.toContain('closedRows');

      const folds: Array<{ open: unknown; onOpenChange: unknown }> = [];
      const collect = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(collect);
        const props = (node as { props?: Record<string, unknown> }).props;
        if (props && 'onOpenChange' in props) folds.push(props as never);
        Object.values(node).forEach(collect);
      };
      collect(treeSection);
      expect(folds.length).toBeGreaterThan(5);
      for (const fold of folds) {
        expect(JSON.stringify(fold.open)).toContain('in local.openRows');
        expect(JSON.stringify(fold.onOpenChange)).toContain('"$toggleLocalIn":"openRows"');
      }

      const root = look(treeSection, (n) => (n.props as { value?: unknown } | undefined)?.value === KNOWLEDGE_ROOT)!;
      const rootOpen = (openRows: string[]) =>
        at(['canvas'], {}, { local: { openRows } })((root.props as { open: unknown }).open);
      expect(rootOpen([])).toBe(false);
      expect(rootOpen([KNOWLEDGE_ROOT])).toBe(true);
      // Toggling is the one operation: the same list, the row's value.
      expect((root.props as { onOpenChange: unknown }).onOpenChange).toEqual({
        $toggleLocalIn: 'openRows',
        value: KNOWLEDGE_ROOT,
      });

      const call = look(treeSection, (n) =>
        JSON.stringify((n.props as { open?: unknown } | undefined)?.open ?? '').includes("'call|' + call.id"),
      )!;
      const callOpen = (openRows: string[]) =>
        at(['canvas'], {}, { local: { openRows }, call: { id: 'call-1' } })((call.props as { open: unknown }).open);
      expect(callOpen([])).toBe(false);
      expect(callOpen(['call|call-1'])).toBe(true);
    });

    /*
      One list of classes, under Record types: the space's own and other apps', another app's carrying
      its namespace. WE's built-in classes are not in the tree; the space's settings lead to them.
    */
    it('lists Social DNA as one group of classes, Record types, with no lens to switch', () => {
      const evaluate = at(
        [],
        {},
        {
          recordTypes: {
            creatable: [
              { value: 'Sighting', label: 'Sighting', icon: 'binoculars', group: 'This space' },
              { value: 'TaskBlock', label: 'Task', icon: 'check', group: 'Built in' },
            ],
            declared: [{ name: 'Question', source: 'foreign', plumbing: false, targetClass: 'conv://Question' }],
            displays: {},
          },
        },
      );
      type Cls = { id: string; label: string };
      const groups = evaluate({ $: CLASS_GROUPS }) as {
        key: string;
        label: string;
        classes: Cls[];
        rows: Cls[];
      }[];
      expect(groups.map((g) => [g.key, g.label])).toEqual([['models', 'Shape types']]);
      // The space's own record type first, then another app's class, which says its namespace; a built-in
      // block is not one of them.
      expect(groups[0].rows.map((c) => [c.id, (c as Cls & { namespace?: string }).namespace ?? ''])).toEqual([
        ['Sighting', ''],
        ['Question', 'conv://'],
      ]);
      const tree = JSON.stringify(treeSection);
      expect(tree).not.toContain('dnaLens');
      expect(tree).not.toContain('dnakind|signal');
      expect(tree).not.toContain('group.sub');
      // A class opens on the Social DNA map from its row under the bundle that brings it.
      expect(tree).toContain("'dna|model|' + shape");
    });

    /*
      The sidebar is three sections, each its own tree under a quiet heading: Knowledge, the Space with
      the Feed, Calls and the views placed there, and Social DNA, which holds one row for each bundle and
      for this space. A bundle's Shapes, Flows and Views are headings over their rows, never rows to
      press. What only a builder needs — WE's vocabulary classes and the policy — is in the settings.
    */
    type Node = { type?: string; slot?: string; props?: Record<string, unknown>; children?: Node[] };
    // `findNode`, said in the shape of a tree row: its callback and its result are read as `Node`.
    const look = (root: unknown, match: (node: Node) => boolean) =>
      findNode(root, match as (node: { type?: string; props?: unknown }) => boolean) as Node | undefined;
    const sections = () => {
      const column = (treeSection.children as Node[])[3];
      return (column.children as Node[]).map((s) => ({
        title: String(((s.children![0].children as Node[])[1].children as unknown as string[])[0]),
        tree: s.children![1],
      }));
    };
    const labelOf = (row: Node) =>
      (
        (row.children?.[0].children as Node[]).flatMap((c) =>
          c.type === 'div' ? (c.children as Node[]) : [c],
        ) as Node[]
      ).find((c) => c.type === 'we-text')?.children?.[0];
    /** The "This space" row of Social DNA: the one the space's own shapes, flows and views sit under. */
    const thisSpaceRow = () => bundleRows()[1];
    /** Social DNA's rows under its All row: the bundles, then "This space". */
    function bundleRows() {
      return (sections()[2].tree.children as Node[]).slice(1);
    }

    it('has four sections: Knowledge, the Space, Social DNA and Look, with no Views section', () => {
      const found = sections();
      expect(found.map((s) => s.title)).toEqual(['Knowledge', 'Space', 'Social DNA', 'Look']);
      expect(JSON.stringify(treeSection)).not.toContain('"Views","graph"');
      const [knowledge, space] = found.map((s) => s.tree.children as Node[]);
      const dna = bundleRows();
      // The space's own row says it is the root.
      expect(JSON.stringify(knowledge[0])).toContain('"root"');
      // The All row is first: every bundle's graph at once.
      expect(found[2].tree.children![0].props?.value).toBe('bundle|all');
      // The space's own canvas row first, then one row for each canvas somebody made.
      expect(knowledge).toHaveLength(2);
      expect(knowledge[0].props?.value).toBe('knowledge|root');
      expect(knowledge[1].type).toBe('$each');
      expect(JSON.stringify(knowledge[1])).toContain("'canvas|' + madeCanvas.id");
      // The Feed and Calls come first and fixed; the placed views follow them.
      expect(space.slice(0, 2).map((row) => row.props?.value)).toEqual([
        { $: "'channel|' + spaceSettings.currentSpace.root" },
        'group|calls',
      ]);
      expect(space.slice(0, 2).map(labelOf)).toEqual(['Feed', 'Calls']);
      expect(space).toHaveLength(3);
      expect(JSON.stringify(space[2])).toContain('spaceSettings.currentSpace.placedViews');
      // One bundle row for each bundle the space has, then the space's own.
      expect(dna[0].type).toBe('$each');
      expect((dna[0].props?.items as { $: string }).$).toContain('weApp.bundles.installed');
      // Always there: its headings hold the + for the space's first shape, flow or view.
      expect(labelOf(dna[1])).toEqual({ $: "'This space'" });
      // People is the strip above the tree, opening the people page, not a row with a row per member.
      expect(findNode(treeSection, (n) => (n.props as { value?: unknown })?.value === 'group|people')).toBeFalsy();
      expect(JSON.stringify(treeSection)).toContain("navigation.spacePath + '/people'");
      // The policy and WE's vocabulary classes are not in the tree; they are in the settings.
      const whole = JSON.stringify(treeSection);
      for (const gone of ['dnakind|policy', 'dnaprop|policy|', 'Built in', 'dnagroup|we'])
        expect(whole, gone).not.toContain(gone);
    });

    it("has a Look section: the templates and the themes, each with the pickers' edit action", () => {
      const rows = sections()[3].tree.children as Node[];
      expect(rows.map((r) => (r.type === '$each' ? r.props?.as : labelOf(r)))).toEqual([
        'Templates',
        'template',
        'Themes',
        'theme',
      ]);
      expect(JSON.stringify(rows[1])).toContain('shell.enterTemplateEditing');
      expect(JSON.stringify(rows[1])).toContain('Edit this template');
      expect(JSON.stringify(rows[3])).toContain('shell.enterThemeEditing');
      expect(JSON.stringify(rows[3])).toContain('Edit this theme');
      // Pressing a row wears it, as in the rail's pickers.
      expect(JSON.stringify(treeSection)).toContain("startsWith(event.detail.value, 'template|')");
    });

    /*
      A card can hold two placements on the canvas (two people placing it before either synced, or one
      for another breakpoint). Knowledge is read from placements, so each would be a row: the same record
      twice in the same place.
    */
    /** Knowledge as drawn: each row's value, hint and dimness, nested, from the template itself, for this data. */
    const knowledgeRows = (
      placements: unknown[],
      links: unknown[],
      filed: unknown[] = [],
      displays: Record<string, unknown> = {},
    ) => {
      type Row = { value: string; label: unknown; dim: boolean; hint?: unknown; rows: Row[] };
      const evaluate = (source: string, roots: Record<string, unknown>) =>
        evaluateExpression(parseExpression(source), {
          root: (name) => ({ bound: name in roots, value: roots[name] }),
          call: (name, args) =>
            listFunctions()
              .find((f) => f.name === name)
              ?.impl(args, { context: {}, stores: {} }),
        });
      const local = {
        knowledgePlacements: placements,
        knowledgeFiled: filed,
        knowledgeLinks: links,
      };
      const recordTypes = { displays };
      const text = (prop: unknown, scope: Record<string, unknown>) =>
        prop && typeof prop === 'object' && '$' in prop ? evaluate((prop as { $: string }).$, scope) : prop;
      const draw = (node: Node, scope: Record<string, unknown>): Row[] => {
        if (node.type === '$each') {
          const items = text(node.props!.items, scope) as unknown[];
          return items.flatMap((item) =>
            (node.children ?? []).flatMap((c) => draw(c, { ...scope, [node.props!.as as string]: item })),
          );
        }
        if (node.type !== 'we-tree-item') return [];
        const caption = (node.children![0].children as Node[]).find((c) => c.type === 'we-text')!;
        return [
          {
            value: text(node.props!.value, scope) as string,
            label: text(node.props!.label, scope),
            dim: caption.props?.color === 'text-faint',
            hint: node.props!.title,
            rows: (node.children ?? []).slice(1).flatMap((c) => draw(c, scope)),
          },
        ];
      };
      const knowledge = look(sections()[0].tree.children![0], (n) => n.type === '$each' && n.props?.as === 'forest')!;
      return draw(knowledge, { local, recordTypes, spaceSettings: {} });
    };
    /** A row and what is under it, as lines: indentation by depth, `~` for a dim reference. */
    const outline = (rows: Array<{ label: unknown; dim: boolean; rows: unknown[] }>, depth = 0): string[] =>
      rows.flatMap((r) => [
        `${'  '.repeat(depth)}${r.dim ? '~' : ''}${r.label}`,
        ...outline(r.rows as typeof rows, depth + 1),
      ]);
    const placed = (...ids: string[]) =>
      ids.map((id) => ({ id: `p-${id}`, node: { id, kind: 'task', title: id }, nodeType: 'Task' }));
    // A link from the parent to the child, as it is drawn and as interpretation writes it.
    const connect = (id: string, source: string, target: string, at: number, relationshipTypeId = '') => ({
      id,
      source,
      target,
      relationshipTypeId,
      createdAt: new Date(Date.UTC(2026, 0, at)).toISOString(),
    });

    /*
      What a pass reads out of a call is filed in the space (children of its root collection) and
      nobody has placed it, so the placements alone left the tree under the root empty after a call.
      A filed record is a row as the query returns it: the record, with its class as `__subjectClass`.
    */
    const filedRows = (...ids: string[]) => ids.map((id) => ({ id, kind: 'task', title: id, __subjectClass: 'Task' }));

    it('shows the records filed in the space, placed or not, as a tree under the root', () => {
      const rows = knowledgeRows(
        [],
        [connect('l1', 'goal', 'a', 1), connect('l2', 'a', 'b', 2)],
        filedRows('goal', 'a', 'b'),
      );
      expect(outline(rows)).toEqual(['goal', '  a', '    b']);
      expect(rows[0].value).toBe('item|Task|goal');
    });

    it('names a record by the property its kind’s display gives as the title', () => {
      const asked = [{ id: 'q', kind: 'question', question: 'Should we rebuild sync?', __subjectClass: 'Question' }];
      const rows = knowledgeRows([], [connect('l1', 'q', 'a', 1)], [...asked, ...filedRows('a')], {
        Question: { title: 'question', label: 'Question' },
      });
      expect(outline(rows)).toEqual(['Should we rebuild sync?', '  a']);
    });

    it('shows a record once when it is both filed in the space and placed on its canvas', () => {
      const rows = knowledgeRows(placed('goal', 'a'), [connect('l1', 'goal', 'a', 1)], filedRows('goal', 'a', 'b'));
      expect(outline(rows)).toEqual(['goal', '  a']);
    });

    it('leaves a call, a channel or a canvas filed in the space out of the tree', () => {
      const filed = [
        ...filedRows('goal', 'a'),
        { id: 'c1', kind: 'call', title: 'A call', __subjectClass: 'CollectionBlock' },
        { id: 'c2', kind: 'canvas', title: 'A canvas', __subjectClass: 'CollectionBlock' },
      ];
      const rows = knowledgeRows([], [connect('l1', 'goal', 'a', 1), connect('l2', 'c1', 'a', 2)], filed);
      expect(outline(rows)).toEqual(['goal', '  a']);
    });

    it('shows a card once in Knowledge however many placements it holds', () => {
      const doubled = [...placed('goal', 'a'), ...placed('goal', 'a')];
      const rows = knowledgeRows(doubled, [connect('l1', 'goal', 'a', 1), connect('l2', 'goal', 'a', 2)]);
      expect(outline(rows)).toEqual(['goal', '  a']);
    });

    /*
      One tree. The oldest link of a card is its place; its other links show as dim reference rows under
      the other card, and pressing one goes to the card as its real row does.
    */
    it('shows a card connected to several cards under the oldest link, and as a dim reference under the rest', () => {
      const rows = knowledgeRows(placed('goal', 'other', 'a'), [
        connect('l2', 'other', 'a', 2),
        connect('l1', 'goal', 'a', 1),
      ]);
      expect(outline(rows)).toEqual(['goal', '  a', 'other', '  ~a']);
      const reference = rows[1].rows[0];
      expect(reference.value).toBe('item|Task|a|other');
      expect(reference.hint).toBe('Also here. Its own place is elsewhere in the tree.');
      expect(rows[0].rows[0].value).toBe('item|Task|a');
      expect(rows[0].rows[0].dim).toBe(false);
      // A press on the reference opens the card, with the same address a real row gives.
      const page = evaluateExpression(parseExpression(ROW_PAGE), {
        root: (name) => ({
          bound: true,
          value: name === 'event' ? { detail: { value: reference.value } } : { spacePath: '/space/s1' },
        }),
        call: (name, args) =>
          listFunctions()
            .find((f) => f.name === name)
            ?.impl(args, { context: {}, stores: {} }),
      });
      expect(page).toEqual({ path: '/space/s1/canvas', query: { card: 'a', cardType: 'Task' } });
    });

    it('keeps a card where it is when a newer link is drawn, and moves it when its own link is deleted', () => {
      const cards = placed('goal', 'other', 'third', 'a');
      const first = connect('l1', 'goal', 'a', 1);
      const second = connect('l2', 'other', 'a', 2);
      const third = connect('l3', 'third', 'a', 3);
      expect(outline(knowledgeRows(cards, [first, second]))).toEqual(['goal', '  a', 'other', '  ~a']);
      expect(outline(knowledgeRows(cards, [first, second, third]))).toEqual([
        'goal',
        '  a',
        'other',
        '  ~a',
        'third',
        '  ~a',
      ]);
      expect(outline(knowledgeRows(cards, [second, third]))).toEqual(['other', '  a', 'third', '  ~a']);
    });

    it('hangs a chain below the nesting limit flat under its last nested row, dropping nothing', () => {
      const ids = Array.from({ length: 12 }, (_, i) => `n${i}`);
      const chain = ids.slice(1).map((id, i) => connect(`l${i}`, ids[i], id, i + 1));
      const rows = knowledgeRows(placed(...ids), chain);
      const lines = outline(rows);
      expect(lines.map((l) => l.trim())).toEqual(ids);
      // Nested while it can be, then one flat level.
      expect(lines[lines.length - 1]).toBe(`${'  '.repeat(7)}n11`);
      expect(lines[lines.length - 2]).toBe(`${'  '.repeat(7)}n10`);
    });

    it('leaves out a card with no plain link, a typed link, and a link that would loop', () => {
      const rows = knowledgeRows(placed('goal', 'a', 'alone', 'typed', 'x', 'y'), [
        connect('l1', 'goal', 'a', 1),
        connect('l2', 'goal', 'typed', 2, 'blocks'),
        connect('l3', 'y', 'x', 3),
        connect('l4', 'x', 'y', 4),
      ]);
      expect(outline(rows)).toEqual(['goal', '  a', 'y', '  x', '    ~y']);
    });

    /*
      Shapes, Flows and Views under a bundle are section headers, not items: marked `heading` so the tree
      never lights them, gives them no pointer and keeps them out of keyboard travel.
    */
    it('draws Shapes, Flows and Views as headings, never as rows to press', () => {
      const thisSpace = thisSpaceRow();
      const [bundleEach] = bundleRows();
      const inBundle = (bundleEach.children![0].children as Node[]).map((c) =>
        c.type === '$if' ? (c.props?.then as Node) : c,
      );
      const headings = [
        ...inBundle,
        ...(thisSpace.children as Node[]).map((c) => (c.type === '$if' ? (c.props?.then as Node) : c)),
      ].filter((c) => c.type === 'we-tree-item' && c.props?.heading === true);
      // A bundle's row has the Views it brings, since the project-management bundle brings five.
      expect(headings.map((h) => saidInCoasys(labelOf(h)))).toEqual([
        'Shape types',
        'Flows',
        'Views',
        'Shape types',
        'Flows',
        'Views',
      ]);
      for (const heading of headings) {
        expect(heading.slot).toBe('children');
        expect(heading.props?.expandable).toBeUndefined();
      }
      // A bundle's headings have nothing to press; "This space"'s carry a + each (see below).
      for (const heading of headings.slice(0, 3)) expect(JSON.stringify(heading)).not.toContain('onClick');
      // Each heading's value names its bundle, so two bundles' headings are never one row.
      expect(headings.every((h) => String((h.props?.value as { $: string }).$).startsWith("'bundlepart|' + "))).toBe(
        true,
      );
    });

    it('has the views under "This space", after its Shapes and Flows, each pressed to show it in its part', () => {
      const thisSpace = thisSpaceRow();
      expect(JSON.stringify(thisSpace.props?.value)).toContain("'bundle|' + 'space'");
      const kids = thisSpace.children as Node[];
      const order = kids.map((c) =>
        c.type === '$if'
          ? saidInCoasys(labelOf(c.props?.then as Node))
          : c.type === 'we-tree-item'
            ? saidInCoasys(labelOf(c))
            : c.type === '$each'
              ? 'rows'
              : (c.type ?? '?'),
      );
      // Heading and rows, twice, then the Views heading and its list.
      expect(order.slice(1)).toEqual(['Shape types', 'rows', 'Flows', 'rows', 'Views', 'undefined']);
      const list = kids[kids.length - 1];
      expect(JSON.stringify(list)).toContain("'view|' + entry.slot.id + '|' + entry.option.id");
      expect(JSON.stringify(list)).toContain('Edit this view');
      expect(JSON.stringify(list)).not.toContain('Unpin from space');
      // Every view of every slot is listed there, and the row counts them; it always opens.
      expect(JSON.stringify(thisSpace)).toContain('count(flat(spaceSettings.viewSlots');
      expect(thisSpace.props?.expandable).toBe(true);
    });

    it('lists a bundle\'s plan views under its row and keeps them out of "This space"', () => {
      const evaluate = (source: string, roots: Record<string, unknown>) =>
        evaluateExpression(parseExpression(source), {
          root: (name) => ({ bound: name in roots, value: roots[name] }),
          call: (name, args) =>
            listFunctions()
              .find((f) => f.name === name)
              ?.impl(args, { context: {}, stores: {} }),
        });
      const brought = ['project-management--board', 'project-management--goals'];
      const option = (id: string) => ({ id, name: id });
      const slot = (id: string, ...ids: string[]) => ({ id, options: ids.map(option) });
      const roots = {
        spaceSettings: {
          viewSlots: [slot('canvas', brought[0], 'my-map'), slot('plan', ...brought, 'my-map')],
        },
        weApp: { bundles: { installed: [{ id: 'project-management', views: brought }] } },
        bundle: { id: 'project-management', views: brought },
      };
      const pairs = (node: Node) =>
        (
          evaluate((node.props!.items as { $: string }).$, roots) as Array<{
            slot: { id: string };
            option: { id: string };
          }>
        ).map((e) => `${e.slot.id}|${e.option.id}`);
      const isList = (n: Node) => n.type === '$each' && n.props?.as === 'entry';
      const [bundleEach] = bundleRows();
      const inBundle = look(bundleEach, isList)!;
      const inSpace = look(thisSpaceRow(), isList)!;
      // Under its bundle: the views the bundle brought, in its own slot.
      expect(pairs(inBundle)).toEqual(['plan|project-management--board', 'plan|project-management--goals']);
      // Under "This space": the space's own view in each slot, and none the bundle brought.
      expect(pairs(inSpace)).toEqual(['canvas|my-map', 'plan|my-map']);
    });

    it('lists the pages for one record under their shape in Social DNA, to be found and edited, not opened', () => {
      const evaluate = (source: string, roots: Record<string, unknown>) =>
        evaluateExpression(parseExpression(source), {
          root: (name) => ({ bound: name in roots, value: roots[name] }),
          call: (name, args) =>
            listFunctions()
              .find((f) => f.name === name)
              ?.impl(args, { context: {}, stores: {} }),
        });
      const brought = ['pm--goals', 'pm--goal', 'pm--backlog', 'pm--board', 'pm--item'];
      const option = (id: string, entity?: string) => ({ id, name: id, ...(entity ? { entity } : {}) });
      const roots = {
        spaceSettings: {
          viewSlots: [
            { id: 'plan', options: ['pm--goals', 'pm--backlog', 'pm--board'].map((id) => option(id)) },
            {
              id: 'inspector',
              options: [],
              recordOptions: [option('pm--goal', 'StateOfAffair'), option('pm--item', 'WorkItem')],
            },
          ],
        },
        weApp: { bundles: { installed: [{ id: 'pm', views: brought }] } },
        bundle: { id: 'pm', views: brought },
      };
      const ids = (node: Node, extra: Record<string, unknown> = {}) =>
        (
          evaluate((node.props!.items as { $: string }).$, { ...roots, ...extra }) as Array<{ option: { id: string } }>
        ).map((e) => e.option.id);
      // After the All row: the bundles' rows.
      const [, bundleEach] = sections()[2].tree.children as Node[];
      const top = look(bundleEach, (n) => n.type === '$each' && n.props?.as === 'entry')!;
      // The lists are the bundle's views; the pages for one record are not among them, and need no parent.
      expect(ids(top)).toEqual(['pm--goals', 'pm--backlog', 'pm--board']);
      // Each page is a row under the row of its shape, in the same list the shape rows are in.
      const pages = look(bundleEach, (n) => n.type === '$each' && n.props?.as === 'page')!;
      expect(ids(pages, { shape: 'StateOfAffair' })).toEqual(['pm--goal']);
      expect(ids(pages, { shape: 'WorkItem' })).toEqual(['pm--item']);
      expect(ids(pages, { shape: 'Note' })).toEqual([]);
      // Its row is its own: not opened (`page|`, which no press acts on), and edited by its pencil.
      expect(JSON.stringify(pages)).toContain("'page|' + page.slot.id + '|' + page.option.id");
      expect(JSON.stringify(pages)).toContain('Edit this view');
      expect(JSON.stringify(pages)).not.toContain('view-');
    });

    it("names a bundle's views plainly, and the space's own by their part", () => {
      const [bundleEach] = bundleRows();
      const isList = (n: Node) => n.type === '$each' && n.props?.as === 'entry';
      const labels = (root: unknown) => {
        const found: string[] = [];
        const visit = (node: unknown): void => {
          if (Array.isArray(node)) return node.forEach(visit);
          if (!node || typeof node !== 'object') return;
          const label = (node as { props?: { label?: { $?: string } } }).props?.label;
          if (label?.$?.includes('entry.option.name')) found.push(label.$);
          Object.values(node).forEach(visit);
        };
        visit(root);
        return [...new Set(found)];
      };
      // Under the bundle's row: "Goals", not "Goals · Plan" — every view there is in the one part.
      expect(labels(look(bundleEach, isList))).toEqual(['entry.option.name']);
      // Under "This space": a view of any part, so the part is said.
      expect(labels(look(thisSpaceRow(), isList))).toEqual(["entry.option.name + ' · ' + entry.slot.label"]);
    });

    it('puts a + on each of "This space"\'s headings, and no action on its row or on a page row', () => {
      const [, space] = sections().map((s) => s.tree.children as Node[]);
      const thisSpace = thisSpaceRow();
      // An action is a tooltip round a button, inside an `$if` where it is not always there.
      const tips = (row: Node) =>
        (row.children?.[0].children as Node[])
          .map((c) => (c.type === '$if' ? (c.props?.then as Node) : c))
          .flatMap((c) => (c.type === 'we-tooltip' ? [saidInCoasys(c.props?.content)] : []));
      expect(tips(space[0])).toEqual([]);
      expect(tips(space[1])).toEqual([]);
      expect(tips(thisSpace)).toEqual([]);
      const headings = (thisSpace.children as Node[]).filter(
        (c) => c.type === 'we-tree-item' && c.props?.heading === true,
      );
      expect(headings.map(tips)).toEqual([['New shape type'], ['New flow'], ['Make a view']]);
      const [shape, flow, view] = headings.map((h) => JSON.stringify(h));
      expect(shape).toContain('shell.openRecordTypeEditor');
      expect(flow).toContain("'?new=1'");
      expect(flow).toContain('workflows.workflowsAvailable && spaceSettings.canAdministerCurrentSpace');
      // Only whoever runs the space, and where there is an editor, and a part to make it for.
      expect(view).toContain('shell && count(spaceSettings.viewSlots) > 0 && spaceSettings.canAdministerCurrentSpace');
    });

    /*
      The Space list: the views placed under the Feed and Calls, from the space's stored list, ordered.
      Admins drag into and within it; anyone else gets plain rows.
    */
    describe('the Space list', () => {
      const list = () => (sections()[1].tree.children as Node[])[2];
      const slots = [
        { id: 'canvas', label: 'Canvas', options: [{ id: 'map', name: 'Map', icon: 'map-trifold' }] },
        {
          id: 'calls',
          label: 'Calls',
          options: [
            { id: 'grid', name: 'Grid', icon: 'squares-four' },
            { id: 'list', name: 'List', icon: 'list' },
          ],
        },
      ];
      const read = (placedViews: string[] | undefined, expression: unknown) =>
        at([], {}, { spaceSettings: { currentSpace: { id: 's1', placedViews }, viewSlots: slots } })(expression);
      const placedExpression = () => (look(list(), (n) => n.type === '$each')!.props as { items: unknown }).items;

      it('is built from the stored list, in its order, leaving out a view that is gone', () => {
        const names = (placed: string[] | undefined) =>
          (read(placed, placedExpression()) as { option: { name: string } }[]).map((e) => e.option.name);
        expect(names(['calls|list', 'canvas|map', 'calls|grid'])).toEqual(['List', 'Map', 'Grid']);
        expect(names(['calls|list', 'calls|gone', 'nowhere|x'])).toEqual(['List']);
        expect(names(undefined)).toEqual([]);
      });

      it('gives an admin a sortable of the shared group, and everyone else plain rows', () => {
        const gate = list().props as { condition: { $: string }; then: Node; else: Node };
        expect(gate.condition.$).toBe('spaceSettings.canAdministerCurrentSpace');
        expect(gate.then.type).toBe('we-sortable');
        expect(gate.then.props).toMatchObject({ zone: 'placed', group: 'views', locked: false });
        expect(gate.else.type).toBe('$each');
        expect(JSON.stringify(gate.else)).not.toContain('data-we-id');
        expect(JSON.stringify(gate.else)).not.toContain('data-we-handle');
      });

      it("has each row carry its pair as the id and a grab area, so a press elsewhere is still the tree's", () => {
        const sortable = list().props?.then as Node;
        const item = look(sortable, (n) => n.type === 'div' && 'data-we-id' in (n.props ?? {}))!;
        expect(item.props?.['data-we-id']).toEqual({ $: "entry.slot.id + '|' + entry.option.id" });
        expect(item.props?.tabindex).toBe(-1);
        const row = item.children![0];
        expect(row.props?.value).toEqual({ $: "'placed|' + entry.slot.id + '|' + entry.option.id" });
        expect(look(row, (n) => n.type === 'div' && 'data-we-handle' in (n.props ?? {}))).toBeDefined();
      });

      it('places a view dropped from Social DNA at the drop, and moves one dragged within the list', () => {
        const evaluate = (detail: Record<string, unknown>, expression: unknown) =>
          at([], {}, { spaceSettings: { currentSpace: { id: 's1' } }, event: { detail } })(expression);
        // Dragged within the list, or into it from Social DNA: one operation, the index the drop gave.
        const within = (list().props?.then as Node).props?.onMoved as { $invoke: string; args: unknown[] };
        expect(within.$invoke).toBe('ops.core.placeView');
        expect(evaluate({ id: 'calls|grid', index: 1 }, within.args[0])).toEqual({
          space: 's1',
          view: 'calls|grid',
          index: 1,
        });
        // The lists under Social DNA refuse drops, and place only what lands in the Space list.
        const dna = bundleRows();
        const sources = [dna[0], dna[1]].flatMap((row) =>
          look(row, (n) => n.type === 'we-sortable') ? [look(row, (n) => n.type === 'we-sortable')!] : [],
        );
        expect(sources.length).toBeGreaterThan(0);
        for (const source of sources) {
          expect(source.props).toMatchObject({ group: 'views', locked: true });
          expect(source.slot).toBe('children');
          const moved = source.props?.onMoved as { $if: { condition: { $: string }; then: { $invoke: string } } };
          expect(moved.$if.condition.$).toBe("event.detail.to == 'placed'");
          expect(moved.$if.then.$invoke).toBe('ops.core.placeView');
        }
      });

      it('has an unpin action (a pin, not an X) on a placed row, for an admin only, and none under Social DNA', () => {
        const row = look(list().props?.then, (n) => n.type === 'we-tree-item')!;
        const remove = look(row, (n) => n.type === 'we-tooltip' && n.props?.content === 'Unpin from space')!;
        expect(remove).toBeDefined();
        const button = look(remove, (n) => n.type === 'we-button')!;
        expect(JSON.stringify(button)).toContain('push-pin-slash');
        expect(JSON.stringify(button)).not.toContain('"name":"x"');
        expect((button.props?.onClick as { $invoke: string }).$invoke).toBe('ops.core.removePlacedView');
        const gated = look(row, (n) => n.type === '$if' && n.props?.then === remove)!;
        expect((gated.props?.condition as { $: string }).$).toBe('spaceSettings.canAdministerCurrentSpace');
        const dna = JSON.stringify(sections()[2].tree);
        expect(dna).not.toContain('Unpin from space');
        expect(dna).not.toContain('ops.core.removePlacedView');
      });

      it('lights the placed row alone: it and the view’s row under Social DNA carry different values', () => {
        const lit = (placedViews: string[]) =>
          at(
            ['canvas'],
            { 'view-canvas': 'map' },
            { spaceSettings: { currentSpace: { id: 's1', placedViews }, viewSlots: slots } },
          )({ $: SELECTED_EXPR });
        expect(lit(['canvas|map'])).toBe('placed|canvas|map');
        // Not placed, it is its row under Views that is lit.
        expect(lit(['calls|list'])).toBe('view|canvas|map');
        expect(lit([])).toBe('view|canvas|map');
      });

      it('takes a press on a placed row as it takes one under Social DNA', () => {
        expect(JSON.stringify(sections()[1].tree)).toContain("startsWith(event.detail.value, 'placed|')");
      });
    });

    describe('the bar names the view chosen for a part', () => {
      const named = (slot: string, params: Record<string, string>, chosen?: string) =>
        at([slot], params, {
          spaceSettings: {
            currentSpace: { id: 's1' },
            viewSlots: [
              {
                id: slot,
                label: slot,
                chosen,
                options: [
                  { id: 'grid', name: 'Grid' },
                  { id: 'list', name: 'List' },
                ],
              },
            ],
          },
        })({ $: slotTitle(slot, "'Own title'") });

      it('says the name of the view in the address', () => {
        expect(named('calls', { 'view-calls': 'list' })).toBe('List');
      });

      it('says the name of the view the community chose, and the address wins over it', () => {
        expect(named('calls', {}, 'grid')).toBe('Grid');
        expect(named('calls', { 'view-calls': 'list' }, 'grid')).toBe('List');
      });

      it('keeps the page own name while no view is chosen', () => {
        expect(named('calls', {})).toBe('Own title');
      });

      it('shows the icon of the view on screen, and the page own icon while none is chosen', () => {
        const icon = (params: Record<string, string>, chosen?: string) =>
          at(['plan'], params, {
            spaceSettings: {
              currentSpace: { id: 's1' },
              viewSlots: [
                {
                  id: 'plan',
                  label: 'Plan',
                  chosen,
                  options: [
                    { id: 'goals', name: 'Goals', icon: 'target' },
                    { id: 'board', name: 'Board', icon: 'columns' },
                  ],
                },
              ],
            },
          })({ $: slotIcon('plan', "'own'") });
        expect(icon({ 'view-plan': 'goals' })).toBe('target');
        expect(icon({}, 'board')).toBe('columns');
        expect(icon({ 'view-plan': 'goals' }, 'board')).toBe('target');
        expect(icon({})).toBe('own');
      });

      it('is read by the Calls page bar', () => {
        const calls = spaceRoutes.find((route) => route.path === '/calls')!;
        expect(JSON.stringify(calls.children?.[0])).toContain('view-calls');
      });
    });

    describe('the flows bar while a new flow is written', () => {
      const title = (local: Record<string, unknown>, params: Record<string, string> = {}) =>
        at(['workflows'], params, { local })({ $: NEW_FLOW_TITLE });

      it('says New flow while the dialog is open or the address asks for one', () => {
        expect(title({ workflowEdit: null, newWorkflowOpen: true })).toBe('New flow');
        expect(title({ workflowEdit: null, newWorkflowOpen: false }, { new: '1' })).toBe('New flow');
      });

      it('leaves the page its own title when no flow is being made', () => {
        expect(title({ workflowEdit: null, newWorkflowOpen: false })).toBe('');
      });

      it('is what the flows route bar says first', () => {
        const flows = spaceRoutes.find((route) => route.path === '/workflows')!;
        expect(JSON.stringify(flows.children?.[0])).toContain(NEW_FLOW_TITLE);
      });
    });

    describe('a shape page', () => {
      const page = () => spaceRoutes.find((route) => route.path === '/dna')!;

      it('has a New button for a shape the space can make, through the record form every list uses', () => {
        const text = JSON.stringify(page());
        expect(text).toContain("'New ' + (");
        expect(text).toContain('"type":"RecordForm"');
        for (const name of Object.keys(ADD_LOCALS)) expect(Object.keys(page().$localState ?? {})).toContain(name);
      });

      it('draws its heading icon as the sidebar row does, from the shape display', () => {
        expect(CLASS_ICON).toContain('recordTypes.displays[');
        expect(JSON.stringify(treeSection)).toContain("recordTypes.displays[shape].icon ?? 'cube'");
      });
    });

    // The flow shown is in the address, so the page and the tree read the same one.
    it("lights a flow's row on its page, with one of its records open too", () => {
      const lit = (params: Record<string, string>) => at(['workflows'], params)({ $: SELECTED_EXPR });
      expect(lit({ flow: 'review' })).toBe('workflow|review');
      expect(lit({ flow: 'review', card: 'r1' })).toBe('workflow|review');
    });

    /*
      A flow opened from the flows page has to be seen lit, not chosen inside a closed row: a chosen
      flow holds the rows above it open. Active flows open holds nothing else open — it is its own row.
    */
    it('lights a flow chosen under its bundle, and opens a bundle only as the open rows say', () => {
      const flowRow = look(
        treeSection,
        (n) => JSON.stringify((n.props as { value?: unknown } | undefined)?.value) === '{"$":"\'workflow|\' + flow"}',
      )!;
      expect(flowRow).toBeDefined();
      expect(flowRow.slot).toBe('children');
      const lit = (params: Record<string, string>) => at(['workflows'], params)({ $: SELECTED_EXPR });
      expect(lit({ flow: 'review' })).toBe('workflow|review');
      // A bundle is open as the person left it: choosing a flow holds nothing open.
      const bundle = findNode(
        treeSection,
        (n) =>
          JSON.stringify((n.props as { value?: unknown } | undefined)?.value) === '{"$":"\'bundle|\' + bundle.id"}',
      )!;
      const open = (openRows: string[]) =>
        at(
          ['workflows'],
          { flow: 'review' },
          { local: { openRows }, bundle: { id: 'b1' } },
        )((bundle.props as { open: unknown }).open);
      expect(open([])).toBe(false);
      expect(open(['bundle|b1'])).toBe(true);
    });

    /** The graph on the Social DNA page, and a reading of the seed's lists over stand-in contracts. */
    const dnaGraphNode = () =>
      findNode(
        spaceRoutes.find((route) => route.path === '/dna'),
        (n) => n.type === 'GraphView',
      )!.props as {
        seeds: { source: string; options: Record<string, unknown> };
        layout: { type: string; options: { bands: { id: string }[]; anchor: string } };
        onNodeClick: unknown[];
      };
    const dnaStores = (canEdit: boolean) => ({
      workflows: {
        workflowsAvailable: true,
        list: [
          { name: 'task-states', label: 'Task states', entities: ['TaskBlock'] },
          { name: 'delivery', label: 'Delivery', entities: ['ActionItem'] },
          { name: 'old', label: 'Old', entities: [], archived: true },
        ],
      },
      vocabulary: { taskFlow: 'task-states' },
      // Two bundles: Project management brings the shape and flow of tasks; Coasys, a person and delivery.
      weApp: {
        bundles: {
          installed: [
            { id: 'pm', name: 'Project management', shapes: ['ActionItem'], flows: ['task-states'] },
            { id: 'coasys', name: 'Coasys', shapes: ['Person'], flows: ['delivery'] },
          ],
        },
      },
      recordTypes: {
        spaceDefined: [{ id: 'shape-1', name: 'ActionItem', icon: 'check', version: 2 }],
        creatable: [
          { value: 'ActionItem', label: 'Action item' },
          { value: 'Person', label: 'Person', icon: 'user' },
        ],
        declared: [
          { name: 'ActionItem', source: 'space', plumbing: false },
          { name: 'SignalType', source: 'core', plumbing: true },
          { name: 'Invoice', source: 'foreign', plumbing: false },
          { name: 'Bookkeeping', source: 'foreign', plumbing: true },
        ],
      },
      appearance: {
        brand: coasysBrand,
        currentSwitcherId: 'mine',
        switcherGroups: [
          { label: 'Built-in', items: [] },
          { label: 'Space templates', items: [{ id: 'mine', name: 'Mine', renders: ['ActionItem'] }] },
          { label: 'My templates', items: [] },
        ],
      },
      spaceSettings: { currentSpace: { defaultTemplateId: 'mine' }, canAdministerCurrentSpace: canEdit },
    });

    it('draws Social DNA on its page as one graph, in bands of flows, models and templates', () => {
      const graph = dnaGraphNode();
      expect(graph.seeds.source).toBe('social-dna');
      expect(graph.layout.type).toBe('bands');
      expect(graph.layout.options.bands.map((b) => b.id)).toEqual(['flows', 'models', 'templates']);
      expect(graph.layout.options.anchor).toBe('models');

      const read = (canEdit: boolean, key: string) =>
        at(['dna'], { dna: 'all' }, dnaStores(canEdit))(graph.seeds.options[key]);
      // An archived flow is left out, and only the task-state flow says which field its moves write.
      expect(read(true, 'flows')).toMatchObject([
        { name: 'task-states', entities: ['TaskBlock'], field: 'status' },
        { name: 'delivery', entities: ['ActionItem'], field: '' },
      ]);
      // The space's models, then other apps' and the bundles' — each once. WE's classes are not listed: the seed
      // draws one only where something links to it.
      expect((read(true, 'models') as { name: string }[]).map((m) => m.name)).toEqual([
        'ActionItem',
        'Invoice',
        'Person',
      ]);
      expect(read(true, 'templates')).toMatchObject([{ id: 'mine', renders: ['ActionItem'] }]);
      // Somebody who may not write a flow is not offered a card that makes one.
      expect(read(true, 'add')).toEqual({ flows: 'New flow', models: 'New shape type' });
      expect(read(false, 'add')).toEqual({ models: 'New shape type' });
    });

    describe('the bundle whose graph is drawn', () => {
      it('lights the bundle row on screen, All where the address names none', () => {
        const lit = (params: Record<string, string>) => at(['dna'], params)({ $: SELECTED_EXPR });
        expect(lit({ dna: 'all' })).toBe('bundle|all');
        expect(lit({ dna: 'all', bundle: 'pm' })).toBe('bundle|pm');
        expect(lit({ dna: 'all', bundle: 'space' })).toBe('bundle|space');
        // A shape's own page lights the shape.
        expect(lit({ dna: 'model|Person', bundle: 'pm' })).toBe('dna|model|Person');
      });

      const graph = () => dnaGraphNode();
      /** The names the seed is given for one choice of bundle (`?bundle=`; none is All). */
      const drawn = (bundle?: string) => {
        const read = (key: string) =>
          at(['dna'], { dna: 'all', ...(bundle ? { bundle } : {}) }, dnaStores(true))(graph().seeds.options[key]);
        const names = (key: string) => (read(key) as { id?: string; name: string }[]).map((e) => e.id ?? e.name);
        return { flows: names('flows'), models: names('models'), templates: names('templates'), read };
      };

      it('draws only the bundle chosen: its shapes and its flows', () => {
        expect(drawn('pm')).toMatchObject({ flows: ['task-states'], models: ['ActionItem'], templates: [] });
        expect(drawn('coasys')).toMatchObject({ flows: ['delivery'], models: ['Person'], templates: [] });
      });

      it('draws what no bundle brought as "This space"', () => {
        expect(drawn('space')).toMatchObject({ flows: [], models: ['Invoice'], templates: ['mine'] });
      });

      it('draws every bundle together, each card saying its bundle, when none is chosen or All is', () => {
        for (const all of [drawn(), drawn('all')]) {
          expect(all.flows).toEqual(['task-states', 'delivery']);
          expect(all.models).toEqual(['ActionItem', 'Invoice', 'Person']);
          expect(all.templates).toEqual(['mine']);
        }
        expect(drawn().read('flows')).toMatchObject([{ bundle: 'Project management' }, { bundle: 'Coasys' }]);
        expect(drawn().read('models')).toMatchObject([
          { name: 'ActionItem', bundle: 'Project management' },
          { name: 'Invoice', bundle: 'This space' },
          { name: 'Person', bundle: 'Coasys' },
        ]);
        // One bundle's graph does not name the bundle on each card.
        expect(drawn('pm').read('models')).toMatchObject([{ bundle: '' }]);
      });

      it("offers a new shape or flow only where the space's own is drawn", () => {
        expect(drawn('pm').read('add')).toEqual({});
        expect(drawn('space').read('add')).toEqual({ flows: 'New flow', models: 'New shape type' });
        expect(drawn().read('add')).toEqual({ flows: 'New flow', models: 'New shape type' });
      });

      it('draws a line between bundles heavier, and says so in the key', () => {
        const props = graph() as unknown as { edgeStyle: { when: Record<string, unknown>; style: unknown }[] };
        expect(props.edgeStyle.at(-1)).toEqual({ when: { 'data.across': true }, style: { width: 4 } });
      });
    });

    it('lists every field of a model in its editor, saying what each relation refers to', () => {
      const panel = spaceRoutes.find((route) => route.path === '/dna');
      const each = (items: string) =>
        findNode(panel, (n) => (n.props as { items?: { $?: string } } | undefined)?.items?.$ === items)!;
      const stores = {
        recordTypes: {
          declared: [
            {
              name: 'ActionItem',
              source: 'space',
              fields: { title: {}, due: {} },
              relations: {
                owner: { target: 'Person', many: false },
                topics: { target: 'Topic', many: true },
                about: { target: '', many: false },
              },
            },
          ],
        },
        local: { picked: 'dna-model|ActionItem' },
      };
      const base = "keys(find(recordTypes.declared, { name: split(local.picked, '|')[1], source: 'space' })";
      const read = (value: unknown, field = '') => at(['dna'], { dna: 'all' }, { ...stores, field })(value as never);
      expect(read({ $: `${base}.fields)` })).toEqual(['due', 'title']);
      expect(read({ $: `${base}.relations)` })).toEqual(['about', 'owner', 'topics']);
      expect(each(`${base}.fields)`)).toBeDefined();
      const found = findNode(each(`${base}.relations)`), (n) => n.type === 'we-badge') as { children: unknown[] };
      const badge = found.children[0];
      expect(['about', 'owner', 'topics'].map((field) => read(badge, field))).toEqual([
        '→ anything',
        '→ Person',
        '[Topic]',
      ]);
    });

    it('draws the graph once the lists it is framed around have been read', () => {
      const gate = findNode(
        spaceRoutes.find((route) => route.path === '/dna'),
        (n) => n.type === '$if' && (n.props as { then?: { type?: string } }).then?.type === 'GraphView',
      )!.props as { condition: unknown };
      const status = (answered: boolean) => ({ state: answered ? 'ready' : 'loading' });
      const drawn = (entitiesAnswered: boolean, listAnswered: boolean) =>
        at(
          ['dna'],
          { dna: 'all' },
          {
            recordTypes: { declaredStatus: status(entitiesAnswered) },
            workflows: { listStatus: status(listAnswered) },
          },
        )(gate.condition as never);
      expect(drawn(false, true)).toBe(false);
      expect(drawn(true, false)).toBe(false);
      expect(drawn(true, true)).toBe(true);
    });

    it('opens the editor of what is pressed on the graph, and makes a new one from a band', () => {
      /** What a press does: the actions whose condition holds, and what is picked afterwards. */
      const press = (type: string, name: string) => {
        const evaluate = at(['dna'], { dna: 'all' }, { event: { type, data: { name } }, local: { picked: 'was' } });
        const done: unknown[] = [];
        for (const action of dnaGraphNode().onNodeClick as Record<string, never>[]) {
          const step = action as {
            $if?: { condition: unknown; then: { $invoke?: string; $setLocal?: string } };
            value?: unknown;
          };
          if (!step.$if) done.push(['picked', evaluate(step.value)]);
          else if (evaluate(step.$if.condition)) done.push(step.$if.then.$invoke ?? step.$if.then.$setLocal);
        }
        return done;
      };
      expect(press('dna-model', 'ActionItem')).toEqual([['picked', 'dna-model|ActionItem']]);
      expect(press('dna-template', 'mine')).toEqual([['picked', 'dna-template|mine']]);
      // A draft half written on another flow is dropped, and the page's flow becomes the one pressed.
      expect(press('dna-flow', 'delivery')).toEqual(['workflowEdit', 'flow', ['picked', 'dna-flow|delivery']]);
      expect(press('dna-add', 'models')).toEqual(['shell.openRecordTypeEditor', ['picked', 'was']]);
      // The draft opens the panel by itself, so cancelling it leaves no empty one behind.
      expect(press('dna-add', 'flows')).toEqual(['newWorkflowOpen', ['picked', 'was']]);
    });

    it('edits a model, a flow and AI hints from the graph', () => {
      const page = JSON.stringify(spaceRoutes.find((route) => route.path === '/dna'));
      // The model dialogs are the host's, mounted once as chrome; a flow's editor is on the page.
      for (const action of [
        'shell.openRecordTypeEditor',
        'shell.openRecordTypeHints',
        'shell.deleteRecordType',
        'workflows.save',
        'workflows.remove',
        'appearance.switchTemplate',
      ]) {
        expect(page, action).toContain(`"${action}"`);
      }
      // The page calls them flows, as the tree does.
      expect(page).not.toContain('Workflows');
    });

    it('lists Record types even with nothing in them', () => {
      const evaluate = at([], {}, { recordTypes: { creatable: [], declared: [], displays: {} } });
      const groups = evaluate({ $: CLASS_GROUPS }) as { label: string; classes: unknown[] }[];
      expect(groups.map((g) => [g.label, g.classes.length])).toEqual([['Shape types', 0]]);
    });

    it('shows a record type by its label, not its class name', () => {
      const evaluate = at(
        [],
        {},
        {
          recordTypes: {
            creatable: [],
            declared: [{ name: 'Question', source: 'foreign', plumbing: false, targetClass: 'conv://Question' }],
            displays: { Question: { label: 'Open question' } },
          },
        },
      );
      const [group] = evaluate({ $: CLASS_GROUPS }) as { rows: { id: string; label: string }[] }[];
      expect(group.rows.map((c) => [c.id, c.label])).toEqual([['Question', 'Open question']]);
    });

    /*
      Every group row opens a page in Page mode, and Social DNA's used to open the space's settings
      instead: an edit surface off to the side, for somebody who only wanted to look. It is a page of
      its own now — the vocabulary map the canvas draws — lit in the tree as the canvas's focus is.
    */
    it('shows Social DNA as a page of its own in Page mode, never the settings', () => {
      // Only the + beside it (below) goes to the settings: no row does.
      expect(JSON.stringify(treeSection).match(/"shell\.openSpaceSettings","args":\["vocabulary"/g)).toHaveLength(1);
      expect(spaceRoutes.map((route) => route.path)).toContain('/dna');
      // The graph of every bundle lights the All row.
      expect(at(['dna'], { dna: 'all' })({ $: SELECTED_EXPR })).toBe('bundle|all');
      expect(at(['dna'], { dna: 'model|SignalType' })({ $: SELECTED_EXPR })).toBe('dna|model|SignalType');
      expect(at(['dna'], { dna: 'model|SignalType|like' })({ $: SELECTED_EXPR })).toBe('dna|model|SignalType');
      expect(at(['dna'], { dna: 'policy' })({ $: SELECTED_EXPR })).toBe('dnakind|policy');
      // Anywhere else in Page mode, a leftover focus lights nothing.
      expect(at(['people'], { dna: 'model|SignalType' })({ $: SELECTED_EXPR })).toBe('group|people');
    });

    // The + beside Social DNA opened the marketplace once the library was added; it is the space's
    // settings, at the vocabulary section, again.
    it('opens the space settings at the vocabulary from the + beside Social DNA', () => {
      const plus = findNode(
        treeSection,
        (n) => (n.props as { label?: string } | undefined)?.label === 'Edit Social DNA',
      );
      expect((plus?.props as { onClick?: unknown }).onClick).toEqual({
        $invoke: 'shell.openSpaceSettings',
        args: ['vocabulary'],
      });
      expect(JSON.stringify(treeSection)).not.toContain('"marketplace"');
    });

    it("offers an edit button on Social DNA only for the community's own record types", () => {
      // The map of all definitions had "Edit in settings", which only opened the vocabulary tab.
      expect(editDna.props?.else).toBeUndefined();
      expect(JSON.stringify(editDna)).not.toContain('openSpaceSettings');
      expect(JSON.stringify(editDna.props?.then)).toContain('shell.openRecordTypeEditor');
    });

    /*
      Bookmarks from before a class was a model: `signal`, `signal|like`, `class|Question`. Each lands
      on the class it meant, a record id kept; a kind nobody knows lands on the whole.
    */
    it('lands an old ?dna= value on the class it meant, or on all', () => {
      const focus = (dna: string) => at(['dna'], { dna })({ $: DNA_AT });
      expect(focus('signal')).toBe('model|SignalType');
      expect(focus('signal|like')).toBe('model|SignalType|like');
      expect(focus('connection')).toBe('model|RelationshipType');
      expect(focus('relationship')).toBe('model|RelationshipType');
      expect(focus('taskstate|done')).toBe('model|TaskState|done');
      expect(focus('involvement')).toBe('model|InvolvementType');
      expect(focus('topic')).toBe('model|Topic');
      expect(focus('class|Question')).toBe('model|Question');
      expect(focus('class|Question|q1')).toBe('model|Question|q1');
      expect(focus('nonsense|x')).toBe('all');
      expect(focus('model|SignalType|like')).toBe('model|SignalType|like');
      expect(focus('policy|Anyone may post')).toBe('policy|Anyone may post');
      expect(at(['dna'], {})({ $: DNA_AT })).toBe('all');
      expect(at(['dna'], { dna: 'signal' })({ $: SELECTED_EXPR })).toBe('dna|model|SignalType');
    });

    it("reads a class's records on its page, from the store's list or a query", () => {
      const page = spaceRoutes.find((route) => route.path === '/dna')!;
      // A class's page reads the store's list where one is named — Task states in the community's
      // order, one a slug — and queries the class otherwise.
      const query = (page.$queries as Record<string, { when: unknown }>).classRows;
      const data = {
        spaceStore: { spacePath: '/space/s1' },
        vocabulary: {
          taskStates: [
            { id: 'b', name: 'Doing' },
            { id: 'a', name: 'Done' },
          ],
        },
        local: { classRows: [{ id: 'q1', body: 'Why?' }] },
      };
      expect(at(['dna'], { dna: 'model|TaskState' }, data)({ $: CLASS_ROWS })).toEqual(data.vocabulary.taskStates);
      expect(at(['dna'], { dna: 'model|TaskState' }, data)(query.when)).toBe(false);
      expect(at(['dna'], { dna: 'model|Question' }, data)({ $: CLASS_ROWS })).toEqual(data.local.classRows);
      expect(at(['dna'], { dna: 'model|Question' }, data)(query.when)).toBe(true);
      expect(at(['dna'], { dna: 'all' }, data)(query.when)).toBe(false);
      // The record chosen is outlined.
      const card = findNode(page, (n) => n.type === 'Card' && JSON.stringify(n.props).includes('row.id'))!;
      const border = (card.props as { border: unknown }).border;
      expect(at(['dna'], { dna: 'model|Question|q1' }, { row: { id: 'q1' } })(border)).toBe('1px solid accent');
      expect(at(['dna'], { dna: 'model|Question|q1' }, { row: { id: 'q2' } })(border)).toBe('1px solid transparent');
    });

    /*
      WE's own vocabulary (signal types, connection types, topics) is read whole, by name, as it was
      before classes were models; any other class reads its newest hundred. A class page whose read is
      limited says "100+" when the limit is hit, and a record beyond the first page still has its crumb.
    */
    it("reads WE's vocabulary by name with no limit, and any other class newest first, a hundred", () => {
      const page = spaceRoutes.find((route) => route.path === '/dna')!;
      const queries = page.$queries as Record<string, Record<string, unknown>>;
      const data = { local: { vocabRows: [{ id: 'a' }], classRows: [{ id: 'q1' }] } };
      for (const cls of ['SignalType', 'RelationshipType', 'Topic']) {
        const evaluate = at(['dna'], { dna: `model|${cls}` }, data);
        expect(evaluate(queries.vocabRows.when)).toBe(true);
        expect(evaluate(queries.classRows.when)).toBe(false);
        expect(evaluate({ $: CLASS_ROWS })).toEqual(data.local.vocabRows);
      }
      expect(queries.vocabRows.order).toEqual({ name: 'asc' });
      expect(queries.vocabRows).not.toHaveProperty('limit');
      expect(queries.classRows).toMatchObject({ order: { createdAt: 'desc' }, limit: 100 });
      expect(at(['dna'], { dna: 'model|Question' }, data)(queries.vocabRows.when)).toBe(false);
      expect(at(['dna'], { dna: 'model|TaskState' }, data)(queries.vocabRows.when)).toBe(false);
    });

    it('says 100+ in the heading when a limited read is full, and still names a record beyond it', () => {
      const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, name: `Q${i}` }));
      const count = (n: number, dna = 'model|Question') =>
        at(['dna'], { dna }, { local: { classRows: rows(n), vocabRows: rows(n) } })({ $: CLASS_ROWS_COUNT });
      expect(count(100)).toBe('100+');
      expect(count(40)).toBe(40);
      expect(count(150, 'model|Topic')).toBe(150);

      const crumb = dnaCrumbs()[2].label as { $: string };
      const data = (record: unknown[]) => ({
        recordStore: { displays: { Question: { title: 'name', label: 'Question' } } },
        local: { classRows: rows(100), classRecord: record },
      });
      const at500 = { dna: 'model|Question|q500' };
      expect(at(['dna'], at500, data([{ id: 'q500', name: 'Far' }]))(crumb)).toBe('Far');
      expect(at(['dna'], at500, data([]))(crumb)).toBe('Shape');
      expect(at(['dna'], { dna: 'model|Question|q3' }, data([]))(crumb)).toBe('Q3');
      const query = (spaceRoutes.find((route) => route.path === '/dna')!.$queries as Record<string, { when: unknown }>)
        .classRecord;
      expect(at(['dna'], at500, data([]))(query.when)).toBe(true);
      expect(at(['dna'], { dna: 'model|Question' }, data([]))(query.when)).toBe(false);
    });

    /*
      Every bar says where the view is as a trail: Calls › the call, People › a person, Social DNA ›
      Signal types › Like — each step but the last a way back to it, in the mode it was in.
    */
    describe('the bar’s trail', () => {
      const bar = (node: SchemaNode) =>
        findNode(node, (n) => !!(n.props as { minHeight?: string } | undefined)?.minHeight?.includes('56px'))!;
      type Step = { label: unknown; to?: unknown };
      const whereTo = (handler: unknown, evaluate: (p: unknown) => unknown): unknown => {
        if (Array.isArray(handler)) return whereTo(handler[handler.length - 1], evaluate);
        const h = handler as {
          $if?: { condition: unknown; then: unknown; else: unknown };
          $invoke?: string;
          args?: unknown[];
        };
        if (h.$if) return whereTo(evaluate(h.$if.condition) ? h.$if.then : h.$if.else, evaluate);
        const [first, second] = (h.args ?? []).map((arg) =>
          arg && typeof arg === 'object' && '$' in arg ? evaluate(arg) : arg,
        );
        if (h.$invoke === 'navigation.setParam') return `?${first}=${second}`;
        const query = (second as { query?: Record<string, string> } | undefined)?.query;
        return query ? `${first}?${new URLSearchParams(query)}` : first;
      };
      const trail = (node: unknown, evaluate: (p: unknown) => unknown, to?: unknown): Step[] => {
        if (!node || typeof node !== 'object') return [];
        const n = node as SchemaNode;
        const props = (n.props ?? {}) as Record<string, unknown>;
        if (n.type === '$if') return trail(evaluate(props.condition) ? props.then : props.else, evaluate, to);
        if (n.type === 'we-button')
          return (n.children ?? []).flatMap((c) => trail(c, evaluate, whereTo(props.onClick, evaluate)));
        if (n.type === 'we-text' && props.variant === 'heading-sm') {
          const label = n.children![0];
          return [{ label: typeof label === 'object' ? evaluate(label) : label, ...(to ? { to } : {}) }];
        }
        return (n.children ?? []).flatMap((c) => trail(c, evaluate, to));
      };
      const trailAt = (node: SchemaNode, path: string[], params: Record<string, string>, extra = {}) =>
        trail(bar(node), at(path, params, { layoutStore: { collapsedLanes: [] }, ...extra }));
      const route = (path: string) => spaceRoutes.find((r) => r.path === path)! as SchemaNode;
      const dnaData = {
        local: { vocabRows: [{ id: 'like', name: 'Like' }] },
        recordStore: { displays: { SignalType: { label: 'Signal type', title: 'name' } } },
        spaceStore: { spacePath: '/space/s1', taskStates: [], involvementTypes: [], policy: { sentences: [] } },
      };

      it('goes back up from a call, a person, a workflow and a channel', () => {
        expect(
          trailAt(callPage, ['record'], { kind: 'call', id: 'c1' }, { local: { callRecord: [{ title: 'Standup' }] } }),
        ).toEqual([{ label: 'Calls', to: '/space/s1/calls' }, { label: 'Standup' }]);
        expect(trailAt(route('/person'), ['person'], { did: 'did:ada' }, { person: { name: 'Ada' } })).toEqual([
          { label: 'People', to: '/space/s1/people' },
          { label: 'Ada' },
        ]);
        const review = { name: 'review', label: 'Review' };
        expect(
          trailAt(route('/workflows'), ['workflows'], { flow: 'review' }, { workflows: { details: { review } } }),
          // Back to every flow type: the address names none, so the page does not give back the last one.
          // A flow is not under a list: the sidebar lists the flows.
        ).toEqual([{ label: 'Review' }]);
        expect(trailAt(route('/workflows'), ['workflows'], {})).toEqual([{ label: 'Flows' }]);
        // A record of the flow has the page to itself: the flow's name goes back to the flow.
        const records = [{ record: 'r1', title: 'Ship v2.4' }];
        expect(
          trailAt(
            route('/workflows'),
            ['workflows'],
            { flow: 'review', card: 'r1' },
            { workflows: { details: { review: { ...review, records } } } },
          ),
        ).toEqual([{ label: 'Review', to: '?card=' }, { label: 'Ship v2.4' }]);
        expect(trailAt(route('/calls'), ['calls'], {})).toEqual([{ label: 'Calls' }]);
      });

      // A definition is not under Social DNA: the sidebar lists them. One of its records goes back to it.
      it('goes back from a record to its class, on its page or the canvas', () => {
        expect(trailAt(route('/dna'), ['dna'], { dna: 'model|SignalType' }, dnaData)).toEqual([
          { label: 'Signal types' },
        ]);
        expect(trailAt(route('/dna'), ['dna'], { dna: 'model|SignalType|like' }, dnaData)).toEqual([
          { label: 'Signal types', to: '/space/s1/dna?dna=model%7CSignalType' },
          { label: 'Like' },
        ]);
        expect(trailAt(route('/dna'), ['dna'], { dna: 'policy|A rule.' }, dnaData)).toEqual([
          { label: 'Policy', to: '/space/s1/dna?dna=policy' },
          { label: 'A rule.' },
        ]);
        expect(trailAt(route('/dna'), ['dna'], { dna: 'all' }, dnaData)).toEqual([{ label: 'Social DNA' }]);
        // On the canvas the same steps, which stay on it.
        expect(trailAt(canvasPane, ['canvas'], { dna: 'model|SignalType|like' }, dnaData)).toEqual([
          { label: 'Signal types', to: '?dna=model|SignalType' },
          { label: 'Like' },
        ]);
        expect(trailAt(canvasPane, ['canvas'], {})).toEqual([{ label: 'Space canvas' }]);
      });

      // Which canvas is open is always said: the space's with its root badge, a made one by its title, a call's as a path.
      describe('on the canvas page', () => {
        const space = { currentSpace: { name: 'Team' } };
        const badge = (params: Record<string, string>, local: Record<string, unknown> = {}) => {
          const evaluate = at(['canvas'], params, { spaceSettings: space, local });
          return evaluate(
            (
              findNode(
                canvasPane,
                (n) => n.type === '$if' && (n.props as { then?: SchemaNode }).then?.type === 'we-badge',
              )!.props as { condition: unknown }
            ).condition,
          );
        };

        it('says Space canvas, with a root badge, on the space’s own', () => {
          expect(trailAt(canvasPane, ['canvas'], { canvas: 'space' }, { spaceSettings: space })).toEqual([
            { label: 'Space canvas' },
          ]);
          expect(badge({})).toBe(true);
          expect(badge({ canvas: 'space' })).toBe(true);
        });

        it('names a made canvas by its title, with no badge', () => {
          const local = { madeCanvases: [{ id: 'k1', title: 'Launch plan' }] };
          expect(trailAt(canvasPane, ['canvas'], { canvas: 'k1' }, { spaceSettings: space, local })).toEqual([
            { label: 'Launch plan' },
          ]);
          expect(badge({ canvas: 'k1' }, local)).toBe(false);
        });

        // A call's canvas is a pane of the call's page now: it has no address of its own on the canvas page.
        it('has no call canvas of its own to name', () => {
          expect(JSON.stringify(canvasPane)).not.toContain('canvasCall');
          expect(JSON.stringify(canvasPane)).not.toContain("== 'call'");
        });
      });
    });

    /*
      The lane on the right holds the inspector and the space's settings in one place, as tabs, both
      closed until opened, and folds while neither is.
    */
    it("finds the inspector's view by the shape of the record, among the views that suit a panel", () => {
      const panels = (coasys.spaceTemplate.meta as { panels: { id: string; node?: Node }[] }).panels;
      const slots = panels.flatMap((panel) =>
        panel.node ? [findNode(panel.node, (n) => n.type === '$viewSlot')].filter((n): n is Node => !!n) : [],
      );
      const byShape = slots.filter((n) => (n.props as { byShape?: boolean }).byShape);
      expect(byShape.map((n) => (n.props as { id: string }).id)).toEqual(['inspector']);
    });

    it('shares the right lane between the inspector and the space settings, folded while neither is open', () => {
      const lane = findNode(
        coasys.spaceTemplate,
        (n) => n.type === '$panels' && (n.props as { lane?: string }).lane === 'inspector',
      )!;
      expect((lane.props as { foldEmpty?: boolean }).foldEmpty).toBe(true);
      const panels = (
        coasys.spaceTemplate.meta as {
          panels: { id: string; module?: string; home?: string; order?: number; open?: boolean }[];
        }
      ).panels;
      const right = panels.filter((panel) => panel.home === 'inspector');
      expect(right.map((panel) => [panel.id, panel.module, panel.order, panel.open])).toEqual([
        ['inspector', undefined, 0, false],
        ['settings', 'shell', 0, false],
      ]);
    });

    /*
      Reading the canvas as a tree — the workshop's second mode, shared through the kit. The same
      failures worth guarding: a mode nothing on screen can turn off, an order the picker names and
      the layout does not obey, a switch that remounts the graph and loses every placement.
    */
    describe('the canvas’s tree', () => {
      const pane = JSON.stringify(canvasPane);
      const graph = spaceCanvasGraph;
      const graphJson = JSON.stringify(graph);

      it('keeps the mode, the spine and the order in the address, so a link carries the reading', () => {
        expect(pane).toContain('"treeMode":{"type":"boolean","initial":false,"syncParam":{"name":"tree","push":true}}');
        expect(pane).toContain('"spine":{"type":"string","initial":"","syncParam":"spine"}');
        expect(pane).toContain('"order":{"type":"string","initial":"manual","syncParam":"order"}');
      });

      it('puts the only way out of the mode on screen rather than in a panel', () => {
        // A panel can be closed; a state the layout obeys has to be visible and reversible.
        expect(pane).toContain('"$toggleLocal":"treeMode"');
        expect(pane).toContain('"position":"absolute"');
      });

      it('swaps the layout rather than the graph, so a switch cannot cost a placement', () => {
        /*
          One `layout` prop holding both readings: two GraphViews would unmount one and mount the
          other, throwing away the selection, the camera and every card's identity — and with them
          the placements, which the freeform reading is the keeper of. The vocabulary map beside it
          is a different graph with a layout of its own.
        */
        expect(graphJson.match(/"layout":/g)).toHaveLength(1);
        // The spine is the Workshop's, read once by `graphTreeSpine` — nothing here decodes its spelling.
        expect(graphJson).toContain(
          "{ type: 'forest', options: { spine: graphTreeSpine({ value: local.spine }).selector",
        );
        expect(graphJson).not.toContain('startsWith(local.spine');
        expect(graphJson).not.toContain('split(local.spine');
        // Freeform as it was: manual, parked at the canvas's own card size. Nothing about the
        // positions people arranged is read by the tree, so switching back finds every card.
        expect(graphJson).toContain("{ type: 'manual', options: { size: { width: 200, height: 140 }");
      });

      it('swaps the gesture rather than listing both, and keeps writing coordinates only freeform', () => {
        expect(graphJson).toContain("type: 'arrange-nodes'");
        expect(graphJson).toContain("{ type: 'drag-node', options: { pin: true } }");
        // `select` ahead of both: it does not claim the press, and needs to see it.
        expect(graphJson).toContain("'select', { type: 'arrange-nodes'");
        // A drag in the tree writes the structure the layout reads, not a position it then erases.
        expect(graphJson).toContain('"onNodeArrange":{"$invoke":"weApp.content.arrangeOnTree"');
        expect(graphJson).toContain('{"$":"graphTreeSpine({ value: local.spine })"}');
        expect(graphJson).toContain('"$invoke":"ops.core.placeCards"');
      });

      it('gives every card one box in the tree, and its own on the canvas', () => {
        expect(graphJson).toContain("local.treeMode ? ((local.cardSize == 'sm'");
        expect(graphJson).toContain("{ from: 'data.canvasWidth' }");
      });

      it('draws the connections it is not following, faintly', () => {
        expect(graphJson).toContain('{ when: graphTreeSpine({ value: local.spine }).offSpine,');
        expect(graphJson).toContain('opacity: 0.25');
        expect(graphJson).toContain("sourceAnchor: 's', targetAnchor: 'n'");
      });

      it('follows the models’ own relations in the tree, as the spine picker offers them', () => {
        /*
          The picker lists `rel:Class.prop` spines and the layout reads `data.relation`, but those
          edges exist only when the seed is asked for them. Without `relations` a model-relation
          spine drew every card in the unconnected zone.
        */
        expect(graphJson).toContain(
          '"relations":{"$":"local.treeMode && graphTreeSpine({ value: local.spine }).relations ? { children: true } : false"}',
        );
      });

      it('fetches the reactions whenever the tree is up, so ordering by one is a re-sort and not a reload', () => {
        expect(graphJson).toContain('"weigh":{"$":"(local.treeMode || local.order == \'signal\') && (');
      });

      it('hides the strip while the Social DNA map covers the canvas', () => {
        // The strip sits under the `$if` that reads "not on the map" — and not on "This call", which
        // is read as the call's own finds, never as a tree.
        const notOnMap = findAll(canvasPane, (n) => {
          const condition = (n.props as { condition?: { $?: unknown } } | undefined)?.condition?.$;
          return (
            n.type === '$if' &&
            typeof condition === 'string' &&
            condition.startsWith(`!((${IN_CANVAS}) && ${DNA_FOCUS})`)
          );
        });
        expect(notOnMap.some((n) => JSON.stringify(n).includes('"$toggleLocal":"treeMode"'))).toBe(true);
      });

      it('offers the spine and the order in the strip', () => {
        expect(pane).toContain('"placeholder":"Any connection"');
        // The kinds plus the space's model relations, the same list the Workshop's strip offers.
        expect(pane).toContain(
          'graphTreeSpines({ kinds: local.relationshipKinds, shapes: weApp.recordTypes.spaceDefined',
        );
        expect(pane).toContain('"value":"manual"');
        expect(pane).toContain('"value":"date"');
        expect(pane).toContain('"value":"newest"');
      });
    });
  });
});

/** The first node under `root`, depth first, that `match` accepts — through children, slots and routes. */
function findNode(root: unknown, match: (node: { type?: string; props?: unknown }) => boolean) {
  const walk = (node: unknown): { type?: string; props?: unknown } | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = walk(child);
        if (found) return found;
      }
      return undefined;
    }
    const n = node as { type?: string; props?: unknown };
    if (match(n)) return n;
    for (const value of Object.values(node)) {
      const found = walk(value);
      if (found) return found;
    }
    return undefined;
  };
  return walk(root);
}

/** The node `match` accepts plus every ancestor above it, root first — `findNode` with a lineage. */
function pathTo(root: unknown, match: (node: { type?: string; props?: unknown }) => boolean) {
  const walk = (node: unknown): { type?: string; props?: unknown }[] | undefined => {
    if (!node || typeof node !== 'object') return undefined;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = walk(child);
        if (found) return found;
      }
      return undefined;
    }
    const n = node as { type?: string; props?: unknown };
    if (match(n)) return [n];
    for (const value of Object.values(node)) {
      const found = walk(value);
      if (found) return [n, ...found];
    }
    return undefined;
  };
  return walk(root);
}

/** Every node under `root` that `match` accepts, depth first, including those inside one that matched. */
function findAll(root: unknown, match: (node: { type?: string; props?: unknown }) => boolean) {
  const found: { type?: string; props?: unknown }[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (match(node as { type?: string })) found.push(node as { type?: string });
    Object.values(node).forEach(walk);
  };
  walk(root);
  return found;
}

/*
  Another app's classes, as Social DNA lists them: one template expression over the classes the space
  carries, rather than a store member grouping them — WE's plumbing is the one value it reads that a
  template could not name for itself.
*/
describe("Social DNA's classes from other apps", () => {
  const evaluate = (source: string) => {
    const roots: Record<string, unknown> = {
      // As the record catalog answers it: each class once, from where its name resolves.
      recordTypes: {
        creatable: [
          { value: 'Sighting', label: 'Sighting', icon: 'binoculars', group: 'This space' },
          { value: 'TaskBlock', label: 'Task', icon: 'check-square', group: 'Built in' },
        ],
        declared: [
          { name: 'Sighting', source: 'space', plumbing: false },
          { name: 'Space', source: 'core', plumbing: true },
          { name: 'Topic', source: 'core', plumbing: false },
          { name: 'Channel', source: 'foreign', plumbing: false, targetClass: 'flux://Channel' },
          { name: 'Nest', source: 'foreign', plumbing: false, targetClass: 'birds://Nest' },
          { name: 'Question', source: 'foreign', plumbing: false, targetClass: 'conv://Question' },
        ],
        displays: { Channel: { label: 'Channel' }, Question: { label: 'Question' } },
      },
    };
    return evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: name in roots, value: roots[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });
  };

  it('lists them flat, in the order the declarations give them, each with its namespace as secondary text', () => {
    expect(evaluate(OTHER_CLASSES)).toEqual([
      { id: 'Channel', label: 'Channel', icon: 'cube', namespace: 'flux://' },
      { id: 'Nest', label: 'Nest', icon: 'cube', namespace: 'birds://' },
      { id: 'Question', label: 'Question', icon: 'cube', namespace: 'conv://' },
    ]);
  });

  it("reads the same names as the vocabulary map's other bucket, and WE's vocabulary is the kit's", () => {
    expect(WE_VOCABULARY.map((c) => c.name)).toEqual(Object.keys(VOCABULARY_OPENS));
    expect(OTHER_CLASSES.startsWith(OTHER_APP_CLASS_NAMES)).toBe(true);
  });

  it("leaves WE's plumbing out, and lists a class once — not again where the space's or WE's has its name", () => {
    const names = (evaluate(OTHER_CLASSES) as { id: string }[]).map((c) => c.id);
    expect(names).not.toContain('Space');
    expect(names).not.toContain('Topic');
    expect(names).not.toContain('Sighting');
    expect(names.filter((n) => n === 'Nest')).toHaveLength(1);
  });
});

describe('the lookup that read every tool as available', () => {
  /*
    The catalogue first found an item's open loan with `find(local.loans, { item: it.id })`. Its
    query includes `item`, so `item` was the record, the lookup matched nothing, and every tool
    showed "available" with no error. The validator now says so; this puts the original back into a
    copy of the catalogue to keep it saying so.
  */
  it('is reported by the validator', () => {
    const broken = JSON.parse(
      JSON.stringify(toolLibrary.views[0]).replaceAll(
        'local.loans.find(l, l.item.id == it.id)',
        'find(local.loans, { item: it.id })',
      ),
    );
    const context = withEntities(
      buildValidationContext(contextData),
      toolLibrary.shapes.map((s) => s.name),
    );
    const warnings = validateSemantic(broken, context).errors.filter((e) =>
      e.message.includes('compares the included item'),
    );
    expect(warnings.length).toBeGreaterThan(0);
  });
});

describe('the cartridges as bundles', () => {
  // Each example as the build writes it, with the files it takes out beside it.
  const written = examples.map((example) => {
    const files = new Map<string, AssetFile>();
    return [example.cartridge.id, toExampleFile(example, files), files] as const;
  });

  it.each(written)('the design of the example %s reads as a bundle, its files served beside it', (_id, entry) => {
    // The deployment serves its examples' files, so the bundle need not carry their bytes.
    expect(readBundle(JSON.parse(JSON.stringify(entry.bundle)), { servedAssets: true }).problems).toEqual([]);
    const { bundle: _bundle, ...rest } = entry;
    expect(assetProblems(rest)).toEqual([]);
  });

  it.each(written)(
    'every file the example %s refers to is written beside it, holding what its name says',
    (_id, entry, files) => {
      const listed = { ...entry.bundle.assets, ...entry.assets };
      expect(new Set(assetRefsIn(entry))).toEqual(new Set(Object.keys(listed)));
      for (const [hash, { type, size }] of Object.entries(listed)) {
        const file = files.get(hash);
        expect(file, hash).toBeDefined();
        expect(file!.type).toBe(type);
        expect(file!.bytes.length).toBe(size);
        expect(createHash('sha256').update(file!.bytes).digest('hex')).toBe(hash);
      }
    },
  );

  it('takes out the larger pictures, sounds, films and faces, and leaves the rest and a theme’s own inline', () => {
    const big = Buffer.alloc(INLINE_BELOW, 7).toString('base64');
    const face = Buffer.alloc(INLINE_BELOW, 9).toString('base64');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">${'<g/>'.repeat(INLINE_BELOW / 4)}</svg>`;
    const { value, assets, files } = takeOutAssets({
      photo: `data:image/jpeg;base64,${big}`,
      drawing: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      css: `url(data:font/woff2;base64,${face}) format('woff2')`,
      icon: 'data:image/png;base64,iVBORw0KGgo=',
      page: `data:text/html;base64,${big}`,
      theme: {
        overrides: {
          fontFaces: [{ family: 'Face', src: `data:font/woff2;base64,${big}` }],
          texture: { image: `data:image/png;base64,${big}` },
        },
      },
    });
    const hashes = Object.keys(assets);
    expect(hashes).toHaveLength(3);
    expect(value.photo).toMatch(/^asset:sha256-[0-9a-f]{64}$/);
    expect(files.get(value.drawing.slice('asset:sha256-'.length))?.bytes.toString('utf8')).toBe(svg);
    expect(value.css).toMatch(/^url\(asset:sha256-[0-9a-f]{64}\) format\('woff2'\)$/);
    expect(value.icon).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(value.page.startsWith('data:text/html')).toBe(true);
    // A theme takes its faces and texture only as bytes.
    expect(value.theme.overrides.fontFaces[0].src).toBe(`data:font/woff2;base64,${big}`);
    expect(value.theme.overrides.texture.image).toBe(`data:image/png;base64,${big}`);
    expect(assets[value.photo.slice('asset:sha256-'.length)]).toEqual({ type: 'image/jpeg', size: INLINE_BELOW });
  });

  it.each(cartridgeBundles().map((bundle) => [bundle.id, bundle] as const))('%s reads as a bundle', (_id, bundle) => {
    expect(readBundle(JSON.parse(JSON.stringify(bundle))).problems).toEqual([]);
  });

  it('carries a cartridge’s modules where an install screen finds them, and no sample content', () => {
    const fieldGuideBundle = cartridgeBundles().find((bundle) => bundle.id === 'field-guide')!;
    const shell = fieldGuideBundle.templates!.find((template) => template.id === 'shell')!;
    expect([...normalizeRequires(shell).modules.keys()]).toContain('globe');
    expect(JSON.stringify(fieldGuideBundle)).not.toContain('Levels Naturalists');
  });
});

describe('the Coasys space chat: one mount for the channel on screen', () => {
  /*
    A recorded cold open, at General's own address (`?channel=<root>`), sent the sub-channel chat's
    reads — the channel record and the transcript's lines — then cancelled them 135 ms later and sent
    the Feed's. The root is empty until the space's record is on screen, so for that moment General's
    address compared unequal to it and the view drew General as a sub-channel. The renderer is walked
    here as it walks the route: an `$if` mounts the branch its condition picks, a query runs when its
    `when` holds.
  */
  const FEED = 'ad4m://obj/feed';
  // Expanded as the host expands it, with no view installed: what the template draws itself.
  const chatRoute = expandViewSlots(
    spaceRoutes.find((route) => route.path === '/')!,
    [],
  );

  type CurrentSpace = { root: string } | null;
  const evaluate = (source: string, currentSpace: CurrentSpace) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({
        bound: true,
        value: {
          navigation: { params: { channel: FEED }, templateSegments: [] },
          spaceSettings: { currentSpace },
          local: {},
          modules: { transcribe: {}, call: {} },
        }[name],
      }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });

  /** The host parts the route mounts, and the queries it runs, for one state of the space on screen. */
  function mounted(currentSpace: CurrentSpace) {
    const parts: string[] = [];
    const icons: unknown[] = [];
    const texts: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') return void texts.push(node);
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const n = node as { type?: string; props?: Record<string, unknown>; children?: unknown };
      if (n.type === 'we-icon') {
        const name = n.props?.name as string | { $: string } | undefined;
        icons.push(typeof name === 'object' && name ? evaluate(name.$, currentSpace) : name);
      }
      if (n.type === '$if') {
        const props = n.props as { condition: { $: string }; then?: unknown; else?: unknown };
        return walk(evaluate(props.condition.$, currentSpace) ? props.then : props.else);
      }
      if (n.type === '$part') parts.push((n.props as { id: string }).id);
      walk(n.children);
    };
    walk(chatRoute.children);
    const queries = Object.entries(chatRoute.$queries ?? {})
      .filter(([, q]) => {
        const when = (q as { when?: { $: string } }).when;
        return !when || Boolean(evaluate(when.$, currentSpace));
      })
      .map(([name]) => name);
    return { parts, queries, icons, texts };
  }

  it('mounts nothing for the channel until the root is known, then the Feed alone', () => {
    const before = mounted(null);
    expect(before.parts).toEqual([]);
    expect(before.queries).not.toContain('channelRecord');

    const after = mounted({ root: FEED });
    expect(after.parts).toEqual(['feed.feedView']);
    expect(after.queries).not.toContain('channelRecord');
  });

  it('draws the bar’s glyph and its way back to Channels only once the root is known', () => {
    /*
      The same moment as above, in the bar: General's address compared unequal to an unread root, so
      the bar drew a channel's `hash` and a "Channels" crumb, then swapped both for the Feed's own.
    */
    const before = mounted(null);
    expect(before.icons).not.toContain('hash');
    expect(before.icons).not.toContain('chats-circle');
    expect(before.texts).not.toContain('Channels');

    const general = mounted({ root: FEED });
    expect(general.icons).toContain('chats-circle');
    expect(general.texts).not.toContain('Channels');

    const sub = mounted({ root: 'ad4m://obj/other-root' });
    expect(sub.icons).toContain('hash');
    expect(sub.texts).toContain('Channels');
  });

  it('still opens a real sub-channel as chat once the root is known', () => {
    const sub = mounted({ root: 'ad4m://obj/other-root' });
    expect(sub.parts).toEqual(['transcribe.transcriptFeed']);
    expect(sub.queries).toContain('channelRecord');
  });
});

describe('the Coasys space’s lists of calls', () => {
  /*
    A recorded cold open read the space's calls whole three times over — the sidebar's twelve, and
    one more for the empty-space prompt — and a whole call carries the id of every line said in it.
    The lists draw a call's id, title and time; the prompt only asks whether there is one.
  */
  const callQueries = (node: unknown, found: Record<string, unknown>[] = []): Record<string, unknown>[] => {
    if (!node || typeof node !== 'object') return found;
    if (Array.isArray(node)) {
      for (const child of node) callQueries(child, found);
      return found;
    }
    const n = node as Record<string, unknown>;
    if (n.entity === 'CollectionBlock' && (n.where as { kind?: unknown } | undefined)?.kind === 'call') found.push(n);
    for (const value of Object.values(n)) callQueries(value, found);
    return found;
  };

  it('asks for only the fields a call row draws', () => {
    // The lists: not the canvas's read of the one call a card opened, which wants the whole call, nor
    // the canvas's grouping of cards by call, which is not a read.
    const queries = callQueries([treeSection, spaceRoutes]).filter(
      (q) => !(q.where as { id?: unknown }).id && !q.untitled,
    );
    expect(queries.length).toBeGreaterThanOrEqual(3);
    for (const query of queries) expect(query.select).toEqual(['title', 'createdAt']);
  });

  it('asks the empty-space prompt’s question as the sidebar asks it, so the two are one subscription', () => {
    const chatRoute = spaceRoutes.find((route) => route.path === '/')!;
    // The renderer shares a subscription between nodes asking the same question, keyed by it as JSON.
    expect(JSON.stringify(chatRoute.$queries?.anyCall)).toBe(JSON.stringify(treeSection.$queries?.calls));
  });

  it('reads the sidebar’s calls once the first screen is up, not beside the Feed’s first page', () => {
    /*
      The Feed reads its own calls for its window; the sidebar's list and the empty-space prompt are
      not on its first page, and the executor answers one read at a time.
    */
    expect(treeSection.$queries?.calls).toMatchObject({ when: { $: 'weApp.spaces.firstScreenOpen' } });
  });
});

describe('the Coasys space on a phone', () => {
  /*
    On a phone the tree lane is the whole window, and a row that went somewhere used to leave the
    page it went to underneath it — the person folded the lane by hand. Now a navigating row folds
    the lane behind it (`closeWhenCompact`, the lane's fold passed as the "close"), a channel's chat
    covers the window itself — over the app's bar — and its bar leads with Back, which opens the
    lane again. The stores are faked as `evaluate` needs them; the shapes are asserted as written.
  */
  const chatRoute = spaceRoutes.find((route) => route.path === '/')!;
  const tree = findNode(treeSection, (n) => n.type === 'we-tree')!;

  const evaluate = (source: string, stores: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: true, value: stores[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });

  /** `closeWhenCompact` carrying the lane's fold — what a navigating row now also does, on a phone. */
  const fold = {
    $if: {
      condition: { $: "surface.tier == 'base'" },
      then: { $invoke: 'layout.setLaneCollapsed', args: ['tree', true] },
    },
  };

  /** Every action a press on a row runs: the `then` of each `onSelect` branch its value matches. */
  const actionsFor = (value: string): unknown[] => {
    const onSelect = (tree.props as { onSelect: { $if: { condition: { $: string }; then?: unknown } }[] }).onSelect;
    const stores = {
      routeStore: { params: {}, templateSegments: [] },
      spaceStore: { root: 'ad4m://obj/feed', rootLoaded: true, spacePath: '/space/s1' },
      surface: { tier: 'base' },
      workflowStore: {},
      local: { openRows: {} },
      event: { detail: { value } },
    };
    return (
      onSelect
        .filter((branch) => Boolean(evaluate(branch.$if.condition.$, stores)))
        .flatMap((branch) => (Array.isArray(branch.$if.then) ? branch.$if.then : [branch.$if.then]))
        // A page row asks the dock first; what it does when no panel holds the page is the `onSuccess` branch.
        .flatMap((action) => {
          const reveal = action as { $invoke?: string; onSuccess?: [{ $if: { then: unknown } }] };
          if (reveal.$invoke !== 'viewState.revealPanel') return [action];
          const then = reveal.onSuccess![0].$if.then;
          return Array.isArray(then) ? then : [then];
        })
    );
  };

  it.each([
    'channel|ad4m://obj/feed',
    'call|c1',
    'workflow|w1',
    'knowledge|root',
    'group|calls',
    'bundle|b1',
    'dna|signal|s1',
  ])('folds the sidebar behind "%s", which goes somewhere', (value) => {
    expect(actionsFor(value)).toContainEqual(fold);
  });

  it('leaves the flow chosen in the main view alone when Social DNA is pressed', () => {
    // Its page may only come forward from a dock, so the main view keeps its page, and its flow with it.
    const flowCleared = (action: unknown) => JSON.stringify(action).includes('"navigation.setParam","args":["flow"');
    expect(actionsFor('bundle|b1').some(flowCleared)).toBe(false);
  });

  /*
    A row without a query of its own went to a bare path, and the route store puts back the query last
    seen there: the Canvas row came back to the card inspected on it before, and on the canvas itself
    the press did nothing at all. A row states its query, empty or not, so it goes to its own address.
  */
  it.each([
    // The space's own canvas, said outright: a made canvas open is not left on by a bare path.
    ['knowledge|root', '/space/s1/canvas', { canvas: 'space' }],
    ['canvas|k1', '/space/s1/canvas', { canvas: 'k1' }],
    ['group|calls', '/space/s1/calls', {}],
    ['workflow|w1', '/space/s1/workflows', { flow: 'w1' }],
  ])('goes to exactly the address of "%s", with no query left from before', (value, path, query) => {
    const navigate = actionsFor(value).find(
      (action) => (action as { $invoke?: string }).$invoke === 'navigation.navigate',
    ) as { args: [{ $: string }, { $: string }] };
    const stores = {
      navigation: { spacePath: '/space/s1', params: { card: 'r1', cardType: 'Note' } },
      event: { detail: { value } },
    };
    expect(evaluate(navigate.args[0].$, stores)).toBe(path);
    // `keep: false`: a view chosen for a part stays with that part, not the page this row opens.
    expect(evaluate(navigate.args[1].$, stores)).toEqual({ query, keep: false });
  });

  it.each(['template|t1', 'theme|t1'])('leaves the sidebar open behind "%s", which only opens or wears', (value) => {
    expect(actionsFor(value)).not.toContainEqual(fold);
  });

  // A phone is the template's own surface under `sm` — `surface.tier == 'base'` — the rule a space
  // template answers to, `weApp.layout.narrowWindow` being chrome's.
  const covers = (tier: string, collapsedLanes: string[]) =>
    evaluate((chatRoute.props as Record<string, { $: string }>)['data-we-covers-window'].$, {
      layout: { collapsedLanes },
      surface: { tier },
    });
  const position = (tier: string, collapsedLanes: string[]) =>
    evaluate((chatRoute.props as Record<string, { $: string }>).position.$, {
      layout: { collapsedLanes },
      surface: { tier },
    });
  // `collapsedLanes` is a list of lane ids — `'tree' in` is membership, as the bar's button reads it.
  const folded = ['tree'];

  it('has a channel’s chat cover the whole window while the sidebar is folded on a phone', () => {
    expect(position('base', folded)).toBe('fixed');
    // `"window"`: the chrome with the page — the ask the app's bar answers by going away.
    expect(covers('base', folded)).toBe('window');
    // Over the app's bar, and painted as the page it hides.
    expect((chatRoute.props as { zIndex?: string }).zIndex).toBe('modal');
    expect((chatRoute.props as { bg?: string }).bg).toBe('page');
  });

  it('is an ordinary view again on a phone while the sidebar is open', () => {
    expect(position('base', [])).toBe('static');
    expect(covers('base', [])).toBe('false');
  });

  it('is unchanged on a desktop, folded or not', () => {
    expect(position('lg', folded)).toBe('static');
    expect(covers('lg', folded)).toBe('false');
    expect(position('lg', [])).toBe('static');
    expect(covers('lg', [])).toBe('false');
  });

  /** The bar's leading node for one state of the shell: Back while covering, else the sidebar button. */
  const leadOf = (tier: string, collapsedLanes: string[]) => {
    const bar = (chatRoute.children as { children?: unknown[] }[])[0];
    const lead = (
      bar.children as { type: string; props: { condition: { $: string }; then: unknown; else: unknown } }[]
    )[0];
    return evaluate(lead.props.condition.$, { layout: { collapsedLanes }, surface: { tier } })
      ? lead.props.then
      : lead.props.else;
  };

  it('leads a covering thread’s bar with Back to the sidebar', () => {
    const back = leadOf('base', folded);
    const button = findNode(back, (n) => n.type === 'we-button')!;
    expect((button.props as { label?: string }).label).toBe('Back');
    expect((findNode(back, (n) => n.type === 'we-icon')!.props as { name?: string }).name).toBe('arrow-left');
    expect((button.props as { onClick?: unknown }).onClick).toEqual([
      { $invoke: 'layout.setLaneCollapsed', args: ['tree', false] },
      { $invoke: 'layout.focusInLane', args: ['tree'] },
    ]);
  });

  it('keeps the sidebar button where the window is not covered', () => {
    // A folded lane on a desktop: the sidebar button as ever, Back only while covering.
    const side = leadOf('lg', folded) as { props?: { condition?: { $: string }; then?: unknown } };
    expect(side.props?.condition).toEqual({ $: "'tree' in layout.collapsedLanes" });
    const button = findNode(side.props?.then, (n) => n.type === 'we-button')!;
    expect((button.props as { label?: string }).label).toBe('Show the sidebar');
  });

  it('leaves every other page’s bar as it was — only a thread has a Back', () => {
    const back = (n: { type?: string; props?: unknown }) =>
      n.type === 'we-button' &&
      (n.props as { label?: string }).label === 'Back' &&
      JSON.stringify(n.props).includes('layout.setLaneCollapsed');
    for (const route of spaceRoutes.filter((route) => route.path !== '/')) {
      expect(findAll(route, back)).toEqual([]);
    }
    // The call's own page too — a record the bar is shared with, still under the app's bar.
    expect(findAll(callPage, back)).toEqual([]);
  });
});

describe('the Coasys app on a phone', () => {
  /*
    A thread marked `data-we-covers-window="window"` has the whole window — the app's chrome with
    the page — and the host's part of the answer is that the frame holds no bands while one is in
    front. The rail's own part is `barHidden`: the shut compact bar is not drawn, since a bar left
    drawn would stand over a cover it can no longer be cleared of. Evaluated as the renderer does,
    the rail being the node its own cover-mark names.
  */
  const evaluate = (source: string, stores: Record<string, unknown>) =>
    evaluateExpression(parseExpression(source), {
      root: (name) => ({ bound: true, value: stores[name] }),
      call: (name, args) =>
        listFunctions()
          .find((f) => f.name === name)
          ?.impl(args, { context: {}, stores: {} }),
    });

  it('draws no app bar while a cover has the whole window, and draws it again once it lets go', () => {
    const rail = findNode(
      coasys.app!,
      (n) => (n.props as Record<string, unknown> | undefined)?.['data-we-covers-window'] !== undefined,
    )!;
    const display = (rail.props as Record<string, { $: string }>).display?.$;
    expect(display, 'the app rail carries no barHidden answer').toBeDefined();
    const at = (narrowWindow: boolean, chromeCovered: boolean, expanded: boolean) =>
      evaluate(display, { weApp: { layout: { narrowWindow, chromeCovered } }, local: { expanded } });

    // A phone, the rail shut, and the thread's cover in front: no bar.
    expect(at(true, true, false)).toBe('none');
    // The bar as ever for anything less — the cover letting go, a wide window, the rail open.
    expect(at(true, false, false)).toBe('flex');
    expect(at(false, true, false)).toBe('flex');
    expect(at(true, true, true)).toBe('flex');
  });
});

describe('the tree’s Start a call', () => {
  /*
    It used to be `goToCall`, which with nothing running continues the call the address names. On a
    Coasys space the address keeps naming a call after it ends — joining writes `?call=`, nothing
    removes it, and the router gives a page back its last query string — so pressing Start a call on
    the Calls list rejoined the first call the space ever had.
  */
  const button = () =>
    findNode(
      treeSection,
      (node) =>
        node.type === 'we-button' &&
        JSON.stringify((node as { children?: unknown }).children ?? []).includes('Start a call'),
    ) as { props: { onClick: unknown } } | undefined;

  it('starts a new call, never continuing the one the address names', () => {
    expect(button()?.props.onClick).toEqual({ $invoke: 'modules.call.startCall' });
  });

  it('is offered only while no call is running here, so starting one never splits a meeting', () => {
    const lineage = pathTo(treeSection, (node) => node === button()) ?? [];
    const gate = lineage.find((node) => node.type === '$if') as { props: { condition: { $: string } } };
    expect(gate.props.condition.$).toContain('!count(modules.call.liveCalls)');
  });
});

describe('Start a call before a call can start', () => {
  /*
    `canCall` waits on the space's network address, which a new shared space does not have until its
    background publish lands. Until then nothing offers a call: no button, no dimmed card.
  */
  it('is offered in the tree and the Feed only once a call can start', () => {
    for (const [name, tree] of [
      ['tree', treeSection],
      ['feed', spaceRoutes],
    ] as const) {
      const start = findNode(
        tree,
        (node) => JSON.stringify(node).includes('Start a call') && node.type === 'we-button',
      );
      expect(start, name).toBeDefined();
      expect(JSON.stringify(start), name).not.toMatch(/disabled|loading|Getting ready/);
      // The nearest gate above the button.
      const gate = pathTo(tree, (node) => node === start)!.findLast((node) => node.type === '$if') as {
        props: { condition: { $: string } };
      };
      expect(gate.props.condition.$, name).toContain('modules.call.canCall');
    }
  });
});

describe('the Calls rows in the tree', () => {
  it('say "Call ended" for an untitled call that is over, and keep "Call" with Live while it runs', () => {
    const json = JSON.stringify(treeSection);
    expect(json).toContain("? 'Call' : 'Call ended'");
    // The Live badge is kept for a running call.
    expect(json).toContain('Live');
  });
});

describe('the account avatar', () => {
  it('takes its colour from the person, so every one of their devices draws them alike', () => {
    const text = JSON.stringify(coasysApp);
    expect(text).toContain('"hash":{"$":"last(identity.ownDids) ?? me.did"}');
    expect(text).not.toContain('"hash":{"$":"me.did"}');
  });
});

describe('the Coasys first run on a phone', () => {
  // A phone enters the code another device shows, and only a computer shows one: a phone that keeps
  // the master key reads the new device's code instead.
  it('sends the person to a computer for the code to enter', () => {
    const json = JSON.stringify(coasysBase);
    expect(json).toContain('Enter the code from a computer that has your master key.');
    expect(json).not.toContain('Enter the code from a device');
  });

  // A phone with no identity signs in to no host, so a skip would strand it: only a host that adds
  // no hosts (a computer) is offered "Continue as guest".
  it('offers "Continue as guest" only where hosts are not added', () => {
    const skip = findNode(coasysBase, (n) => {
      const node = n as { type?: string; props?: { condition?: { $?: string }; then?: unknown } };
      return (
        node.type === '$if' &&
        node.props?.condition?.$ === '!weApp.start.canAddHosts' &&
        JSON.stringify(node.props.then ?? '').includes('Continue as guest')
      );
    });
    expect(skip).toBeDefined();
    // The one place the title appears, so no unguarded copy exists.
    expect(JSON.stringify(coasysBase).match(/Continue as guest/g)).toHaveLength(1);
    expect(JSON.stringify(coasysBase)).not.toContain('Skip for now');
  });

  it('uses only variants the design system has', () => {
    expect(JSON.stringify(coasysBase)).not.toContain('"variant":"primary"');
  });
});

describe('the Coasys space’s inspector', () => {
  /*
    Its delete is the canvas's (`canvasDelete`), keyed by the canvas the landmarks name. A panel is
    drawn in a scope of its own, so it binds the landmarks itself: without them the key read as
    `canvas:` with no canvas, and the canvas kept its undo for the card that was deleted.
  */
  it('binds the space’s landmarks, so its delete can name the canvas', () => {
    const panels = (coasysSpace.meta as { panels?: { id: string; node: { $queries?: Record<string, unknown> } }[] })
      .panels;
    // The slot is the one child of the panel's node, which takes the Escape key around it.
    const slot = (panels?.find((panel) => panel.id === INSPECTOR_PANEL)?.node as { children?: unknown[] })
      ?.children?.[0] as { type?: string; props?: { default?: { $queries?: Record<string, unknown> } } } | undefined;
    // The panel is a view slot; the kit's inspector is its default, and binds them in its own scope.
    expect(slot?.type).toBe('$viewSlot');
    const inspector = slot?.props?.default;
    expect(inspector?.$queries).toHaveProperty('spaceLandmarks');
    expect(JSON.stringify(inspector)).toContain('ops.core.deleteRecords');
  });
});

describe('the Coasys base: Settings before a session', () => {
  const pageNamed = (name: string) =>
    findNode(coasysBase, (n) => (n as { id?: string }).id === `base__${name}`) as { children: unknown[] };
  /** The rows of a page, by their title: the press-able button around each. */
  const rowTitled = (page: unknown, title: string) =>
    findNode(page, (n) => {
      const node = n as { type?: string; props?: { variant?: string }; children?: unknown[] };
      return node.type === 'we-button' && node.props?.variant === 'bare' && JSON.stringify(node).includes(`"${title}"`);
    }) as { props: { disabled: { $: string } } };

  it('opens from a header button that only a device with a host list shows', () => {
    const button = findNode(
      coasysBase,
      (n) =>
        (n as { props?: { onClick?: { $invoke?: string; args?: unknown[] } } }).props?.onClick?.args?.[0] ===
        'settings',
    );
    expect(button).toBeDefined();
    const gate = findNode(
      coasysBase,
      (n) => (n as { props?: { condition?: { $: string } } }).props?.condition?.$ === 'weApp.start.canAddHosts',
    );
    expect(gate).toBeDefined();
  });

  it('keeps the header to Settings where Settings is offered: Devices and Security are in it', () => {
    const identityButtons = findNode(
      coasysBase,
      (n) =>
        (n as { props?: { condition?: { $: string } } }).props?.condition?.$ ===
        "!weApp.start.canAddHosts && weApp.start.identityKnown && weApp.start.did != ''",
    );
    expect(JSON.stringify(identityButtons)).toContain('"security"');
  });

  it('keeps what needs a host in the list, drawn but not pressable, and what does not working', () => {
    const settings = pageNamed('settings');
    for (const title of ['Profile', 'Spaces', 'Appearance', 'Apps and templates']) {
      expect(rowTitled(settings, title).props.disabled.$).toMatch(/\|\| true$/);
      expect(JSON.stringify(rowTitled(settings, title))).toContain('Connect to a host first.');
    }
    // Devices (where hosts are added) always works; Security waits for an identity, which needs no host.
    expect(rowTitled(settings, 'Devices').props.disabled.$).toBe('weApp.start.busy');
    expect(rowTitled(settings, 'Security').props.disabled.$).toContain("weApp.start.did == ''");
  });

  it('adds a host on Devices, with the input and button bound to weApp.start, only where hosts can be added', () => {
    const devices = pageNamed('devices');
    const section = findNode(
      devices,
      (n) => (n as { props?: { condition?: { $: string } } }).props?.condition?.$ === 'weApp.start.canAddHosts',
    );
    const json = JSON.stringify(section);
    for (const name of ['hostAddress', 'setHostAddress', 'addHost', 'removeHost', 'hostError', 'hosts']) {
      expect(json).toContain(`weApp.start.${name}`);
    }
    expect(JSON.stringify(devices)).toContain('weApp.start.devices');
  });

  it('offers a host by its address on the choice, with no public list of hosts, and never AD4M Connect', () => {
    const json = JSON.stringify(coasysBase);
    for (const title of ['This computer', 'My hosts', 'Add a host by address']) {
      expect(json).toContain(`"${title}"`);
    }
    for (const name of ['useAddress', 'setByAddress']) {
      expect(json).toContain(`weApp.start.${name}`);
    }
    expect(json).not.toContain('Find a host');
    expect(json).not.toMatch(/findHosts|pickListed|weApp\.start\.directory/);
    expect(json).toContain('Try again');
    expect(json).not.toMatch(/ad4m-connect|AD4M Connect|wHOT|Remote Node|Coming soon/i);
  });

  it('titles the phone connect screen by what it needs: a host to add, or one to choose', () => {
    const phone = findNode(coasysBase, (n) => (n as { id?: string }).id === 'base__connect-title') as {
      props: { then: unknown; else: unknown };
    };
    const then = JSON.stringify(phone.props.then);
    expect(then).toContain('weApp.start.connections.length == 0');
    expect(then).toContain('"Connect to a host"');
    expect(then).toContain('"Choose a host"');
    expect(then).toContain('This phone opens your spaces from a host, a computer that stays online.');
    expect(JSON.stringify(phone.props.else)).toContain('Where to keep your spaces');
  });

  it('shows a browser one title, one line and one Link this browser button, and no host group', () => {
    const title = findNode(coasysBase, (n) => (n as { id?: string }).id === 'base__connect-title') as {
      props: { else: { props: { condition: { $: string }; then: unknown; else: unknown } } };
    };
    expect(title.props.else.props.condition.$).toBe("weApp.start.hostKind == 'browser'");
    const browser = JSON.stringify(title.props.else.props.then);
    expect(browser).toContain('Use Coasys in this browser');
    expect(browser).toContain('Approve this browser on your phone or computer to open your spaces here.');
    expect(browser).not.toContain('Where to keep your spaces');
    expect(JSON.stringify(title.props.else.props.else)).toContain('Where to keep your spaces');
    const link = findNode(coasysBase, (n) => (n as { id?: string }).id === 'base__link-browser') as {
      props: { condition: { $: string }; then: unknown };
    };
    expect(link.props.condition.$).toBe("weApp.start.hostKind == 'browser'");
    const button = findNode(link, (n) => (n as { type?: string }).type === 'we-button') as {
      props: Record<string, unknown>;
      children: unknown[];
    };
    expect(button.children).toEqual(['Link this browser']);
    expect(button.props.variant).toBe('solid');
    expect(button.props.loading).toEqual({ $: 'weApp.start.busy' });
    expect(button.props.onClick).toEqual({ $invoke: 'weApp.start.choose', args: ['connect'] });
    const hosts = findNode(coasysBase, (n) => (n as { id?: string }).id === 'base__my-hosts') as {
      props: { condition: { $: string } };
    };
    expect(hosts.props.condition.$).toContain("!(weApp.start.hostKind == 'browser')");
  });
});

describe("every cartridge's themes", () => {
  // A theme value that would do nothing — a colour word that is no role, a step without a unit — is
  // dropped quietly when the theme is written. A cartridge ships none.
  it('hold nothing the theme writer would drop', () => {
    const bundles = [...cartridgeBundles(), ...examples.map(({ cartridge }) => toBundle(cartridge))];
    for (const bundle of bundles) {
      for (const theme of bundleThemes(bundle)) {
        const overrides = theme.overrides as ThemeOverrides;
        const sides = [overrides, overrides.light, overrides.dark, overrides.contrast?.more];
        for (const side of sides) if (side) expect(themeProblems(side), theme.name).toEqual([]);
      }
    }
  });
});

describe('the Coasys base: Start again', () => {
  /** Every node under `root`, root included. */
  const allNodes = (
    root: unknown,
  ): { id?: string; type?: string; props?: Record<string, unknown>; children?: unknown[] }[] => {
    const out: ReturnType<typeof allNodes> = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (!value || typeof value !== 'object') return;
      if ('type' in value) out.push(value as ReturnType<typeof allNodes>[number]);
      Object.values(value).forEach(walk);
    };
    walk(root);
    return out;
  };
  const screenNamed = (id: string) => allNodes(coasysBase).find((n) => n.id === id);
  const startAgainIn = (root: unknown) =>
    allNodes(root).filter((n) => n.type === 'we-button' && JSON.stringify(n.children) === '["Start again"]');

  it.each(['base__connect', 'chrome__offline'])('puts Start again beside Try again on %s', (id) => {
    const buttons = startAgainIn(screenNamed(id));
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props).toMatchObject({
      variant: 'outline',
      onClick: { $invoke: 'weApp.start.startAgain' },
    });
    expect(JSON.stringify(screenNamed(id))).toContain('"Try again"');
  });

  it('shows Start again on the connect screen only with an error', () => {
    const gate = allNodes(screenNamed('base__connect')).find(
      (n) => n.type === '$if' && JSON.stringify(n.props?.then).includes('Start again'),
    );
    expect((gate?.props?.condition as { $: string }).$).toBe("weApp.start.error != ''");
  });

  it('binds every Start again of the base to the one action', () => {
    const actions = startAgainIn(coasysBase).map((n) => (n.props?.onClick as { $invoke: string }).$invoke);
    expect(actions).toEqual(['weApp.start.startAgain', 'weApp.start.startAgain']);
    // It reloads, so nothing pending can race it, and it must work while a request hangs.
    for (const button of startAgainIn(coasysBase)) expect(button.props?.disabled).toBeUndefined();
  });
});
