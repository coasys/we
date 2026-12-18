/**
 * The record form's kernel: a kind's declaration to a form's rows, and what was typed to the
 * operation's arguments.
 *
 * Every failure here is quiet. A field dropped from the list is a value nobody can set, a control
 * chosen wrongly is a date typed by hand, and a blank optional written through as `''` is a
 * property that can never be cleared afterwards — none of which throws, and all of which look like
 * "the form is a bit wrong".
 */
import {
  controlFor,
  type FormDeclaration,
  formRows,
  humanise,
  placedValues,
  placeEntry,
  recordForm,
  recordFormArgs,
  recordFormChanged,
} from '@shared/kernels/recordForm';
import { describe, expect, it } from 'vitest';

/** A declaration as `recordTypes.declared` lists one, with only what each case needs said. */
const declare = (row: Partial<FormDeclaration> & Pick<FormDeclaration, 'name' | 'fields'>): FormDeclaration => ({
  source: 'core',
  label: row.name,
  icon: 'cube',
  authorable: false,
  blockable: false,
  composed: false,
  authoring: null,
  relations: {},
  ...row,
});

const task = declare({
  name: 'TaskBlock',
  label: 'Task',
  authoring: ['title', 'status', 'dueDate'],
  fields: {
    title: { type: 'string', required: true, default: '' },
    status: { type: 'string', options: ['todo', 'done'], default: 'todo' },
    dueDate: { type: 'string', control: 'date', default: '' },
    version: { type: 'number', default: 0 },
  },
});

describe('humanise', () => {
  it('reads a property name as a sentence, not a heading', () => {
    expect(humanise('dueDate')).toBe('Due date');
  });

  it('keeps acronyms that title-casing would mangle', () => {
    expect(humanise('url')).toBe('URL');
    expect(humanise('thumbnailUrl')).toBe('Thumbnail URL');
  });
});

describe('controlFor', () => {
  it('prefers a closed vocabulary over everything else', () => {
    // A text box beside a list of allowed values is how an unrecognised value gets written.
    expect(controlFor({ type: 'string', options: ['a', 'b'], control: 'textarea' })).toBe('select');
  });

  it('takes the declared control where the type does not say', () => {
    expect(controlFor({ type: 'string', control: 'date' })).toBe('date');
    expect(controlFor({ type: 'string', control: 'icon' })).toBe('icon');
  });

  it('falls back to the scalar type', () => {
    expect(controlFor({ type: 'boolean' })).toBe('switch');
    expect(controlFor({ type: 'number' })).toBe('number');
    expect(controlFor({ type: 'string' })).toBe('text');
    // A link is typed as one — the URL keyboard, and a value the browser can check.
    expect(controlFor({ type: 'string', control: 'url' })).toBe('url');
  });
});

describe('the rows a kind is filled in by', () => {
  it('offers exactly the fields a built-in kind declares, in that order', () => {
    // `version` is bookkeeping. A form that showed it would ask a person to fill in the
    // implementation, which is the whole reason the declaration names fields rather than hiding them.
    expect(formRows(task).map((row) => row.name)).toEqual(['title', 'status', 'dueDate']);
  });

  it('offers nothing for a built-in kind that never opted in', () => {
    expect(formRows(declare({ name: 'Key', fields: { key: { type: 'string' } } }))).toEqual([]);
  });

  it("offers every property of a model the community wrote, since all of them are the author's", () => {
    const shape = declare({
      name: 'Plant',
      authorable: true,
      fields: { name: { type: 'string', required: true }, colour: { type: 'string' } },
    });
    expect(formRows(shape).map((row) => row.name)).toEqual(['name', 'colour']);
  });

  it('skips a declared field the kind does not actually have', () => {
    const broken = declare({ name: 'Broken', authoring: ['title', 'ghost'], fields: { title: { type: 'string' } } });
    expect(formRows(broken).map((row) => row.name)).toEqual(['title']);
  });

  it('starts each field at its declared default, and a number with none empty', () => {
    // 0 is a value, and a latitude of 0 is in the ocean.
    const place = declare({
      name: 'Spot',
      authoring: ['latitude', 'count'],
      fields: { latitude: { type: 'number' }, count: { type: 'number', default: 0 } },
    });
    expect(recordForm('TaskBlock', [task])?.initial.status).toBe('todo');
    expect(recordForm('Spot', [place])?.initial).toEqual({ latitude: '', count: 0 });
  });

  it('gives a file property a file control that takes pictures when its name says so', () => {
    const image = declare({
      name: 'ImageBlock',
      authoring: ['src', 'altText'],
      fields: { src: { type: 'string', format: 'file', required: true, default: '' }, altText: { type: 'string' } },
    });
    expect(formRows(image)[0]).toMatchObject({ control: 'file', accept: 'image/*', required: true });
  });
});

describe('relations in a form', () => {
  const sighting = declare({
    name: 'Sighting',
    source: 'space',
    authorable: true,
    fields: { species: { type: 'string', required: true, default: '' } },
    relations: {
      photos: { target: 'ImageBlock', many: true },
      place: { target: 'Site', many: false },
      mystery: { target: 'Unknown', many: false },
    },
  });
  const image = declare({
    name: 'ImageBlock',
    label: 'Image',
    blockable: true,
    authoring: ['src'],
    fields: { src: { type: 'string', format: 'file', required: true, default: '' } },
  });
  const site = declare({ name: 'Site', source: 'space', authorable: true, fields: { name: { type: 'string' } } });
  const declared = [sighting, image, site];

  it('offers a community model’s relations, with what their targets allow, and skips a target nobody can answer for', () => {
    const rows = recordForm('Sighting', declared)!.rows;
    expect(rows.map((row) => [row.name, row.control])).toEqual([
      ['species', 'text'],
      ['photos', 'relation'],
      ['place', 'relation'],
    ]);
    expect(rows[1].relation).toMatchObject({
      target: 'ImageBlock',
      targetLabel: 'Image',
      many: true,
      canCreate: true,
      canPick: false,
      inline: 'image',
    });
    expect(rows[2].relation).toMatchObject({ many: false, canPick: true, inline: '' });
  });

  it('offers no relations in a form opened inside another', () => {
    expect(recordForm('Sighting', declared, { nested: true })!.rows.map((row) => row.name)).toEqual(['species']);
  });

  it('links picked records with the fields, makes inline ones through relations, and keeps one on a to-one', () => {
    const form = recordForm('Sighting', declared);
    const args = recordFormArgs(
      form,
      { species: 'Wren' },
      {
        place: [
          { id: 'a', label: 'Marsh', entity: 'Site' },
          { id: 'b', label: 'Wood', entity: 'Site' },
        ],
        photos: [{ id: 'new-1', label: 'wren.jpg', entity: 'ImageBlock', fields: { src: 'token' } }],
      },
    );
    expect(args).toEqual({
      entity: 'Sighting',
      fields: { species: 'Wren', place: 'a' },
      relations: [
        { name: 'photos', many: true, entries: [{ key: 'new-1', entity: 'ImageBlock', fields: { src: 'token' } }] },
      ],
      label: 'Sighting',
    });
  });

  it('counts a relation given something as a change', () => {
    const form = recordForm('Sighting', declared);
    expect(recordFormChanged(form, {}, {})).toBe(false);
    expect(recordFormChanged(form, {}, { place: [{ id: 'a', label: 'Marsh', entity: 'Site' }] })).toBe(true);
  });
});

describe('what a save writes', () => {
  const form = recordForm('TaskBlock', [task]);

  it('drops a blank optional rather than writing an empty string', () => {
    // `''` means "clear this property", so writing one on a create is a removal against nothing.
    expect(recordFormArgs(form, { ...form!.initial, title: 'Ship the docs' }, {})?.fields).toEqual({
      title: 'Ship the docs',
      status: 'todo',
    });
  });

  it('writes numbers as numbers, not as the strings an input hands back', () => {
    const point = declare({
      name: 'Point',
      authoring: ['lat'],
      fields: { lat: { type: 'number', required: true, default: 0 } },
    });
    expect(recordFormArgs(recordForm('Point', [point]), { lat: '51.5' }, {})?.fields).toEqual({ lat: 51.5 });
  });

  it('names a record after its file when nobody typed a name, and labels it so', () => {
    const file = declare({
      name: 'FileBlock',
      label: 'File',
      authoring: ['name', 'src'],
      nameProperty: 'name',
      fields: { name: { type: 'string', default: '' }, src: { type: 'string', format: 'file', default: '' } },
    });
    const model = recordForm('FileBlock', [file]);
    expect(recordFormArgs(model, {}, {})?.label).toBe('File');
    const token = { fileToken: 't1', name: 'wren.jpg', type: 'image/jpeg', size: 1 };
    expect(recordFormArgs(model, { src: token }, {})).toMatchObject({
      fields: { name: 'wren.jpg' },
      label: 'wren.jpg',
    });
  });

  it('counts only what differs from how the form opened, text compared trimmed', () => {
    expect(recordFormChanged(form, form!.initial, {})).toBe(false);
    expect(recordFormChanged(form, { ...form!.initial, title: '  ' }, {})).toBe(false);
    expect(recordFormChanged(form, { ...form!.initial, title: 'x' }, {})).toBe(true);
  });
});

describe('pinning a place', () => {
  const place = declare({
    name: 'LocationBlock',
    authoring: ['name', 'latitude', 'longitude', 'address'],
    fields: {
      name: { type: 'string', default: '' },
      latitude: { type: 'number' },
      longitude: { type: 'number' },
      address: { type: 'string', default: '' },
    },
  });
  const form = recordForm('LocationBlock', [place]);

  it('writes the coordinates and address, and names a place nobody named', () => {
    expect(form?.place).toBe(true);
    expect(
      placedValues(form, {}, { latitude: 51.45, longitude: -2.58, city: 'Bristol', address: 'Bristol, UK' }),
    ).toEqual({ name: 'Bristol', latitude: 51.45, longitude: -2.58, address: 'Bristol, UK' });
  });

  it('keeps a typed name', () => {
    expect(placedValues(form, { name: 'The workshop' }, { latitude: 1, longitude: 2 }).name).toBe('The workshop');
  });

  it('ignores anything that is not a place', () => {
    expect(placedValues(form, { name: 'x' }, { latitude: 'north' })).toEqual({ name: 'x' });
    expect(placedValues(form, { name: 'x' }, null)).toEqual({ name: 'x' });
  });
});

describe('placeEntry', () => {
  const fields = {
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    city: { type: 'string' },
    name: { type: 'string' },
  };

  it('takes only the fields the target declares, and names the place after its city', () => {
    expect(placeEntry({ fields }, undefined, { latitude: 1, longitude: 2, city: 'Oslo', countryCode: 'NO' })).toEqual({
      fields: { latitude: 1, longitude: 2, city: 'Oslo', name: 'Oslo' },
      label: 'Oslo',
    });
  });

  it('keeps a name the author typed when the pin moves, and labels a nameless place by its coordinate', () => {
    expect(placeEntry({ fields }, { name: 'Cabin' }, { latitude: 1, longitude: 2, city: 'Oslo' })?.label).toBe('Cabin');
    expect(placeEntry({ fields: {} }, undefined, { latitude: 1, longitude: 2 })?.label).toBe('1.0000, 2.0000');
  });

  it('is not a place without both coordinates', () => {
    expect(placeEntry({ fields }, undefined, { latitude: 1 })).toBeNull();
    expect(placeEntry({ fields }, undefined, 'Oslo')).toBeNull();
  });
});

describe('a form opened holding something', () => {
  const lesson = declare({
    name: 'Lesson',
    authorable: true,
    nameProperty: 'title',
    fields: { title: { type: 'string' } },
  });
  const creation = declare({
    name: 'Creation',
    authorable: true,
    nameProperty: 'title',
    fields: { title: { type: 'string', required: true }, about: { type: 'string' }, stars: { type: 'number' } },
    relations: { lesson: { target: 'Lesson', many: false }, tags: { target: 'Lesson', many: true } },
  });
  const declared = [lesson, creation];

  it('draws the fields asked for, and writes what it was given for the others', () => {
    const form = recordForm('Creation', declared, {
      only: ['about', 'title', 'nothing'],
      values: { title: 'Tote', lesson: 'l1', unknown: 'x' },
    })!;
    expect(form.rows.map((row) => row.name)).toEqual(['about', 'title']);
    expect(form.initial).toEqual({ about: '', title: 'Tote' });
    expect(recordFormChanged(form, {}, {})).toBe(false);
    expect(recordFormArgs(form, { ...form.initial }, {})).toMatchObject({ fields: { title: 'Tote', lesson: 'l1' } });
  });

  it('opens a link on the record it was given, which can be taken off', () => {
    const form = recordForm('Creation', declared, { values: { title: 'Tote', lesson: { id: 'l1', title: 'Zips' } } })!;
    expect(form.entries).toEqual({ lesson: [{ id: 'l1', label: 'Zips', entity: 'Lesson' }] });
    expect(recordFormArgs(form, form.initial, {})!.fields).toEqual({ title: 'Tote', lesson: 'l1' });
    expect(recordFormArgs(form, form.initial, { lesson: [] })!.fields).toEqual({ title: 'Tote' });
    expect(recordFormChanged(form, {}, { lesson: [] })).toBe(true);
  });

  it('takes off a link and makes another in the same change', () => {
    const stands = {
      title: 'Tote',
      tags: [
        { id: 't1', title: 'Bags' },
        { id: 't2', title: 'Canvas' },
      ],
    };
    const form = recordForm('Creation', declared, { record: 'c1', values: stands })!;
    const tags = [
      { id: 't2', label: 'Canvas', entity: 'Lesson' },
      { id: 'new-1', label: 'Zips', entity: 'Lesson', fields: { title: 'Zips' } },
    ];
    expect(recordFormArgs(form, form.initial, { tags })).toMatchObject({
      fields: { tags: ['t2'] },
      relations: [
        { name: 'tags', many: true, entries: [{ key: 'new-1', entity: 'Lesson', fields: { title: 'Zips' } }] },
      ],
    });
  });

  it('changes a record by what differs from how it stood', () => {
    const stands = {
      id: 'c1',
      title: 'Tote',
      about: 'Canvas',
      stars: 3,
      lesson: { id: 'l1', title: 'Zips' },
      tags: [],
    };
    const form = recordForm('Creation', declared, { record: 'c1', values: stands })!;
    expect(recordFormArgs(form, form.initial, {})!.fields).toEqual({});
    expect(recordFormArgs(form, { ...form.initial, about: ' ', stars: '4' }, { lesson: [] })!.fields).toEqual({
      about: null,
      stars: 4,
      lesson: null,
    });
    const words = recordForm('Creation', declared, { record: 'c1', only: ['about'], values: stands })!;
    expect(recordFormArgs(words, { about: 'Oilcloth' }, {})!.fields).toEqual({ about: 'Oilcloth' });
  });
});
