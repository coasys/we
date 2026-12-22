/**
 * The workflow editor as the kit's Workflows page draws it, over a draft the page holds itself.
 *
 * Rendered with the real renderer and the real `requirements` catalog functions, against a bag holding
 * only what the page reads: so a change made through the page is the command the catalog applies, a
 * refused one keeps its form open and says why, and the steps it draws keep their place while one of
 * them changes — the drawn rows carry ids, and a list keeps a row by its id.
 */
import { hostSourceBag } from '@shared/sources';
import { workflowDraftOpen } from '@shared/sources/workflowEdit';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { FLOWS_LOCALS, workflowsPage } from '@we/template-kit';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

/** The page over a draft; `locals` start it elsewhere than the lanes (`flowView: 'steps'`). */
function mount(locals: Record<string, { type: string; initial: unknown }> = {}) {
  const node: SchemaNode = {
    type: 'Column',
    $localState: {
      ...FLOWS_LOCALS,
      flowView: { type: 'string', initial: 'steps' },
      ...locals,
      workflowEdit: {
        type: 'object',
        initial: workflowDraftOpen({ preset: 'review', label: 'Design review' }) as unknown as Record<string, unknown>,
      },
    },
    children: [workflowsPage({})],
  };
  const stores = {
    $sources: hostSourceBag(),
    workflows: { workflowsAvailable: true, list: [], listStatus: { state: 'ready' }, capabilities: null, details: {} },
    vocabulary: { involvementKinds: [] },
    spaceSettings: { canAdministerCurrentSpace: true },
    workflowStore: { definitions: {} },
    navigation: { params: {} },
    recordTypes: { kinds: [], creatable: [] },
  };
  return render(() => <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (el: Element) => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
};
/** A step's name as its card draws it. */
const stepName = (root: Element, label: string) =>
  [...root.querySelectorAll('we-text')].find((t) => t.textContent === label);
const button = (root: Element, label: string) =>
  [...root.querySelectorAll('we-button')].find(
    (b) => b.getAttribute('label') === label || b.textContent?.trim() === label,
  )!;

describe('the workflow editor, on a draft the page holds', () => {
  it('draws the draft’s lanes', () => {
    const { container } = mount();
    for (const label of ['Draft', 'Review', 'Published', 'Changes']) expect(stepName(container, label)).toBeTruthy();
  });

  it('keeps every other step while one is renamed', async () => {
    const { container } = mount();
    const before = ['Review', 'Published', 'Changes'].map((label) => stepName(container, label));

    // The first step's pencil opens its form.
    await click(
      [...container.querySelectorAll('we-button')].filter(
        (b) => (b as unknown as { label: string }).label === 'Edit this step',
      )[0],
    );
    const name = [...container.querySelectorAll('we-input')].find(
      (i) =>
        (i as unknown as { label: string }).label === 'Name' && (i as unknown as { value: string }).value === 'Draft',
    )!;
    name.dispatchEvent(new CustomEvent('change', { detail: 'Begun', bubbles: true }));
    await settle();
    await click(button(container, 'Save step'));

    expect(stepName(container, 'Begun')).toBeTruthy();
    expect(stepName(container, 'Draft')).toBeUndefined();
    const after = ['Review', 'Published', 'Changes'].map((label) => stepName(container, label));
    expect(after.map((el, i) => el === before[i])).toEqual([true, true, true]);
  });

  it('keeps a refused step’s form open, saying why, and the draft as it was', async () => {
    const { container } = mount();
    await click(
      [...container.querySelectorAll('we-button')].filter(
        (b) => (b as unknown as { label: string }).label === 'Edit this step',
      )[0],
    );
    const name = [...container.querySelectorAll('we-input')].find(
      (i) => (i as unknown as { value: string }).value === 'Draft',
    )!;
    name.dispatchEvent(new CustomEvent('change', { detail: 'Review', bubbles: true }));
    await settle();
    await click(button(container, 'Save step'));

    expect(button(container, 'Save step')).toBeTruthy();
    expect(container.textContent).toContain('There is already a step called "Review".');
    expect(stepName(container, 'Draft')).toBeTruthy();
  });

  it('opens on the diagram, and shows a step picked in it, with its ways on and its removal', async () => {
    const draft = workflowDraftOpen({ preset: 'review', label: 'Design review' })!;
    const first = draft.draft.model.lanes[0].states[0];
    const { container } = mount({
      flowView: { type: 'string', initial: 'diagram' },
      flowStep: { type: 'string', initial: first },
    });
    expect(container.textContent).toContain('Ways on from Draft');
    expect(container.textContent).toContain('main path');
    await click(button(container, 'Remove'));
    // Removed from the draft, and the pane closes on the flow's own settings.
    expect(container.textContent).not.toContain('Ways on from Draft');
    expect(container.textContent).toContain('This flow');
  });
});
