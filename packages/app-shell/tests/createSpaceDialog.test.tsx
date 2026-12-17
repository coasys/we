/**
 * WE's create-space dialog: what a space starts as, what else it begins with, the line saying what it
 * will have, and the settings behind "More options".
 *
 * Driven through the real schema and renderer, as `createSpaceServer.test.tsx` drives the form it
 * replaces, because what can go wrong is in the schema: which ids reach `createSpace`, and in which
 * order. The primitives are left un-upgraded, so the test dispatches each one's own events.
 */
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RenderSchema } from '@we/schema-solid';
import { createSpaceDialog } from '@we/template-shell';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { sharingPickerOptions } from '../src/shared/sharingOptions';

const OPTIONS = sharingPickerOptions([
  { id: 'Qm-server', name: 'server-link-language', kind: 'server', servers: ['https://link.example.org'] },
  { id: 'Qm-p2p', name: 'perspectiveDiffSync', kind: 'peer-to-peer' },
]);

const entry = (id: string, startsAs: boolean) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  description: `All about ${id}`,
  icon: 'package',
  includes: `what ${id} brings`,
  startsAs,
});
const SOCIAL_DNA = [
  entry('discussions', true),
  entry('workshop', true),
  entry('projects', false),
  entry('reading', false),
];

function renderDialog(opts: { defaults?: string[]; openedOn?: string; sharing?: typeof OPTIONS } = {}) {
  const createSpace = vi.fn(async (..._args: unknown[]) => 'new-space');
  const stores = {
    weApp: {
      spaces: {
        sharingOptions: opts.sharing ?? OPTIONS,
        defaultSharing: 'Qm-server',
        socialDna: SOCIAL_DNA,
        defaultSocialDna: opts.defaults ?? ['workshop', 'projects'],
        createSpace,
        globalDataset: null,
        globalSpaceConfigured: false,
      },
      chrome: { setCreateSpaceOpen: vi.fn(), createSpaceDna: opts.openedOn ?? '' },
    },
    navigation: { navigateToSpace: vi.fn() },
    appearance: { brand: { name: 'WE' } },
  };
  const { container } = render(() => (
    <RenderSchema node={createSpaceDialog as never} stores={stores} registry={componentRegistry as never} />
  ));
  return { container, createSpace };
}

const fire = (el: Element, type: string, detail?: unknown) =>
  el.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The "starts as" choices, by name, and the one chosen. */
const startCards = (container: HTMLElement) => [...container.querySelectorAll('[role="radio"]')];
const startCard = (container: HTMLElement, name: string) =>
  startCards(container).find((card) => card.textContent?.includes(name))!;
const chosenStart = (container: HTMLElement) =>
  startCards(container)
    .filter((card) => card.getAttribute('aria-checked') === 'true')
    .map((card) => card.querySelector('we-text')?.textContent);

/** The "also add" checkboxes, by the name they carry. */
const checkbox = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll('we-checkbox')].find((el) => (el as unknown as { label: string }).label === name)!;
const ticked = (container: HTMLElement) =>
  [...container.querySelectorAll('we-checkbox')]
    .filter((el) => (el as unknown as { checked: boolean }).checked)
    .map((el) => (el as unknown as { label: string }).label);

const createButton = (container: HTMLElement) =>
  [...container.querySelectorAll('we-button')].find(
    (el) => (el as unknown as { text: string }).text === 'Create space',
  )!;

async function create(container: HTMLElement, createSpace: ReturnType<typeof vi.fn>) {
  fire(container.querySelector('we-input')!, 'input', 'Garden');
  fire(createButton(container), 'click');
  await settle();
  expect(createSpace).toHaveBeenCalledTimes(1);
  return createSpace.mock.calls[0];
}

/** The text of the "This space will have…" box. */
const willHave = (container: HTMLElement) => {
  let box: Element = [...container.querySelectorAll('we-text')].find(
    (el) => el.textContent === 'This space will have…',
  )!;
  while (box.textContent === 'This space will have…') box = box.parentElement!;
  return box.textContent;
};

afterEach(cleanup);

describe('what a new space starts as', () => {
  it('offers the entries that give a space its look as one choice, plus nothing, and the rest as checkboxes', () => {
    const { container } = renderDialog();
    expect(startCards(container).map((card) => card.querySelector('we-text')?.textContent)).toEqual([
      'Discussions',
      'Workshop',
      'Nothing to begin with',
    ]);
    expect(
      [...container.querySelectorAll('we-checkbox')].map((el) => (el as unknown as { label: string }).label),
    ).toEqual(['Projects', 'Reading']);
  });

  it('starts with the store’s default, split between the two', async () => {
    const { container, createSpace } = renderDialog();
    expect(chosenStart(container)).toEqual(['Workshop']);
    expect(ticked(container)).toEqual(['Projects']);
    expect(willHave(container)).toContain('Workshop');
    expect(willHave(container)).toContain('Projects');

    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['workshop', 'projects']);
  });

  it('passes the one it starts as first, then what else was ticked', async () => {
    const { container, createSpace } = renderDialog();
    fire(startCard(container, 'Discussions'), 'click');
    fire(checkbox(container, 'Reading'), 'change', true);
    fire(checkbox(container, 'Projects'), 'change', false);

    expect(chosenStart(container)).toEqual(['Discussions']);
    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['discussions', 'reading']);
  });

  it('makes an empty space with nothing chosen', async () => {
    const { container, createSpace } = renderDialog();
    fire(startCard(container, 'Nothing to begin with'), 'click');
    fire(checkbox(container, 'Projects'), 'change', false);

    expect(willHave(container)).toContain('an empty space');
    const args = await create(container, createSpace);
    expect(args[9]).toEqual([]);
  });

  it('opened on one entry, starts as that one and adds nothing else', async () => {
    const { container, createSpace } = renderDialog({ openedOn: 'discussions' });
    expect(chosenStart(container)).toEqual(['Discussions']);
    expect(ticked(container)).toEqual([]);
    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['discussions']);
  });

  it('takes an entry off from the summary', async () => {
    const { container, createSpace } = renderDialog();
    const off = [...container.querySelectorAll('we-button')].find(
      (el) => (el as unknown as { label: string }).label === 'Take Workshop off',
    )!;
    fire(off, 'click');

    expect(chosenStart(container)).toEqual(['Nothing to begin with']);
    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['projects']);
  });
});

describe('more options', () => {
  const summary = (container: HTMLElement) =>
    container.querySelector('[aria-expanded]')!.textContent!.replace('More options', '').trim();
  const select = (container: HTMLElement, label: string) =>
    [...container.querySelectorAll('we-select')].find((el) => (el as unknown as { label: string }).label === label);

  it('stays closed behind a line saying what will happen', () => {
    const { container } = renderDialog();
    expect(container.querySelector('[aria-expanded]')!.getAttribute('aria-expanded')).toBe('false');
    expect(select(container, 'How it syncs')).toBeUndefined();
    expect(summary(container)).toBe(
      `Syncs through ${OPTIONS.find((o) => o.value === 'Qm-server')!.label} · Not on the globe · No location`,
    );
  });

  it('opens on how it syncs, said to be fixed once made, for a shared space only', () => {
    const { container } = renderDialog();
    fire(container.querySelector('[aria-expanded]')!, 'click');
    expect(select(container, 'How it syncs')).toBeDefined();
    expect(container.textContent).toContain('Fixed once the space is made');

    fire(container.querySelector('we-switch')!, 'change', false);
    expect(select(container, 'How it syncs')).toBeUndefined();
    expect(summary(container)).toBe('Only on your devices · No location');
  });

  it('passes the sync chosen there to createSpace', async () => {
    const { container, createSpace } = renderDialog();
    fire(container.querySelector('[aria-expanded]')!, 'click');
    fire(select(container, 'How it syncs')!, 'change', 'Qm-p2p');
    const args = await create(container, createSpace);
    expect(args[2]).toBe('shared');
    expect(args[7]).toBe('Qm-p2p');
  });
});
