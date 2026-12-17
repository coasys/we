/** A picture added in a record form reaches the save as the record to make, with its file in it. */
import { hostSourceBag } from '@shared/sources';
import { drawRecordForm } from '@solid/components/RecordFormHost';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RecordFormHostContext } from '@we/components/solid';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const base = { plumbing: false, composed: false, authoring: null, authorable: true, icon: 'image' };
const declared = [
  {
    ...base,
    name: 'Find',
    source: 'space',
    properties: ['name', 'photo'],
    nameProperty: 'name',
    label: 'Find',
    blockable: true,
    fields: { name: { type: 'string', required: true } },
    relations: { photo: { target: 'ImageBlock', many: false } },
  },
  {
    ...base,
    name: 'ImageBlock',
    source: 'core',
    properties: ['src', 'altText'],
    nameProperty: '',
    label: 'Image',
    blockable: true,
    authoring: ['src', 'altText'],
    fields: { src: { type: 'string', required: true, format: 'file', default: '' }, altText: { type: 'string' } },
    relations: {},
  },
];
const token = { fileToken: 'held-1', name: 'pot.png', type: 'image/png', size: 9, preview: 'data:image/png;base64,AA' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a picture in a record form', () => {
  it('is saved as a record to make, holding the file', async () => {
    const createRecord = vi.fn(async (_args: unknown) => 'made:1');
    // The form is drawn with the host's own components: the crop editor answers with the held file.
    (componentRegistry as Record<string, unknown>).EditableImage = (props: {
      onImageHeld?: (held: typeof token) => void;
    }) => <button data-test="picture" onClick={() => props.onImageHeld?.(token)} />;
    const stores = {
      $sources: hostSourceBag(),
      recordTypes: { declared, displays: {}, creatable: [] },
      spaceSettings: { currentSpace: { root: 'root:1' } },
      ops: { core: { createRecord, editRecord: vi.fn(), connectRecords: vi.fn() } },
    };
    const node: SchemaNode = { type: 'RecordForm', props: { entity: 'Find', fields: ['name', 'photo'] } };
    const { container } = render(() => (
      <RecordFormHostContext.Provider value={drawRecordForm}>
        <RenderSchema node={node} stores={stores as never} registry={componentRegistry as never} />
      </RecordFormHostContext.Provider>
    ));
    await settle();
    container.querySelector('we-input')!.dispatchEvent(new CustomEvent('input', { detail: 'Pot', bubbles: true }));
    container.querySelector<HTMLElement>('[data-test="picture"]')!.click();
    await settle();
    [...container.querySelectorAll('we-button')]
      .find((b) => b.textContent?.includes('Create'))!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(createRecord.mock.calls[0]?.[0]).toMatchObject({
      entity: 'Find',
      fields: { name: 'Pot' },
      relations: [{ name: 'photo', many: false, entries: [{ entity: 'ImageBlock', fields: { src: token } }] }],
    });
  });
});
