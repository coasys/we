/**
 * Coasys Core: one bar across the top, settings as a page of its own, and a space drawn as its canvas
 * with a left panel, a right panel and a page slot over it.
 */
import { readFileSync } from 'node:fs';

import { bundlePieceId, evaluateExpression, listFunctions, parseExpression, resolveProp } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { cartridgeBundles } from '../bundles.ts';
import { coasysCoreApp } from './app.ts';
import { HANDOVER_MS, SHOW_SPACES, SPACES_OVER, spacesHome, ZOOM_MS } from './home.ts';
import { coasysCore } from './index.ts';
import { coreKindLabel } from './labels.ts';
import { newSpaceSheet } from './newSpace.ts';
import { coasysCoreSettings, SETTINGS_VIEW } from './settings.ts';
import {
  BY_ITSELF,
  callButton,
  callDock,
  callDockOverSpaces,
  callLeft,
  callRight,
  DOCK_OVER_SPACES,
  DOCK_SHOWN,
  KEPT_BY_HAND,
  LEFT_SHOWN,
  RIGHT_WANTED,
} from './space/call.ts';
import { canvasGraph, CARD_SIZES, kindChips } from './space/canvas.ts';
import { cardDisplay } from './space/cardDisplay.ts';
import { dnaEditor } from './space/dna.ts';
import { dnaPanel, PLACED } from './space/panels.ts';
import { insideSection, openSettings, rulesPart, SECTIONS, settingsPanel } from './space/spaceSettings.ts';
import { coasysCoreSpace } from './space/template.ts';
import { barSection, barViews, mountedView, VIEW_PAGES_KEY } from './space/views.ts';

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };

/** Every node in a template, each with the nodes it sits inside, outermost first. */
function* walk(node: unknown, above: Node[] = []): Generator<{ node: Node; above: Node[] }> {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child, above);
    return;
  }
  const here = node as Node;
  if (typeof here.type === 'string') yield { node: here, above };
  for (const value of Object.values(here)) yield* walk(value, typeof here.type === 'string' ? [...above, here] : above);
}

const json = (value: unknown) => JSON.stringify(value);

/** Every `$setLocal` in a template, with the `$localState` fields declared on the nodes around it. */
function* setLocals(value: unknown, declared: string[] = []): Generator<{ name: string; declared: string[] }> {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) yield* setLocals(item, declared);
    return;
  }
  const here = value as Record<string, unknown>;
  const fields = here.$localState && typeof here.$localState === 'object' ? Object.keys(here.$localState) : [];
  const inScope = [...declared, ...fields];
  if (typeof here.$setLocal === 'string') yield { name: here.$setLocal, declared: inScope };
  for (const child of Object.values(here)) yield* setLocals(child, inScope);
}

describe('the Coasys Core app', () => {
  it('is the app bar alone: a band across the top, no rail of WE’s own', () => {
    expect(coasysCoreApp.meta?.role).toBe('app');
    expect(coasysCoreApp.meta?.frame).toMatchObject({ top: expect.any(Number) });
    expect(json(coasysCoreApp)).not.toContain('"railLeft"');
  });

  it('has the logo, search, settings and the account on the bar', () => {
    const text = json(coasysCoreApp);
    expect(text).toContain('"args":["search"]');
    expect(text).toContain(`"args":["${SETTINGS_VIEW}"]`);
    expect([...walk(coasysCoreApp)].some(({ node }) => node.type === 'DropdownMenu')).toBe(true);
  });

  it('opens the left panel slot from its DNA button', () => {
    expect(json(coasysCoreApp)).toContain('"args":["left"');
  });

  it('declares every local field it sets, since a $setLocal with no field in scope does nothing', () => {
    for (const template of [coasysCoreApp, coasysCoreSpace, coasysCoreSettings, newSpaceSheet]) {
      for (const { name, declared } of setLocals(template)) expect(declared, name).toContain(name);
    }
  });
});

describe('the Coasys Core settings page', () => {
  it('is a page, and the id the bar opens', () => {
    expect(coasysCoreSettings.meta.role).toBe('page');
    expect(SETTINGS_VIEW).toBe(`${coasysCore.id}--${coasysCoreSettings.id}`);
    expect(coasysCore.pages?.some((page) => page.id === coasysCoreSettings.id)).toBe(true);
  });

  it('lists Profile, Appearance and Devices and connection, with a way back', () => {
    const text = json(coasysCoreSettings);
    for (const label of ['Profile', 'Appearance', 'Devices and connection', 'Back']) expect(text).toContain(label);
    expect(text).toContain('shell.closeView');
    expect(coasysCoreSettings.routes?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('the Coasys Core space', () => {
  // The kit's modals hold graphs of their own (the chooser's pickers); the canvas is the one the space mounts first.
  it('keeps one canvas mounted, with relations on and unplaced cards laid out by force', () => {
    expect(coasysCoreSpace.children).toContain(canvasGraph);
    const props = canvasGraph.props as unknown as {
      seeds: { source: string; options: Record<string, unknown> };
      layout: { type: string; options: { placedBy: unknown } };
    };
    expect(props.seeds.source).toBe('canvas');
    expect(props.seeds.options.relations).toBeTruthy();
    expect(props.layout.type).toBe('force');
    expect(props.layout.options.placedBy).toEqual({ x: 'x', y: 'y' });
  });

  it('puts the panels and the page over the canvas, absolutely placed', () => {
    const absolute = (node: Node) => node.props?.position === 'absolute';
    const sides = [...walk(coasysCoreSpace)].filter(({ node }) => absolute(node));
    const placed = (side: string) => sides.filter(({ node }) => node.props?.[side] === '12px');
    expect(placed('left').length).toBeGreaterThan(0);
    expect(placed('right').length).toBeGreaterThan(0);
    // The page slot covers the canvas.
    expect(sides.some(({ node }) => node.props?.top === '0' && node.props?.bottom === '0')).toBe(true);
  });

  it('reads Keep and Skip on a suggested card through the kit’s accept and reject', () => {
    const actions = (canvasGraph.props as unknown as { nodeActions: Array<{ id: string; title: string }> }).nodeActions;
    expect(actions.find((a) => a.id === 'accept')?.title).toBe('Keep');
    expect(actions.find((a) => a.id === 'reject')?.title).toBe('Skip');
  });

  it('draws each card as its kind, its title and its state, in a box by kind: topics larger than questions than actions', () => {
    expect(CARD_SIZES.topic.width).toBeGreaterThan(CARD_SIZES.question.width);
    expect(CARD_SIZES.question.width).toBeGreaterThan(CARD_SIZES.action.width);
    // The state is a plain muted line under the title, not the shared pill (`record-states`).
    expect(json(canvasGraph.props)).toContain('"content":"record-state-line"');
    expect(json(canvasGraph.props)).not.toContain('"content":"record-states"');
    // Only the title is a card's own words: the rest is in the card's panel.
    expect(cardDisplay('Question', { label: 'Question' })).toEqual({ label: 'Question', fields: ['text'] });
    expect(cardDisplay('DiscussionTopic', undefined)).toEqual({ fields: ['title'] });
    expect(cardDisplay('Poll', { label: 'Poll' })).toEqual({ label: 'Poll' });
    const shape = coasysCore.shapes?.flatMap((s) => Object.entries(s.manifest.entities)) ?? [];
    for (const [, entity] of shape.filter(([n]) => ['DiscussionTopic', 'Question', 'ActionItem'].includes(n)))
      expect((entity as { display?: { fields?: string[] } }).display?.fields).toHaveLength(1);
  });

  it('offers Arrange children on a card’s menu and in its panel, writing through core.placeCards', () => {
    const props = canvasGraph.props as unknown as {
      nodeActions: Array<{ id: string; title: string }>;
      onNodeAction: unknown;
      onOutline: unknown;
    };
    expect(props.nodeActions.find((a) => a.id === 'arrange')?.title).toBe('Arrange children');
    expect(json(props.onNodeAction)).toContain("event.action == 'arrange'");
    expect(json(props.onOutline)).toContain('outlineRows');
    const panel = json(coasysCoreSpace);
    expect(panel).toContain('Arrange children');
    expect(panel).toContain('graphArrangeChildren');
    expect(panel).toContain('ops.core.placeCards');
  });

  it('moves a card through its flow with workflows.move, and offers Connect and Open', () => {
    const text = json(coasysCoreSpace);
    expect(text).toContain('workflows.move');
    for (const label of ['Where it stands', 'Replies', 'Connect', 'Open']) expect(text).toContain(label);
  });
});

describe('the Coasys Core DNA panel', () => {
  const invoked = (root: unknown, name: string) =>
    [...walk(root)].filter(({ node }) => json(node.props ?? {}).includes(`"$invoke":"${name}"`));

  it('stands in the left panel, under the DNA header, and nowhere else', () => {
    expect(json(dnaPanel)).toContain('Social DNA');
    expect(dnaPanel.props?.then).toBeTruthy();
    expect([...walk(dnaPanel)].some(({ node }) => node === (dnaEditor as Node))).toBe(true);
  });

  it('lists the space’s own kinds and opens one by its name in the address', () => {
    const text = json(dnaEditor);
    expect(text).toContain("c.source == 'space'");
    expect(text).toContain('"$invoke":"navigation.setParam","args":["kind",{"$":"k.name"},{"push":true}]');
    expect(text).toContain('All types');
    expect(text).toContain('New type');
    for (const old of ['New kind', 'All kinds', 'no kinds', 'The kinds of', 'look for this kind', 'finds one'])
      expect(text).not.toContain(old);
  });

  it('writes a kind’s name, icon, sentence and rule through the host, and its colour through the operation', () => {
    const text = json(dnaEditor);
    for (const change of ['label: local.dnaText', 'hint: local.dnaText', "icon: 'flag'", "adoption: 'auto'"])
      expect(text).toContain(change);
    expect(text).toContain('ops.core.colorSpaceType');
    expect(text).toContain('nodeType: kind.name');
    expect(text).not.toContain('spaceStore');
  });

  it('offers the three adoption rules in plain words, marking the one the kind has', () => {
    const text = json(dnaEditor);
    for (const words of ['Call suggestions', 'Ask me first', 'Add by itself', 'Never']) expect(text).toContain(words);
    for (const value of ['ask', 'auto', 'never']) expect(text).toContain(`adoption: '${value}'`);
    expect(text).toContain("(kind.adoption ?? 'ask')");
  });

  it('draws the flow with the kit’s editor, with its dialogs and locals', () => {
    const root = dnaEditor as unknown as { $localState: Record<string, unknown> };
    expect(root.$localState).toHaveProperty('flowStep');
    expect(root.$localState).toHaveProperty('newWorkflowOpen');
    expect(json(dnaEditor)).toContain('Moves through');
    expect(json(dnaEditor)).toContain('workflows.details');
  });

  it('sends field changes and the rest to the full editor, which it names as one', () => {
    expect(invoked(dnaEditor, 'shell.openRecordTypeEditor').length).toBeGreaterThanOrEqual(2);
    expect(json(dnaEditor)).toContain('The full editor');
    expect(invoked(dnaEditor, 'shell.openRecordTypeHints').length).toBe(1);
  });
});

describe('the Coasys Core cartridge', () => {
  it('is built into a bundle of its own beside the others', () => {
    const bundle = cartridgeBundles().find((b) => b.id === 'coasys-core');
    expect(bundle).toBeDefined();
    expect(cartridgeBundles().map((b) => b.id)).toEqual(expect.arrayContaining(['coasys', 'coasys-next']));
  });

  it('carries Glow in both looks, dark first', () => {
    expect(coasysCore.theme?.id).toBeDefined();
    expect(coasysCore.themes?.map((t) => t.id)).toContain('coasys-glow-light');
  });

  it('shares Coasys’s record types under Coasys’s namespace', () => {
    for (const shape of coasysCore.shapes) {
      expect((shape.manifest as { namespace?: string }).namespace).toBeTruthy();
    }
  });
});

describe('the Coasys Core calls', () => {
  const bar = json(coasysCoreApp);
  const space = json(coasysCoreSpace);

  it('puts one Call button on the bar, live while a call runs', () => {
    expect(bar).toContain('modules.call.liveCalls');
    expect(bar).toContain("'Call, live' : 'Call'");
    expect(bar).toContain("'Live' : 'Call'");
    expect(bar).toContain('right');
  });

  it('keeps its own state in the space', () => {
    const locals = (coasysCoreSpace as unknown as { $localState: Record<string, unknown> }).$localState;
    expect(Object.keys(locals)).toEqual(expect.arrayContaining(['callSummary']));
    expect(Object.keys(locals)).not.toContain('callKept');
  });

  it('lists Start a call, the live call with Join and earlier calls with Open', () => {
    for (const text of [
      'Start a call',
      'modules.call.startCall',
      'Join',
      'modules.call.continueCall',
      'Earlier',
      'Open',
    ])
      expect(space).toContain(text);
    expect(space).toContain('waiting');
    expect(space).toContain('kept');
  });

  it('draws the call on the left: tiles, the transcript, controls and Leave', () => {
    for (const text of [
      'call.tile',
      'modules.call.tiles',
      'transcribe.transcriptFeed',
      'modules.call.toggleAudio',
      'modules.call.toggleVideo',
      'modules.call.toggleScreenShare',
      'modules.transcribe.toggle',
      'modules.call.leave',
      'Leave',
    ])
      expect(space).toContain(text);
  });

  it('draws the suggestions on the right with Keep and Skip', () => {
    for (const text of [
      'Suggestions',
      'modules.transcribe.acceptProposal',
      'modules.transcribe.rejectProposal',
      'Keep',
      'Skip',
      'Added: ',
    ])
      expect(space).toContain(text);
  });

  it('ends in a short summary that closes back to the canvas', () => {
    for (const text of ['Call ended', 'still waiting', 'Close']) expect(space).toContain(text);
  });

  it('shows the summary only while the call just left is in the address, so closing from the bar ends it', () => {
    const summary = ((callRight.props?.then as Node).props as { condition: unknown }).condition;
    const at = (call: string | undefined, left = 'call-1') =>
      answer(summary, {
        local: { callSummary: left },
        modules: { call: { active: false } },
        navigation: { params: call ? { call } : {} },
      });
    expect(at('call-1')).toBe(true);
    expect(at(undefined)).toBe(false);
    // A call reached by a link or Back is shown as itself, also one this agent was never in.
    expect(at('call-2')).toBe(false);
    expect(at('call-1', '')).toBe(false);
  });

  it('stays on the canvas when a call starts: no call page, no floating call window', () => {
    expect(coasysCoreSpace.meta?.callsInPlace).toBe(true);
  });

  it('shows one thing on the right: opening the call, the settings or a card clears the others', () => {
    // The Call button clears the card and the settings.
    const button = json(callButton);
    for (const param of ['"card"', '"cardType"', '"settings"']) expect(button).toContain(param);
    // Settings clears the card and the call's list; a card clears the settings and the call's list.
    const settings = json(openSettings('about'));
    for (const param of ['"card"', '"right"']) expect(settings).toContain(param);
    expect(json(canvasGraph.props)).toContain('["settings",null]');
    expect(json(canvasGraph.props)).toContain('["right",null]');
    // A call this agent is in keeps its panel only while neither is open.
    expect(json(callRight)).toContain("!navigation.params.card && (navigation.params.settings ?? '') == ''");
  });

  it('says Heard alone on a suggestion with no other fields, never a stray leading dot', () => {
    const text = json(callRight);
    expect(text).not.toContain('"· Heard"');
    expect(text).toContain("count(proposal.fields) > 1 ? '· Heard' : 'Heard'");
  });

  it('shares one panel helper between the call and the space', () => {
    const calls = readFileSync(new URL('./space/call.ts', import.meta.url), 'utf8');
    const panels = readFileSync(new URL('./space/panels.ts', import.meta.url), 'utf8');
    for (const source of [calls, panels]) expect(source).not.toMatch(/const panel = /);
  });
});

describe('views on the bar', () => {
  it('draws the space’s placed views after DNA, each with a menu to move or remove it', () => {
    expect(json(coasysCoreApp)).toContain('placedViews');
    const text = json(barViews);
    for (const label of ['Move left', 'Move right', 'Remove from the bar']) expect(text).toContain(label);
    expect(text).toContain('ops.core.placeView');
    expect(text).toContain('ops.core.removePlacedView');
    // Only someone who may change the space is offered the menu.
    expect(text).toContain('canAdministerCurrentSpace');
  });

  it('opens a view as a panel, and can make it a page, remembered on this device', () => {
    const text = json(mountedView);
    expect(text).toContain('Open as page');
    expect(text).toContain('Back to a panel');
    expect(text).toContain(`"persist":"${VIEW_PAGES_KEY}"`);
    expect(text).toContain('$setLocal');
    // One view slot, so a view keeps its state when it changes between panel and page.
    expect([...walk(mountedView)].filter(({ node }) => node.type === '$viewSlot')).toHaveLength(1);
  });

  it('puts the mounted view into the space beside the DNA panel', () => {
    expect(coasysCoreSpace.children).toContain(mountedView);
  });

  it('offers “Add to the bar” in the DNA panel’s list of views and in the bar’s settings', () => {
    expect(json(dnaPanel)).toContain('Add to the bar');
    expect(json(barSection)).toContain('Add to the bar');
    expect(json(barSection)).toContain('Move up');
  });
});

describe('a space’s settings', () => {
  it('has About, People, Rules, Calls, The bar, Inside and Leave or delete', () => {
    expect(SECTIONS.map((s) => s.label)).toEqual([
      'About',
      'People',
      'Rules',
      'Calls',
      'The bar',
      'Inside',
      'Leave or delete',
    ]);
    const text = json(settingsPanel);
    for (const { key } of SECTIONS) expect(text).toContain(`navigation.params.settings == '${key}'`);
  });

  it('reuses WE’s own sections rather than writing them again', () => {
    const text = json(settingsPanel);
    // The members list, the invite link and the rules are the shell's own parts, which carry these words.
    for (const words of ['Members', 'Roles', 'Interpret new calls automatically']) expect(text).toContain(words);
  });

  it('lists the spaces inside this one and the ones it is inside, each with Take out', () => {
    const inside = json(insideSection);
    expect(inside).toContain('find(shell.holarchy.spaces, { id: space.id }).inside');
    expect(inside).toContain('find(shell.holarchy.spaces, { id: space.id }).insideOf');
    expect(inside).toContain('find(shell.spaces, { id: inner }).name');
    expect(inside).toContain('Take out');
    // Cutting a link names the child first, then the parent, whichever list the row is in.
    expect(inside).toContain('{"$invoke":"weApp.spaces.takeSpaceOut","args":[{"$":"inner"},{"$":"space.id"}]}');
    expect(inside).toContain('{"$invoke":"weApp.spaces.takeSpaceOut","args":[{"$":"space.id"},{"$":"outer"}]}');
  });

  it('says what putting a space inside shares, and that it can be joined only for a shared space', () => {
    const inside = json(insideSection);
    const shared =
      "Everyone in the space you pick will see this space's name, picture and description, and can join it.";
    const local = "Everyone in the space you pick will see this space's name, picture and description.";
    expect(inside).toContain(shared);
    expect(inside).toContain(local);
    expect(inside).toContain("space.kind == 'shared'");
    const note = [...walk(insideSection)].find(
      (n) => n.node.type === '$if' && json(n.node.props?.condition).includes('space.kind'),
    );
    expect(note?.node.props).toMatchObject({
      condition: { $: "space.kind == 'shared'" },
      then: { children: [shared] },
      else: { children: [local] },
    });
    expect(inside).not.toContain('Pick the space to put this one inside');
  });

  it('opens a picker of the other spaces, and puts this one inside the one picked', () => {
    const inside = json(insideSection);
    expect(insideSection.$localState).toHaveProperty('picking');
    expect(inside).toContain('Put this space inside');
    expect(inside).toContain("filter(shell.spaces, { kind: ['personal', 'shared'] })");
    expect(inside).toContain('"$invoke":"weApp.spaces.putSpaceInside","args":[{"$":"space.id"},{"$":"candidate.id"}]');
    // Not itself, and not a space already linked to it either way.
    expect(inside).toContain('candidate.id != space.id');
    expect(inside).toContain('indexOf(find(shell.holarchy.spaces, { id: space.id }).insideOf, candidate.id) < 0');
    expect(inside).toContain('indexOf(find(shell.holarchy.spaces, { id: space.id }).inside, candidate.id) < 0');
    expect(inside).toContain('"$setLocal":"picking","value":false');
  });

  it('is opened from the space’s menu in the path: settings, invite and leave', () => {
    const text = json(coasysCoreApp);
    for (const label of ['Space settings', 'Invite people', 'Leave']) expect(text).toContain(label);
    expect(text).toContain('"args":["settings","people"]');
    expect(text).toContain('"args":["settings","leave"]');
    // The app draws the panel, because the parts it reuses read `shell.spaces`, which a space template cannot.
    expect(text).toContain('Space settings');
    expect(json(coasysCoreSpace)).not.toContain('Space settings');
  });
});

describe('the holarchy', () => {
  const home = json(spacesHome);

  it('draws the person’s spaces from the host’s picture, with a ribbon for each “inside”', () => {
    expect(home).toContain('shell.holarchy.spaces');
    expect(home).toContain('shell.holarchy.lines');
    expect(home).toContain('line.paths[2]');
  });

  it('lights a pressed space with an Open pill and the count of spaces inside, and opens it as a zoom', () => {
    expect(home).toContain('Spaces inside: ');
    expect(home).toContain('"$invoke":"shell.enterSpace"');
    // The picture grows from the orb going in, and the others fade.
    expect(home).toContain('scale(7)');
    expect(home).toContain('"transformOrigin"');
    expect(home).toContain(`${ZOOM_MS}ms`);
  });

  it('ends each ribbon at the ring edge, and draws a halo and a larger orb on the lit one', () => {
    // Orbs are sized in the plane's own units, so the ribbon (stage units) and the ring meet exactly.
    expect(home).toContain('cqw');
    expect(home).toContain('radial-gradient');
    expect(home).toContain('scale(1.16)');
  });

  it('says Live only beside the space on screen, while a call runs in it', () => {
    expect(home).toContain('Live');
    expect(home).toContain('count(modules.call.liveCalls) > 0');
  });

  it('enters the space before it hides the picture, so the stage is there to zoom, then fades over the canvas', () => {
    const enter = home.indexOf('"shell.enterSpace"');
    const hide = home.indexOf(`"$setLocal":"${SHOW_SPACES}","value":""`);
    expect(enter).toBeGreaterThan(-1);
    expect(hide).toBeGreaterThan(enter);
    expect(home).toContain(`opacity ${HANDOVER_MS}ms ease ${ZOOM_MS}ms`);
  });

  it('plays the zoom back from the space on screen when the holarchy comes back (`arriving`)', () => {
    expect(home).toContain('shell.holarchy.arriving');
    // At rest the origin stays on the lit orb (the one pressed, else the space on screen), so it does not jump
    // to the centre when the zoom ends.
    expect(home).toContain(
      "(local.picked ? local.picked : (navigation.segments[0] == 'space' ? shell.holarchy.current : ''))",
    );
    expect(home).toContain("'50% 50%'");
  });

  it('keeps the dashed “+ new or join” at the foot, and asks the host for the sheet', () => {
    expect(home).toContain('+ new or join');
    expect(home).toContain('"weApp.chrome.setCreateSpaceOpen"');
  });

  it('has the logo and the path’s first crumb open it, and a crumb for the space this one is inside', () => {
    const app = json(coasysCoreApp);
    expect(app).toContain(`"$setLocal":"${SHOW_SPACES}","value":{"$":"shell.holarchy.current"}`);
    // The way back plays the zoom in reverse: the host names the space on screen as arriving.
    expect(app).toContain('"$invoke":"shell.showHolarchy"');
    expect(app).toContain('shell.holarchy.current');
    expect(app).toContain('insideOf');
    expect(app).toContain('"navigation.navigateToSpace"');
  });
});

describe('the new-space sheet', () => {
  const sheet = json(newSpaceSheet);

  it('is the cartridge’s create-space dialog', () => {
    expect(coasysCore.createSpace).toBe(newSpaceSheet);
    expect(newSpaceSheet.type).toBe('we-modal');
  });

  it('has two cards: start a space and join one', () => {
    for (const label of [
      'Start a space',
      'Join a space',
      'Kind of group',
      'Paste the link here',
      'Start space',
      'Join space',
    ])
      expect(sheet).toContain(label);
  });

  it('starts a space with WE’s create, then puts it inside the space on screen only if turned on', () => {
    expect(sheet).toContain('"weApp.spaces.createSpace"');
    expect(sheet).toContain('"weApp.spaces.putSpaceInside"');
    expect(sheet).toContain('local.inside && ');
  });

  it('starts with “Inside” off, and says what is shared while it is on', () => {
    expect(newSpaceSheet.$localState).toMatchObject({ inside: { type: 'boolean', initial: false } });
    // The sheet makes a hidden, shared space, so the footnote always says it can be joined.
    expect(sheet).toContain("will see this space's name, picture and description, and can join it.");
    expect(sheet).toContain('Everyone in ');
    expect(sheet).toContain('spaceSettings.currentSpace.name');
    const note = [...walk(newSpaceSheet)].find(
      (n) => n.node.type === '$if' && json(n.node.props?.condition) === '{"$":"local.inside"}',
    );
    expect(json(note?.node.props?.then)).toContain('Everyone in ');
  });

  it('floats over the holarchy, faded behind it, with no dark scrim and no frame', () => {
    expect(sheet).toContain('--we-theme-modal__backdrop-fill');
    expect(sheet).toContain('var(--we-role-page) 35%, transparent');
    expect(sheet).toContain('"--we-modal-sized-fill":"transparent"');
  });

  it('asks before Escape or the backdrop throw away what was typed, and not when nothing was', () => {
    // The sheet's own close is the guard's `$if`, which reads `dirty` when it fires; the buttons that finish the job close unasked.
    const close = newSpaceSheet.props?.close as { $if: { condition: { $: string }; then: unknown; else: unknown } };
    expect(close.$if.condition.$).toContain('local.name');
    expect(close.$if.condition.$).toContain('local.description');
    expect(close.$if.condition.$).toContain('local.link');
    expect(close.$if.else).toEqual({ $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] });
    expect(newSpaceSheet.$localState).toHaveProperty('confirmDiscardOpen');
    expect(sheet).toContain('Discard');
    // A link the host filled in is not the person's work.
    const dirty = (local: Record<string, unknown>, joinSpaceLink: string) =>
      answer({ $: close.$if.condition.$ }, { local, weApp: { chrome: { joinSpaceLink } } });
    expect(dirty({ name: '', description: '', link: 'we://x' }, 'we://x')).toBeFalsy();
    expect(dirty({ name: '', description: '', link: 'we://y' }, 'we://x')).toBeTruthy();
    expect(dirty({ name: 'Garden', description: '', link: '' }, '')).toBeTruthy();
    expect(dirty({ name: '', description: '', link: '' }, '')).toBeFalsy();
  });

  it('joins with the host’s join, which asks the person first', () => {
    expect(sheet).toContain('"navigation.joinSpace"');
  });
});

/** Answer an expression prop against a made-up world, with the real function library. */
function answer(prop: unknown, roots: Record<string, unknown>): unknown {
  return evaluateExpression(parseExpression((prop as { $: string }).$), {
    root: (name: string) => ({ bound: name in roots, value: roots[name] }),
    call: (name: string, args: unknown[]) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });
}

describe('the kind chips', () => {
  const chips = [...walk(kindChips)].map(({ node }) => node).filter((node) => node.type === 'we-button');
  const pressed = (chip: Node, hide: string | undefined) => {
    const click = chip.props?.onClick as { args: [string, { $: string }] };
    return answer(click.args[1], { navigation: { params: hide === undefined ? {} : { hide } } });
  };

  it('writes the kinds left hidden, never `true`: `||` answers a boolean in the expression language', () => {
    expect(chips).toHaveLength(3);
    expect(pressed(chips[0], undefined)).toBe('DiscussionTopic');
    expect(pressed(chips[1], 'DiscussionTopic')).toBe('DiscussionTopic,Question');
    expect(pressed(chips[2], 'DiscussionTopic,Question')).toBe('DiscussionTopic,Question,ActionItem');
  });

  it('clears the param when the last hidden kind is shown again', () => {
    expect(pressed(chips[0], 'DiscussionTopic')).toBeNull();
    expect(pressed(chips[1], 'DiscussionTopic,Question')).toBe('DiscussionTopic');
  });
});

describe('a kind’s name in the Core app', () => {
  const name = (kind: string, displays: Record<string, { label?: string }>) =>
    answer({ $: coreKindLabel(`'${kind}'`) }, { recordTypes: { displays } });

  it('is the Core word where the space’s record type declares no label, as in a space Coasys set up', () => {
    // The record catalogue labels a type that declares none with its class name.
    expect(name('DiscussionTopic', { DiscussionTopic: { label: 'DiscussionTopic' } })).toBe('Topic');
    expect(name('ActionItem', { ActionItem: { label: 'ActionItem' } })).toBe('Action item');
    expect(name('ActionItem', {})).toBe('Action item');
    expect(name('Question', { Question: { label: 'Question' } })).toBe('Question');
  });

  it('is the label the space declares, where it declares one: a community’s rename wins', () => {
    expect(name('DiscussionTopic', { DiscussionTopic: { label: 'Agenda point' } })).toBe('Agenda point');
  });

  it('is the kit’s name for a note', () => {
    expect(name('CollectionBlock', {})).toBe('Note');
  });
});

describe('a view’s button on the bar', () => {
  it('opens or closes with one `$if`, not two that the first one’s write can undo', () => {
    const buttons = [...walk(barViews)]
      .map(({ node }) => node)
      .filter((node) => node.type === 'we-button' && json(node.props?.onClick).includes('"mount"'));
    expect(buttons).toHaveLength(1);
    const handlers = buttons[0].props?.onClick as { $if?: { condition: unknown; then: unknown; else?: unknown } }[];
    // Handlers in a list run in order and each reads the state the one before left: a second `$if` on the
    // opposite condition would see a view just closed as closed, and open it again.
    expect(handlers).toHaveLength(1);
    expect(handlers[0].$if?.then).toMatchObject({ args: ['left', null] });
    expect(handlers[0].$if?.else).toHaveLength(3);
  });
});

describe('the holarchy picture over a space', () => {
  const over = (flag: string, current: string) =>
    answer({ $: SPACES_OVER }, { local: { [SHOW_SPACES]: flag }, shell: { holarchy: { current } } });

  it('is over the space it was pulled up over, and only while that space is still on screen', () => {
    expect(over('garden', 'garden')).toBe(true);
    // A space made or joined from the sheet is gone to by address: the flag it cannot write no longer matches.
    expect(over('garden', 'riverside')).toBe(false);
    expect(over('', 'garden')).toBe(false);
    expect(over('', '')).toBe(false);
  });

  it('is not asked by the sheet: the host mounts it outside the app, where the flag is not in scope', () => {
    expect(json(newSpaceSheet)).not.toContain(SHOW_SPACES);
  });
});

describe('a space’s rules in its settings', () => {
  it('read the space’s roles, which the rule builder offers as who a rule is about', () => {
    expect(rulesPart.$queries).toMatchObject({ roles: { entity: 'Role' } });
    expect(json(rulesPart)).toContain('local.roles');
    expect([...walk(settingsPanel)].some(({ node }) => node === rulesPart)).toBe(true);
  });
});

describe('review fixes', () => {
  const world = (extra: Record<string, unknown>) => ({
    modules: { call: { active: false, callRecordId: '' }, transcribe: { unconfirmedIds: [] } },
    navigation: { params: {}, templateSegments: [] },
    weApp: { layout: { narrowWindow: false } },
    local: {},
    ...extra,
  });
  const expr = (s: string) => ({ $: s });

  it('shows the DNA button only on the Core space template, however it was installed', () => {
    const gate = [...walk(coasysCoreApp)].find(
      ({ node }) => node.type === '$if' && json(node.props?.condition).includes('currentSwitcherId'),
    )!.node.props!.condition;
    const on = (template: string) =>
      answer(gate, {
        navigation: { segments: ['space', 'riverside'] },
        local: { showSpaces: '' },
        shell: { holarchy: { current: 'riverside' } },
        appearance: { currentSwitcherId: template },
      });
    // The id the bundle really gives its space template: the piece the cartridge is built into, under the
    // bundle's id as installing writes it (`bundlePieceId`), and as the switcher spells a space's copy of it.
    const bundle = cartridgeBundles().find((b) => b.id === 'coasys-core')!;
    const piece = bundle.templates!.find((t) => t.meta.name === coasysCoreSpace.meta.name)!;
    const installed = bundlePieceId(bundle.id, piece.id);
    expect(installed).toBe('coasys-core--space');
    for (const id of [coasysCoreSpace.id, installed, `space::${coasysCoreSpace.id}`, `space::${installed}`])
      expect(on(id), id).toBe(true);
    // Other templates, including ones whose ids merely end alike.
    for (const id of [
      'coasys-space',
      'coasys--space',
      'other--space',
      'xcoasys-core--space',
      'coasys-core--space2',
      '',
    ])
      expect(on(id), id).toBe(false);
  });

  it('keeps the placed views inside the bar by scrolling them', () => {
    expect(json(coasysCoreApp)).toContain('"overflowX":"auto"');
  });

  it('lets the settings column shrink instead of holding a 320px minimum', () => {
    expect(json(coasysCoreSettings)).not.toContain('"minWidth":"320px"');
  });

  it('sizes Arrange children from each card’s own box', () => {
    expect(json(canvasGraph)).toContain('"sizeFrom":{"width":"data.canvasWidth","height":"data.canvasHeight"}');
  });

  it('puts a kind in the history and drops the draft only after the write was kept', () => {
    const text = json(dnaEditor);
    expect(text).toContain('"navigation.setParam","args":["kind",{"$":"k.name"},{"push":true}]');
    expect(text).toContain('"$setLocal":"dnaSaving"');
    expect(text).toContain('local.dnaPending == 1 && local.dnaKey ==');
    expect(text).not.toContain('result &&');
    expect(text).toContain('local.dnaText == local.dnaSaving');
  });

  it('keeps a second draft when the first save comes back after the second blur', async () => {
    const blur = [...walk(dnaEditor)]
      .map(({ node }) => node.props?.onBlur)
      .find((handler) => handler && json(handler).includes("'name:' + kind.name"));
    const state: Record<string, unknown> = { dnaKey: '', dnaText: '', dnaSaving: '', dnaPending: 0 };
    const local = Object.fromEntries(Object.keys(state).map((name) => [name, () => state[name]]));
    const $localSetters = Object.fromEntries(
      Object.keys(state).map((name) => [name, (value: unknown) => (state[name] = value)]),
    );
    const saves: Array<(kept: boolean) => void> = [];
    const stores = { shell: { updateRecordType: () => new Promise<boolean>((done) => saves.push(done)) } };
    const run = resolveProp(blur, stores, { $local: local, $localSetters, kind: { name: 'Q', shapeId: 's1' } }) as (
      event: unknown,
    ) => void;
    const settle = () => new Promise((done) => setTimeout(done, 0));

    state.dnaKey = 'name:Q';
    state.dnaText = 'A';
    run({});
    state.dnaText = 'B';
    run({});
    expect(saves).toHaveLength(2);

    saves[0](true);
    await settle();
    // The first save kept A; what is typed now is B, whose own save is still out.
    expect(state.dnaKey).toBe('name:Q');
    expect(state.dnaText).toBe('B');

    saves[1](true);
    await settle();
    expect(state.dnaKey).toBe('');
    expect(state.dnaPending).toBe(0);
  });

  it('draws the placement the canvas draws: the latest, the highest id among equals, never a tiered one', () => {
    const rows = [
      { id: 'a', node: 'n', updatedAt: 5, tier: '' },
      { id: 'c', node: 'n', updatedAt: 5, tier: '' },
      { id: 'z', node: 'n', updatedAt: 9, tier: 'wide' },
      { id: 'b', node: 'other', updatedAt: 9 },
    ];
    const placed = answer(expr(PLACED), { local: { cardPlacements: rows }, row: { id: 'n' } }) as { id: string };
    expect(placed.id).toBe('c');
  });

  it('counts only the suggestions of this call that this window kept, once each', () => {
    const extracted = [{ id: 'x' }, { id: 'y' }, { id: 'u' }];
    const w = world({
      local: { thisCall: [{ extracted }] },
      // `u` is still waiting; `elsewhere` is another call's. A Keep that was cancelled and then confirmed lists `x` once.
      modules: { call: { active: true }, transcribe: { unconfirmedIds: ['u'], keptIds: ['x', 'u', 'elsewhere'] } },
    });
    expect(answer(expr(`count(${KEPT_BY_HAND})`), w)).toBe(1);
    // `y` was written and nobody here kept it: it is only said to be added.
    expect(answer(expr(`count(${BY_ITSELF})`), w)).toBe(1);
    expect(json(callRight)).not.toContain('callKept');
  });

  it('keeps the call reachable: a shut panel stays shut, a card or the left panel is not covered', () => {
    const active = (params: Record<string, unknown>, narrow = false, extra: Record<string, unknown> = {}) =>
      world({
        modules: { call: { active: true, callRecordId: 'r' }, transcribe: { unconfirmedIds: [] } },
        navigation: { params: { call: 'r', ...params }, templateSegments: [] },
        weApp: { layout: { narrowWindow: narrow } },
        ...extra,
      });
    expect(answer(expr(RIGHT_WANTED), active({}))).toBe(true);
    expect(answer(expr(RIGHT_WANTED), active({}, true))).toBe(false);
    expect(answer(expr(RIGHT_WANTED), active({ suggest: 'shut' }))).toBe(false);
    expect(answer(expr(RIGHT_WANTED), active({ suggest: 'open' }, true))).toBe(true);
    expect(answer(expr(LEFT_SHOWN), active({}))).toBe(true);
    expect(answer(expr(LEFT_SHOWN), active({ left: 'dna' }))).toBe(false);
    const page = { navigation: { params: { call: 'r' }, templateSegments: ['page'] } };
    expect(answer(expr(LEFT_SHOWN), active({}, false, page))).toBe(false);
    expect(answer(expr(LEFT_SHOWN), active({ suggest: 'open' }, true))).toBe(false);
    // Leaving clears the choice, so the next call starts from the width of the window.
    expect(json(callLeft)).toContain('"args":["suggest",null]');
    expect(coasysCoreSpace.children).toContain(callDock);
  });

  it('shows the call dock over the holarchy, in a call, and only there', () => {
    const inCall = (over: boolean, active = true, extra: Record<string, unknown> = {}) =>
      world({
        local: { [SHOW_SPACES]: over ? 'here' : '' },
        shell: { holarchy: { current: 'here' } },
        modules: { call: { active, callRecordId: 'r' }, transcribe: { unconfirmedIds: [] } },
        navigation: { params: { call: 'r', left: 'dna' }, templateSegments: [] },
        weApp: { layout: { narrowWindow: false } },
        ...extra,
      });
    // The holarchy is over the space and the bar's Call button: the dock is the way to Leave.
    expect(answer(expr(DOCK_OVER_SPACES), inCall(true))).toBe(true);
    // The one in the space stays mounted, under the picture: the space cannot read the holarchy.
    expect(json(coasysCoreSpace)).not.toContain('shell.holarchy');
    // Back on the canvas the dock under the picture is the one drawn, and the one over it is not.
    expect(answer(expr(DOCK_OVER_SPACES), inCall(false))).toBe(false);
    expect(answer(expr(DOCK_SHOWN), inCall(false))).toBe(true);
    // Not in a call: no dock either way.
    expect(answer(expr(DOCK_OVER_SPACES), inCall(true, false))).toBe(false);
    // Mounted in the app after the holarchy, above it.
    const app = (coasysCoreApp.children as Node[])[0] as { props: { then: { children: unknown[] } } };
    const drawn = app.props.then.children;
    expect(drawn.indexOf(callDockOverSpaces)).toBeGreaterThan(drawn.indexOf(spacesHome));
    expect(json(callDockOverSpaces)).toContain('"position":"fixed","bottom":"12px","left":"12px","zIndex":"modal"');
  });
});
