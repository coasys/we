/**
 * WE's create-space dialog: what a space starts as, what else it begins with, the library beside it,
 * the line saying what it will have, and the settings behind "More options".
 *
 * Driven through the real schema and renderer, as `createSpaceServer.test.tsx` drives the form it
 * replaces, because what can go wrong is in the schema: which ids reach `createSpace`, and in which
 * order. The primitives are left un-upgraded, so the test dispatches each one's own events.
 */
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { refused } from '@we/schema-shared';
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

const example = (id: string, name: string, views: number) => ({
  id,
  name,
  description: `${name}, one of the examples`,
  icon: 'flower',
  labels: { archetype: [], community: [], mood: [] },
  contents: {
    views: Array.from({ length: views }, (_, i) => `View ${i}`),
    themes: [],
    parts: [],
    recordTypes: ['Note'],
  },
});
const EXAMPLES = [
  example('everyday', 'Everyday', 6),
  example('hollyhock', 'Hollyhock', 5),
  example('larch', 'Larch House', 4),
];

function renderDialog(
  opts: {
    defaults?: string[];
    openedOn?: string;
    /** The hue the shell rolled for this opening. */
    hue?: number;
    sharing?: typeof OPTIONS;
    /** What Create answers: the new space's id, or a refusal. */
    answer?: unknown;
    /** The examples read whole, with their pictures. */
    details?: unknown[];
  } = {},
) {
  const createSpaceFrom = vi.fn(async (..._args: unknown[]) => opts.answer ?? 'new-space');
  const setCreateSpaceOpen = vi.fn();
  const stores = {
    weApp: {
      spaces: {
        sharingOptions: opts.sharing ?? OPTIONS,
        defaultSharing: 'Qm-server',
        socialDna: SOCIAL_DNA,
        defaultSocialDna: opts.defaults ?? ['workshop', 'projects'],
        globalDataset: null,
        globalSpaceConfigured: false,
        marketplaceJoined: false,
      },
      bundles: { examples: EXAMPLES, exampleDetails: opts.details ?? [], installed: [], createSpaceFrom },
      chrome: { setCreateSpaceOpen, createSpaceDna: opts.openedOn ?? '', createSpaceHue: opts.hue ?? 0 },
    },
    navigation: { navigateToSpace: vi.fn() },
    appearance: { brand: { name: 'WE' } },
  };
  const { container } = render(() => (
    <RenderSchema node={createSpaceDialog as never} stores={stores} registry={componentRegistry as never} />
  ));
  return { container, createSpace: createSpaceFrom, setCreateSpaceOpen };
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
const cardName = (card: Element) => card.getAttribute('aria-label');
const startNames = (container: HTMLElement) => startCards(container).map(cardName);
const chosenStart = (container: HTMLElement) =>
  startCards(container)
    .filter((card) => card.getAttribute('aria-checked') === 'true')
    .map(cardName);

/** The "also add" cards, by the name they carry. */
const alsoCards = (container: HTMLElement) => [
  ...container.querySelectorAll('[role="checkbox"]:not([role="region"][aria-label="Library"] *)'),
];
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

/** Opens the library, in place of the line that offers it. */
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

/** The library under the cards, once it is open. */
const pane = (container: HTMLElement) => container.querySelector('[role="region"][aria-label="Library"]')!;
/** The templates the library lists, by name. */
const paneTemplates = (container: HTMLElement) =>
  [...pane(container).querySelectorAll('[role="button"]')].map((el) => el.getAttribute('aria-label'));
const paneTemplate = (container: HTMLElement, name: string) =>
  [...pane(container).querySelectorAll('[role="button"]')].find((el) => el.getAttribute('aria-label') === name)!;
const search = (container: HTMLElement, words: string) =>
  fire(pane(container).querySelector('we-input')!, 'input', words);

describe('what a new space starts as', () => {
  it('offers Hollyhock and nothing, with the kits as checkboxes', () => {
    const { container } = renderDialog();
    expect(startNames(container)).toEqual(['Hollyhock', 'Nothing to begin with']);
    expect(alsoCards(container).map((el) => el.getAttribute('aria-label'))).toEqual(['Projects', 'Reading']);
  });

  it('starts as nothing until somebody chooses, with the default kits ticked', async () => {
    const { container, createSpace } = renderDialog();
    expect(chosenStart(container)).toEqual(['Nothing to begin with']);
    expect(ticked(container)).toEqual(['Projects']);
    expect(footerLine(container)).toBe('Projects');

    const args = await create(container, createSpace);
    expect(args[0]).toBeNull();
    expect(args[1]).toBe('Garden');
    expect(args[10]).toEqual(['projects']);
  });

  it('hands Create the card it starts as, and what else was ticked', async () => {
    const { container, createSpace } = renderDialog();
    fire(startCard(container, 'Hollyhock'), 'click');
    fire(checkbox(container, 'Reading'), 'click');
    fire(checkbox(container, 'Projects'), 'click');

    expect(chosenStart(container)).toEqual(['Hollyhock']);
    expect(footerLine(container)).toBe('Hollyhock + Reading');
    const args = await create(container, createSpace);
    expect(args[0]).toMatchObject({ kind: 'example', id: 'hollyhock', name: 'Hollyhock' });
    expect(args[10]).toEqual(['reading']);
  });

  it('says on an example’s card that it is installed when the space is made', () => {
    const { container } = renderDialog();
    expect(startCard(container, 'Hollyhock').textContent).toContain(
      '5 views · 1 record type · installed when you create',
    );
  });

  it('draws an example’s card from its pictures, as the library does', () => {
    const { container } = renderDialog({
      details: [
        {
          ...EXAMPLES[1],
          bundle: { themes: [] },
          sample: { records: [] },
          screens: [
            {
              route: '/',
              page: 'Home',
              device: 'desktop',
              src: 'https://pictures.example/home.webp',
              width: 1,
              height: 1,
            },
          ],
        },
      ],
    });
    const pictures = [...startCard(container, 'Hollyhock').querySelectorAll('we-image')];
    expect(pictures.map((el) => (el as unknown as { src: string }).src)).toContain(
      'https://pictures.example/home.webp',
    );
  });

  it('opened on one entry, starts as that one, beside Hollyhock, and adds nothing else', async () => {
    const { container, createSpace } = renderDialog({ openedOn: 'discussions' });
    expect(startNames(container)).toEqual(['Hollyhock', 'Discussions', 'Nothing to begin with']);
    expect(chosenStart(container)).toEqual(['Discussions']);
    expect(ticked(container)).toEqual([]);
    const args = await create(container, createSpace);
    expect(args[0]).toMatchObject({ kind: 'dna', id: 'discussions' });
    expect(args[10]).toEqual([]);
  });

  it('keeps the dialog open, with what was typed, and says why when the install is turned down', async () => {
    const { container, createSpace, setCreateSpaceOpen } = renderDialog({
      answer: refused('not-installed', '“Hollyhock” was not installed, so the space was not made.'),
    });
    fire(startCard(container, 'Hollyhock'), 'click');
    await create(container, createSpace);
    await settle();
    expect(setCreateSpaceOpen).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      '“Hollyhock” was not installed, so the space was not made.',
    );
    expect((container.querySelector('we-input') as unknown as { value: string }).value).toBe('Garden');
    expect(chosenStart(container)).toEqual(['Hollyhock']);
  });
});

describe('the library under the cards', () => {
  it('lists the examples, then the designs here that start a space, then the kits', () => {
    const { container } = renderDialog();
    browse(container);
    expect(paneTemplates(container)).toEqual(['Everyday', 'Hollyhock', 'Larch House', 'Discussions', 'Workshop']);
    expect(
      [...pane(container).querySelectorAll('[role="checkbox"]')].map((el) => el.getAttribute('aria-label')),
    ).toEqual(['Projects', 'Reading']);
  });

  it('finds each template by its name', () => {
    const { container } = renderDialog();
    browse(container);
    for (const name of ['Everyday', 'Hollyhock', 'Larch House', 'Discussions', 'Workshop']) {
      search(container, name.toLowerCase());
      expect(paneTemplates(container)).toEqual([name]);
    }
    search(container, 'nothing like it');
    expect(paneTemplates(container)).toEqual([]);
    expect(pane(container).textContent).toContain('Nothing in the library matches that.');
  });

  it('adds a template picked there as a card of its own, chosen, beside Hollyhock', async () => {
    const { container, createSpace } = renderDialog();
    browse(container);
    fire(paneTemplate(container, 'Larch House'), 'click');
    expect(startNames(container)).toEqual(['Hollyhock', 'Larch House', 'Nothing to begin with']);
    expect(chosenStart(container)).toEqual(['Larch House']);
    expect(paneTemplate(container, 'Larch House').getAttribute('aria-pressed')).toBe('true');

    // Picked again, or another already a card, it is chosen rather than added twice.
    fire(paneTemplate(container, 'Hollyhock'), 'click');
    fire(paneTemplate(container, 'Larch House'), 'click');
    fire(paneTemplate(container, 'Workshop'), 'click');
    expect(startNames(container)).toEqual(['Hollyhock', 'Larch House', 'Workshop', 'Nothing to begin with']);
    expect(chosenStart(container)).toEqual(['Workshop']);

    const args = await create(container, createSpace);
    expect(args[0]).toMatchObject({ kind: 'dna', id: 'workshop' });
  });

  it('ticks a kit picked there, and takes one off from what the space will have', async () => {
    const { container, createSpace } = renderDialog();
    browse(container);
    fire(paneTemplate(container, 'Discussions'), 'click');
    expect(willHave(container)).toContain('Discussions');
    expect(willHave(container)).toContain('Projects');
    // Added up while the library is open: 2 + 1 record types, 1 + 1 flows.
    expect(footerLine(container)).toBe('Discussions + Projects · 3 record types, 2 flows');

    fire(
      [...pane(container).querySelectorAll('[role="checkbox"]')].find(
        (el) => el.getAttribute('aria-label') === 'Reading',
      )!,
      'click',
    );
    const off = [...container.querySelectorAll('we-button')].find(
      (el) => (el as unknown as { label: string }).label === 'Take Projects off',
    )!;
    fire(off, 'click');
    expect(ticked(container)).toEqual(['Reading']);
    // What it starts as is changed by choosing another, not taken off.
    expect(
      [...container.querySelectorAll('we-button')].some(
        (el) => (el as unknown as { label: string }).label === 'Take Discussions off',
      ),
    ).toBe(false);
    const args = await create(container, createSpace);
    expect(args[10]).toEqual(['reading']);
  });
});

describe('who it is for, and how it syncs', () => {
  const syncCards = (container: HTMLElement) => [
    ...container.querySelectorAll('[role="radiogroup"][aria-label="How it syncs"] [role="radio"]'),
  ];
  const accessCard = (container: HTMLElement, name: string) =>
    [...container.querySelectorAll('[role="radiogroup"][aria-label="Who it is for"] [role="radio"]')].find((el) =>
      el.textContent?.includes(name),
    )!;

  it('starts as just for me, with nothing to sync', async () => {
    const { container, createSpace } = renderDialog();
    expect(accessCard(container, 'Just me').getAttribute('aria-checked')).toBe('true');
    expect(syncCards(container)).toEqual([]);
    const args = await create(container, createSpace);
    expect(args[3]).toBe('personal');
  });

  it('asks how a shared space syncs, right under Shared, said to be fixed once made', () => {
    const { container } = renderDialog();
    fire(accessCard(container, 'Shared'), 'click');
    expect(syncCards(container).map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(container.textContent).toContain('how a space syncs can’t be changed after it’s made');

    fire(accessCard(container, 'Just me'), 'click');
    expect(syncCards(container)).toEqual([]);
  });

  it('passes the sync chosen there to createSpace', async () => {
    const { container, createSpace } = renderDialog();
    fire(accessCard(container, 'Shared'), 'click');
    fire(syncCards(container)[1], 'click');
    const args = await create(container, createSpace);
    expect(args[3]).toBe('shared');
    expect(args[8]).toBe('Qm-p2p');
  });
});

describe('its colour', () => {
  it('opens on the hue the shell rolled, and hands Create the one picked', async () => {
    const { container, createSpace } = renderDialog({ hue: 40 });
    const picker = container.querySelector('we-color-picker') as unknown as { value: string };
    expect(picker.value).toBe('oklch(0.62 0.16 40)');
    fire(picker as unknown as Element, 'change', 'oklch(0.62 0.16 190)');
    expect(picker.value).toBe('oklch(0.62 0.16 190)');
    const args = await create(container, createSpace);
    expect(args.at(-1)).toBeCloseTo(190);
  });
});

describe('more options', () => {
  const toggle = (container: HTMLElement) =>
    [...container.querySelectorAll('we-button')].find((el) => /^(More|Fewer) options$/.test(el.textContent ?? ''))!;
  const summary = (container: HTMLElement) => {
    let row: Element = toggle(container);
    while (!row.querySelector('we-text')) row = row.parentElement!;
    return row.querySelector('we-text')!.textContent;
  };
  const cityField = (container: HTMLElement) =>
    [...container.querySelectorAll('we-input')].find((el) => (el as unknown as { label: string }).label === 'City');

  it('stays closed behind a line saying where the space is', () => {
    const { container } = renderDialog();
    expect(cityField(container)).toBeUndefined();
    expect(summary(container)).toBe('No location · Not on the globe');
  });

  it('opens on the location, and closes again as Fewer options', () => {
    const { container } = renderDialog();
    fire(toggle(container), 'click');
    expect(cityField(container)).toBeDefined();
    expect(toggle(container).textContent).toBe('Fewer options');
    fire(toggle(container), 'click');
    expect(cityField(container)).toBeUndefined();
  });
});
