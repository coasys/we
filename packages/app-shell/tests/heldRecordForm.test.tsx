/**
 * The kit's template-held record form: a form for any kind, worked out from `recordTypes.declared` by
 * the `records` catalog, its values in the template's own locals, saved through `ops.core.*`.
 *
 * Rendered with the real renderer, the real catalog functions and a bag holding only what the form
 * reads, so what it writes is what the operation is called with — and the rows it draws keep their
 * place while values change, which is what keeps the control being typed into focused.
 */
import { hostSourceBag } from '@shared/sources';
import { drawRecordForm } from '@solid/components/RecordFormHost';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RecordFormHostContext } from '@we/components/solid';
import { buildValidationContext, contextData, type SchemaNode, validateSchema } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { heldRecordForm, openRecordForm, recordFormLocals } from '@we/template-kit';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const declared = [
  {
    name: 'Sighting',
    source: 'space',
    plumbing: false,
    properties: ['name', 'count', 'notes', 'species'],
    nameProperty: 'name',
    label: 'Sighting',
    icon: 'binoculars',
    authorable: true,
    blockable: true,
    composed: false,
    authoring: null,
    fields: {
      name: { type: 'string', required: true },
      count: { type: 'number', default: 1 },
      notes: { type: 'string', control: 'textarea' },
    },
    relations: { species: { target: 'Species', many: true } },
  },
  {
    name: 'Species',
    source: 'space',
    plumbing: false,
    properties: ['name'],
    nameProperty: 'name',
    label: 'Species',
    icon: 'leaf',
    authorable: true,
    blockable: false,
    composed: false,
    authoring: null,
    fields: { name: { type: 'string', required: true } },
    relations: {},
  },
];

function mount(createRecord = vi.fn(async (_args: unknown) => 'made:1')) {
  const onCreated = vi.fn();
  const node: SchemaNode = {
    type: 'Column',
    $localState: { ...recordFormLocals(), made: { type: 'string', initial: '' } },
    children: [
      {
        type: 'we-button',
        props: { 'data-test': 'open', onClick: openRecordForm({ entity: 'Sighting' }) },
        children: ['Add'],
      },
      heldRecordForm({
        modal: false,
        entityPicker: false,
        onCreated: [{ $setLocal: 'made', value: { $: 'result' } }],
      }),
      { type: 'we-text', props: { 'data-test': 'made' }, children: [{ $: 'local.made' }] },
    ],
  };
  const stores = {
    $sources: hostSourceBag(),
    recordTypes: { declared, displays: {}, creatable: [] },
    spaceSettings: { currentSpace: { root: 'root:1' } },
    ops: { core: { createRecord, connectRecords: vi.fn() } },
  };
  const view = render(() => (
    <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
  ));
  return { ...view, createRecord, onCreated };
}

const click = async (el: Element) => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await Promise.resolve();
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the template-held record form', () => {
  it('is a template the validator accepts without a word, in a modal or in place', () => {
    const ctx = buildValidationContext(contextData);
    for (const opts of [{}, { modal: false, nested: false, back: [{ $setLocal: 'made', value: '' }] }]) {
      const doc = {
        schemaVersion: 1,
        meta: { name: 'T', description: 'd', icon: 'i' },
        type: 'Column',
        $localState: { ...recordFormLocals(), made: { type: 'string', initial: '' } },
        children: [
          { type: 'we-button', props: { onClick: openRecordForm({ entity: 'Sighting' }) }, children: ['Add'] },
          heldRecordForm(opts),
        ],
      };
      expect(validateSchema(doc as never, ctx).errors).toEqual([]);
    }
  });

  it('opens on a kind, draws its rows, and saves what was typed through createRecord', async () => {
    const { container, createRecord } = mount();
    expect(container.querySelector('we-input')).toBeNull();
    await click(container.querySelector('[data-test="open"]')!);

    const labels = [...container.querySelectorAll('we-form-field')].map(
      (f) => f.getAttribute('label') ?? (f as never as { label: string }).label,
    );
    expect(labels).toEqual(['Name', 'Count', 'Notes', 'Species']);

    const name = container.querySelector('we-input')!;
    name.dispatchEvent(new CustomEvent('input', { detail: 'Heron', bubbles: true }));
    container
      .querySelector('we-textarea')!
      .dispatchEvent(new CustomEvent('input', { detail: 'By the lake', bubbles: true }));

    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();

    expect(createRecord).toHaveBeenCalledTimes(1);
    expect(createRecord.mock.calls[0][0]).toEqual({
      entity: 'Sighting',
      fields: { name: 'Heron', count: 1, notes: 'By the lake' },
      home: 'root:1',
    });
    await settle();
    expect(container.querySelector('[data-test="made"]')!.textContent).toBe('made:1');
    // Closed and reset once saved.
    expect(container.querySelector('we-input')).toBeNull();
  });

  it('refuses to save with a required field empty, and says so on the row', async () => {
    const { container, createRecord } = mount();
    await click(container.querySelector('[data-test="open"]')!);
    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();
    expect(createRecord).not.toHaveBeenCalled();
    const nameField = container.querySelector('we-form-field') as unknown as { error: string };
    expect(nameField.error).toBe('Name is required.');
  });

  it('keeps every row while a value changes, so the control being typed into is not redrawn', async () => {
    const { container } = mount();
    await click(container.querySelector('[data-test="open"]')!);
    const before = [...container.querySelectorAll('we-form-field')];
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'H', bubbles: true }));
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'He', bubbles: true }));
    const after = [...container.querySelectorAll('we-form-field')];
    expect(after).toHaveLength(before.length);
    after.forEach((row, i) => expect(row).toBe(before[i]));
  });

  it('reports a refusal in the form and keeps what was typed', async () => {
    const { container } = mount(
      vi.fn(async () => {
        throw new Error('Refused by the space’s policy.');
      }),
    );
    await click(container.querySelector('[data-test="open"]')!);
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'Heron', bubbles: true }));
    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();
    await settle();
    expect(container.textContent).toContain('Refused by the space’s policy.');
    expect((container.querySelector('we-input') as unknown as { value: string }).value).toBe('Heron');
  });
});

describe('a held form changing a record', () => {
  it('opens as the record stands, and writes only what was changed', async () => {
    const editRecord = vi.fn(async (_args: unknown) => undefined);
    const node: SchemaNode = {
      type: 'Column',
      $localState: { ...recordFormLocals(), done: { type: 'string', initial: '' } },
      children: [
        {
          type: 'we-button',
          props: {
            'data-test': 'open',
            onClick: openRecordForm({
              entity: 'Sighting',
              record: 's:1',
              values: {
                name: 'Egret',
                count: 2,
                notes: 'By the weir',
                species: [{ id: 'sp:1', name: 'Little egret' }],
              },
            }),
          },
          children: ['Change'],
        },
        heldRecordForm({
          modal: false,
          entityPicker: false,
          onEdited: [{ $setLocal: 'done', value: { $: 'local.recordForm.record' } }],
        }),
        { type: 'we-text', props: { 'data-test': 'done' }, children: [{ $: 'local.done' }] },
      ],
    };
    const stores = {
      $sources: hostSourceBag(),
      recordTypes: { declared, displays: {}, creatable: [] },
      spaceSettings: { currentSpace: { root: 'root:1' } },
      ops: { core: { editRecord } },
    };
    const { container } = render(() => (
      <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
    ));
    await click(container.querySelector('[data-test="open"]')!);
    await settle();
    expect(container.textContent).toContain('Edit sighting');
    expect(container.textContent).toContain('Little egret');
    const name = container.querySelector('we-input')!;
    expect((name as unknown as { value: string }).value).toBe('Egret');
    name.dispatchEvent(new CustomEvent('input', { detail: 'Great egret', bubbles: true }));
    await click([...container.querySelectorAll('we-button')].find((b) => b.textContent?.trim() === 'Save')!);
    await settle();
    await settle();
    expect(editRecord.mock.calls[0][0]).toEqual({ entity: 'Sighting', id: 's:1', fields: { name: 'Great egret' } });
    expect(container.querySelector('[data-test="done"]')!.textContent).toBe('s:1');
  });
});

describe('the RecordForm component', () => {
  const relationship = {
    name: 'Relationship',
    source: 'space',
    plumbing: false,
    properties: ['label'],
    nameProperty: 'label',
    label: 'Connection',
    icon: 'arrow-right',
    authorable: true,
    blockable: false,
    composed: false,
    authoring: null,
    fields: { label: { type: 'string' } },
    relations: {},
  };

  function mountComponent(
    ops: Record<string, unknown> | undefined,
    props: Record<string, unknown> = { entity: 'Sighting' },
  ) {
    const node: SchemaNode = {
      type: 'Column',
      $localState: { made: { type: 'string', initial: '' }, closed: { type: 'boolean', initial: false } },
      children: [
        {
          type: 'RecordForm',
          props: {
            ...props,
            onSaved: [{ $setLocal: 'made', value: { $: 'event' } }],
            onCancel: [{ $setLocal: 'closed', value: true }],
          },
        },
        { type: 'we-text', props: { 'data-test': 'made' }, children: [{ $: 'local.made' }] },
      ],
    };
    const stores = {
      $sources: hostSourceBag(),
      recordTypes: { declared: [...declared, relationship], displays: {}, creatable: [] },
      spaceSettings: { currentSpace: { root: 'root:1' } },
      ...(ops ? { ops } : {}),
    };
    return render(() => (
      <RecordFormHostContext.Provider value={drawRecordForm}>
        <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
      </RecordFormHostContext.Provider>
    ));
  }

  it('draws the kind’s form in place, saves it through the template’s createRecord, and reports the id', async () => {
    const createRecord = vi.fn(async (_args: unknown) => 'made:2');
    const { container } = mountComponent({ core: { createRecord } });
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'Egret', bubbles: true }));
    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();
    await settle();
    expect(createRecord.mock.calls[0][0]).toEqual({
      entity: 'Sighting',
      fields: { name: 'Egret', count: 1 },
      home: 'root:1',
    });
    expect(container.querySelector('[data-test="made"]')!.textContent).toBe('made:2');
  });

  it('draws the fields asked for, and saves what it was given for the rest', async () => {
    const createRecord = vi.fn(async (_args: unknown) => 'made:2');
    const { container } = mountComponent(
      { core: { createRecord } },
      {
        entity: 'Sighting',
        fields: ['notes'],
        values: { name: 'Egret', species: 'sp:1' },
        title: 'What did you see?',
        saveLabel: 'Add it',
      },
    );
    await settle();
    expect(container.textContent).toContain('What did you see?');
    expect(container.querySelectorAll('we-input, we-number-input').length).toBe(0);
    await click([...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Add it'))!);
    await settle();
    await settle();
    expect(createRecord.mock.calls[0][0]).toEqual({
      entity: 'Sighting',
      fields: { name: 'Egret', species: ['sp:1'] },
      home: 'root:1',
    });
  });

  it('keeps the kind it opened on, and what was typed, when the space’s list of kinds changes', async () => {
    const createRecord = vi.fn(async (_args: unknown) => 'made:3');
    const [kinds, setKinds] = createSignal([{ value: 'Sighting', via: 'form' }]);
    const node: SchemaNode = { type: 'RecordForm', props: {} };
    const stores = {
      $sources: hostSourceBag(),
      // As the bag holds a contract member: the store's accessor.
      recordTypes: { declared, displays: {}, creatable: kinds },
      spaceSettings: { currentSpace: { root: 'root:1' } },
      ops: { core: { createRecord } },
    };
    const { container } = render(() => (
      <RecordFormHostContext.Provider value={drawRecordForm}>
        <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
      </RecordFormHostContext.Provider>
    ));
    await settle();
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'Egret', bubbles: true }));
    // Somebody else defines a kind that sorts first.
    setKinds([
      { value: 'Album', via: 'form' },
      { value: 'Sighting', via: 'form' },
    ]);
    await settle();
    expect((container.querySelector('we-input') as unknown as { value: string }).value).toBe('Egret');
    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();
    await settle();
    expect(createRecord.mock.calls[0][0]).toMatchObject({ entity: 'Sighting', fields: { name: 'Egret' } });
  });

  it('says records cannot be made where the template’s bag holds no createRecord', () => {
    const { container } = mountComponent(undefined);
    expect(container.querySelector('we-input')).toBeNull();
    expect(container.textContent).toContain("Records can't be made here.");
  });

  it('makes a connection on a link with no kind named, with its two ends’ titles and the label typed', async () => {
    const connectRecords = vi.fn(async (_args: unknown) => 'link:1');
    const link = {
      source: 's:1',
      sourceType: 'Sighting',
      target: 'p:1',
      targetType: 'Species',
      sourceTitle: 'Heron',
      targetTitle: 'Grey heron',
    };
    const { container } = mountComponent({ core: { createRecord: vi.fn(), connectRecords } }, { link });
    expect(container.textContent).toContain('Heron');
    expect(container.textContent).toContain('Grey heron');
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'is a', bubbles: true }));
    const create = [...container.querySelectorAll('we-button')].find((b) => b.textContent?.includes('Create'))!;
    await click(create);
    await settle();
    await settle();
    expect(connectRecords.mock.calls[0][0]).toEqual({
      source: 's:1',
      sourceType: 'Sighting',
      target: 'p:1',
      targetType: 'Species',
      // The operation keys it from these and the label: "Heron → Grey heron: is a".
      sourceTitle: 'Heron',
      targetTitle: 'Grey heron',
      fields: { label: 'is a' },
      home: 'root:1',
    });
    expect(container.querySelector('[data-test="made"]')!.textContent).toBe('link:1');
  });
});
