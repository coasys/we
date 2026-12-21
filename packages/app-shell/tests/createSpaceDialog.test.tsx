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
  counts: { views: 0, recordTypes: startsAs ? 2 : 1, flows: 1 },
  hue: 'teal',
  origin: 'built-in',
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
const startCards = (container: HTMLElement) => [
  ...container.querySelectorAll('[role="radiogroup"][aria-label="Starts as"] [role="radio"]'),
];
const startCard = (container: HTMLElement, name: string) =>
  startCards(container).find((card) => card.textContent?.includes(name))!;
const chosenStart = (container: HTMLElement) =>
  startCards(container)
    .filter((card) => card.getAttribute('aria-checked') === 'true')
    .map((card) => card.querySelector('we-text')?.textContent);

/** The "also add" cards, by the name they carry. */
const alsoCards = (container: HTMLElement) => [...container.querySelectorAll('[role="checkbox"]')];
const checkbox = (container: HTMLElement, name: string) =>
  alsoCards(container).find((el) => el.getAttribute('aria-label') === name)!;
const ticked = (container: HTMLElement) =>
  alsoCards(container)
    .filter((el) => el.getAttribute('aria-checked') === 'true')
    .map((el) => el.getAttribute('aria-label'));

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

/** The footer's line saying what the space will be made with. */
const footerLine = (container: HTMLElement) => {
  let footer: Element = createButton(container);
  while (!footer.querySelector('we-text')) footer = footer.parentElement!;
  return footer.querySelector('we-text')!.textContent;
};

/** Opens the library beside the form. */
const browse = (container: HTMLElement) =>
  fire(
    [...container.querySelectorAll('we-button')].find((el) => el.textContent?.includes('Browse the library'))!,
    'click',
  );

/** The text of the library's "This space will have" list. */
const willHave = (container: HTMLElement) => {
  let box: Element = [...container.querySelectorAll('we-text')].find(
    (el) => el.textContent === 'This space will have',
  )!;
  while (box.textContent === 'This space will have') box = box.parentElement!;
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
    expect(alsoCards(container).map((el) => el.getAttribute('aria-label'))).toEqual(['Projects', 'Reading']);
  });

  it('starts with the store’s default, split between the two', async () => {
    const { container, createSpace } = renderDialog();
    expect(chosenStart(container)).toEqual(['Workshop']);
    expect(ticked(container)).toEqual(['Projects']);
    expect(footerLine(container)).toBe('Workshop + Projects');

    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['workshop', 'projects']);
  });

  it('passes the one it starts as first, then what else was ticked', async () => {
    const { container, createSpace } = renderDialog();
    fire(startCard(container, 'Discussions'), 'click');
    fire(checkbox(container, 'Reading'), 'click');
    fire(checkbox(container, 'Projects'), 'click');

    expect(chosenStart(container)).toEqual(['Discussions']);
    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['discussions', 'reading']);
  });

  it('makes an empty space with nothing chosen', async () => {
    const { container, createSpace } = renderDialog();
    fire(startCard(container, 'Nothing to begin with'), 'click');
    fire(checkbox(container, 'Projects'), 'click');

    expect(footerLine(container)).toBe('An empty space');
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

  it('lists the library beside the form, and takes a kit off from what the space will have', async () => {
    const { container, createSpace } = renderDialog();
    browse(container);
    expect(willHave(container)).toContain('Workshop');
    expect(willHave(container)).toContain('Projects');
    // Added up while the library is open: 2 + 1 record types, 1 + 1 flows.
    expect(footerLine(container)).toBe('Workshop + Projects · 3 record types, 2 flows');

    const off = [...container.querySelectorAll('we-button')].find(
      (el) => (el as unknown as { label: string }).label === 'Take Projects off',
    )!;
    fire(off, 'click');
    expect(ticked(container)).toEqual([]);
    // What it starts as is changed by choosing another, not taken off.
    expect(
      [...container.querySelectorAll('we-button')].some(
        (el) => (el as unknown as { label: string }).label === 'Take Workshop off',
      ),
    ).toBe(false);
    const args = await create(container, createSpace);
    expect(args[9]).toEqual(['workshop']);
  });
});

describe('more options', () => {
  const moreButton = (container: HTMLElement) =>
    [...container.querySelectorAll('we-button')].find((el) => el.textContent === 'More options')!;
  const summary = (container: HTMLElement) => {
    let row: Element = moreButton(container);
    while (!row.querySelector('we-text')) row = row.parentElement!;
    return row.querySelector('we-text')!.textContent;
  };
  const syncCards = (container: HTMLElement) => [
    ...container.querySelectorAll('[role="radiogroup"][aria-label="How it syncs"] [role="radio"]'),
  ];
  const justMe = (container: HTMLElement) =>
    [...container.querySelectorAll('[role="radiogroup"][aria-label="Who it is for"] [role="radio"]')].find((el) =>
      el.textContent?.includes('Just me'),
    )!;

  it('stays closed behind a line saying what will happen', () => {
    const { container } = renderDialog();
    expect(syncCards(container)).toEqual([]);
    expect(summary(container)).toBe('Syncs through link.example.org · Not on the globe · No location');
  });

  it('names the default server when no server is offered', () => {
    const { container } = renderDialog({
      sharing: sharingPickerOptions([{ id: 'Qm-server', name: 'server-link-language', kind: 'server' }]),
    });
    expect(summary(container)).toBe('Syncs through the default server · Not on the globe · No location');
  });

  it('opens on how it syncs, said to be fixed once made, for a shared space only', () => {
    const { container } = renderDialog();
    fire(moreButton(container), 'click');
    expect(syncCards(container).map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(container.textContent).toContain('how a space syncs can’t be changed after it’s made');

    fire(justMe(container), 'click');
    expect(syncCards(container)).toEqual([]);
  });

  it('says only on your devices for a space that is just for me', () => {
    const { container } = renderDialog();
    fire(justMe(container), 'click');
    expect(summary(container)).toBe('Only on your devices · No location');
  });

  it('passes the sync chosen there to createSpace', async () => {
    const { container, createSpace } = renderDialog();
    fire(moreButton(container), 'click');
    fire(syncCards(container)[1], 'click');
    const args = await create(container, createSpace);
    expect(args[2]).toBe('shared');
    expect(args[7]).toBe('Qm-p2p');
  });
});
