/**
 * Which panels are on screen: the shell's, the section's, and the route filter over both.
 *
 * Both decisions here fail invisibly. A section's panel outranking the shell's would rearrange an
 * interface that never asked for it, and a route filter that drops a panel it should have kept
 * *unregisters* the dock — so its scroll position, its subscriptions and wherever it had been
 * dragged are destroyed and rebuilt, which reads as a rendering glitch rather than as a filter
 * being wrong. Neither needs a router to decide, so neither needs one to test.
 */
import { activePanels } from '@shared/panelScope';
import { type DockEntry, dockFrame } from '@shared/registries/dockRegistry';
import { panelContent } from '@shared/registries/panelContents';
import type { TemplatePanel } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const panel = (id: string, route?: string | string[]): TemplatePanel => ({ id, ...(route ? { route } : {}) });
const ids = (panels: readonly TemplatePanel[]) => panels.map((p) => p.id);

describe('the panels on screen', () => {
  it('keeps an unscoped panel on every route', () => {
    // What makes a panel a panel rather than a region of a page: it survives navigation.
    const shell = [panel('transcript'), panel('calls')];

    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'canvas']))).toEqual(['transcript', 'calls']);
    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'tasks']))).toEqual(['transcript', 'calls']);
  });

  it('drops one scoped to a segment that is not in the path', () => {
    const shell = [panel('inspector', 'canvas'), panel('calls')];

    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'tasks']))).toEqual(['calls']);
    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'canvas']))).toEqual(['inspector', 'calls']);
  });

  it('takes a list of segments, for two pages and not the third', () => {
    /*
      The gap a single segment left. What people reached for instead was the same `id` declared
      twice under two routes — which happens to work, since exactly one survives this filter and the
      dock id is stable, but it is one panel written down twice for the copies to disagree later.
    */
    const shell = [panel('inspector', ['canvas', 'tasks'])];

    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'canvas']))).toEqual(['inspector']);
    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'tasks']))).toEqual(['inspector']);
    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'events']))).toEqual([]);
  });

  it('lets the shell overrule a section that claims the same id', () => {
    // A section is portable — it renders inside interfaces it knows nothing about — so what it says
    // about the screen is a suggestion, and the interface that owns the screen decides.
    const shell = [panel('inspector')];
    const view = [panel('inspector'), panel('legend')];

    const result = activePanels(shell, view, ['space', 'abc', 'graph']);

    expect(ids(result)).toEqual(['legend', 'inspector']);
    expect(result.filter((p) => p.id === 'inspector')).toHaveLength(1);
  });

  it('applies the route filter to a section’s panels too', () => {
    const view = [panel('legend', 'graph'), panel('stray', 'canvas')];

    expect(ids(activePanels([], view, ['space', 'abc', 'graph']))).toEqual(['legend']);
  });

  it('rides the app’s panels under the interface’s — the chrome every page is inside', () => {
    // The app declares what exists in and out of every space: the AI chats are the first of these.
    const shell = [panel('calls')];
    const app = [panel('chat-global'), panel('chat-space')];

    expect(ids(activePanels(shell, undefined, ['space', 'abc', 'canvas'], app))).toEqual([
      'chat-global',
      'chat-space',
      'calls',
    ]);
  });

  it('lets the space keep the last word on an id the app also declares', () => {
    const shell = [{ ...panel('chat-global'), title: "the space's" }];
    const app = [{ ...panel('chat-global'), title: "the app's" }, panel('chat-space')];

    const result = activePanels(shell, undefined, ['space', 'abc', 'canvas'], app);

    expect(ids(result)).toEqual(['chat-space', 'chat-global']);
    expect(result.find((p) => p.id === 'chat-global')?.title).toBe("the space's");
  });

  it('lets an app panel outrank a section’s, as the shell does', () => {
    const shell = [panel('calls')];
    const view = [panel('chat-global'), panel('legend')];
    const app = [panel('chat-global')];

    expect(ids(activePanels(shell, view, ['space', 'abc', 'canvas'], app))).toEqual(['legend', 'chat-global', 'calls']);
  });
});

/**
 * A panel's frame and its contents have different authors, so they get different grants.
 *
 * The frame is chrome — its grip, its snap menu and its reset name `chrome-only` members, which the
 * space tier does not have. Its contents are the template's. Rendered as one tree through the chrome
 * bag, as it was, a template's panel node could name `runtimeStore`, `editorStore` and every other
 * chrome-only member: an escalation reached by *declaring a panel*, which is the one thing
 * `templateSurface` exists to prevent.
 *
 * Asserted on what the frame wraps, because the alternative is asserting about grants a render would
 * have to be mounted to observe.
 */
describe('a template panel’s contents', () => {
  it('are wrapped in a body the host renders with the template’s own bag', () => {
    const frame = dockFrame(
      { id: 'template:interpretation', moduleId: 'template', edge: 'edge:interpretation' } as unknown as DockEntry,
      { type: 'TemplatePanelBody', props: { panelId: 'interpretation' } },
    );

    // The frame holds a slot; what it shows is the panel host's to draw, once — see `PanelHost`.
    expect(JSON.stringify(frame)).toContain('"type":"PanelSlot"');
    const json = JSON.stringify(panelContent('template:interpretation'));
    expect(json).toContain('TemplatePanelBody');
    // The id, not the node: a node passed as a prop goes through the prop resolver on the way in,
    // and freezes the declaration at the moment the frame was registered.
    expect(json).toContain('"panelId":"interpretation"');
  });

  it('the frame itself still names the chrome-only members it needs', () => {
    // The other half of the split: taking chrome grants away from the *frame* would break the grip
    // and the position menu, which is why the fix is two bags rather than one demotion.
    const frame = dockFrame(
      { id: 'template:interpretation', moduleId: 'template', edge: 'edge:interpretation' } as unknown as DockEntry,
      { type: 'TemplatePanelBody', props: { panelId: 'interpretation' } },
    );

    expect(JSON.stringify(frame)).toContain('weApp.layout.beginDockMove');
  });
});

/**
 * A module's presentation is a default, not a monopoly.
 *
 * An interface that wants a module's panel arranged differently used to have one option: hand-write
 * a replacement and declare it as a panel of its own. Then both were on screen — and since pressing
 * record anywhere opens the module's panel, the workshop template showed two transcripts of the
 * same call the moment recording started.
 *
 * A declaration carrying **both** `module` and `node` means "that module's panel, arranged here".
 * The module keeps whether it is open and how big; only the contents move.
 */
describe('a module panel the interface supplies', () => {
  it('is not registered as a second panel of its own', () => {
    // `activePanels` passes it through — it is a panel of this interface — but the shell's authored
    // registration filters on `node && !module`, which is what keeps the count at one.
    const supplied = { id: 'transcript', module: 'transcribe', node: { type: 'Column' } } as TemplatePanel;

    const authored = activePanels([supplied], undefined, ['space', 'abc', 'canvas']).filter(
      (panel) => panel.node && !panel.module,
    );

    expect(authored).toEqual([]);
  });

  it('is addressed by module, so the module’s own frame can find it', () => {
    const supplied = { id: 'transcript', module: 'transcribe', node: { type: 'Column' } } as TemplatePanel;

    const byModule = activePanels([supplied], undefined, ['space', 'abc', 'canvas']).find(
      (panel) => panel.module === 'transcribe' && panel.node,
    );

    expect(byModule?.id).toBe('transcript');
  });
});
