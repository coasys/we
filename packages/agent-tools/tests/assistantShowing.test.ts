/**
 * The assistant showing rather than telling: pointing at part of the screen, putting choices in front
 * of the person, and taking back its last reply — each a tool the host carries out, so these tests
 * stand in for the host and check what the tools ask of it and what they tell the model.
 */
import type { EntityManifestEntry } from '@we/backend-shared';
import { encodeTemplateFile } from '@we/entities';
import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it, vi } from 'vitest';

import { assistantToolsets } from '../src/assistant/assistant';
import { bindRecordToolset, type RecordHost, type SessionToolset } from '../src/core/conversation';
import { prepareForModel } from '../src/records/template/nodeAliases';
import { templateToolset } from '../src/records/template/templateToolset';
import { createChoicesToolset, OFFER_CHOICES } from '../src/session/choices';
import { createPointToolset, POINT_AT } from '../src/session/point';
import { createUndoToolset, UNDO_LAST_CHANGE } from '../src/session/undo';

const template = {
  type: 'Column',
  meta: { name: 'T', description: '', icon: 'cube' },
  children: [
    { id: 'aaaaaaaaaa', type: 'we-text', children: ['Tools'] },
    { id: 'bbbbbbbbbb', type: 'we-text', children: ['Events'] },
  ],
};

/** A Template record as the host hands one over: the schema as the JSON file holds it. */
function templateHost(): RecordHost & { written: Record<string, unknown>[] } {
  const written: Record<string, unknown>[] = [];
  const file = `data:application/json;base64,${encodeTemplateFile(template as unknown as TemplateSchema).data_base64}`;
  let properties: Record<string, unknown> = { schema: file, version: 3 };
  return {
    written,
    read: (entity, id) =>
      Promise.resolve(entity === 'Template' && id === 'tpl' ? { id, className: 'Template', properties } : undefined),
    write: (_entity, _id, next) => {
      written.push(next);
      properties = { ...properties, ...next };
      return Promise.resolve();
    },
    create: () => Promise.resolve('new'),
  };
}

describe('point_at', () => {
  const targets = [{ name: 'space_settings_button', description: 'The gear.' }];

  it('points at one of the host’s targets by name', async () => {
    const point = vi.fn(() => Promise.resolve('Lit up.'));
    const tools = createPointToolset({ targets, point });
    expect(await tools.call(POINT_AT, { target: 'space_settings_button', label: 'Settings' })).toEqual({
      text: 'Lit up.',
    });
    expect(point).toHaveBeenCalledWith({ target: 'space_settings_button' }, 'Settings');
  });

  it('points at a layout node by the alias template_read gave it, as its permanent id', async () => {
    const point = vi.fn(() => Promise.resolve('Lit up.'));
    const records = templateHost();
    const tools = createPointToolset({ targets, template: { recordId: 'tpl', records }, point });
    const alias = Object.entries(aliasesOf()).find(([, real]) => real === 'bbbbbbbbbb')![0];
    await tools.call(POINT_AT, { target: alias, label: 'Your events' });
    expect(point).toHaveBeenCalledWith({ node: 'bbbbbbbbbb' }, 'Your events');
  });

  it('refuses a name it does not have, and an alias the layout does not', async () => {
    const tools = createPointToolset({
      targets,
      template: { recordId: 'tpl', records: templateHost() },
      point: () => Promise.resolve(''),
    });
    expect((await tools.call(POINT_AT, { target: '.gear', label: '' })).text).toMatch(
      /^Error: .*space_settings_button/,
    );
    expect((await tools.call(POINT_AT, { target: 'n99', label: '' })).text).toMatch(
      /^Error: The layout has no node n99/,
    );
  });
});

/** Alias → permanent id, as `template_read` numbers them. */
function aliasesOf(): Record<string, string> {
  const tree = prepareForModel(template as never);
  const out: Record<string, string> = {};
  for (let i = 1; i < 10; i++) {
    const real = tree.realId(`n${i}`);
    if (real) out[`n${i}`] = real;
  }
  return out;
}

describe('offer_choices', () => {
  const themes = [
    { id: 'dark', name: 'Dark' },
    { id: 'forest', name: 'Forest' },
  ];

  it('waits for the pick and says which', async () => {
    const tools = createChoicesToolset({ choose: () => Promise.resolve(1) });
    const answer = await tools.call(OFFER_CHOICES, {
      question: 'How should the week look?',
      choices: [{ label: 'A list' }, { label: 'A calendar' }],
    });
    expect(answer).toEqual({ text: 'The person picked "A calendar".' });
  });

  it('gives the space a look of its own from a theme picked, and says what it wrote', async () => {
    const applyTheme = vi.fn(() => Promise.resolve('theme-1'));
    const tools = createChoicesToolset({ choose: () => Promise.resolve(0), themes, applyTheme });
    const answer = await tools.call(OFFER_CHOICES, {
      question: 'Which look?',
      choices: [
        { label: 'Woodland', theme: 'forest' },
        { label: 'Night', theme: 'dark' },
      ],
    });
    expect(applyTheme).toHaveBeenCalledWith({ id: 'forest', name: 'Forest' });
    expect(answer.wrote).toEqual([{ entity: 'Theme', id: 'theme-1', change: 'created' }]);
  });

  it('refuses a theme it was not offered, and fewer than two cards', async () => {
    const tools = createChoicesToolset({
      choose: () => Promise.resolve(0),
      themes,
      applyTheme: () => Promise.resolve(''),
    });
    expect(
      (await tools.call(OFFER_CHOICES, { question: 'Q', choices: [{ label: 'a', theme: 'pink' }, { label: 'b' }] }))
        .text,
    ).toMatch(/^Error: `theme` on "a"/);
    expect((await tools.call(OFFER_CHOICES, { question: 'Q', choices: [{ label: 'a' }] })).text).toMatch(/^Error:/);
  });

  it('says so when nothing was picked', async () => {
    const tools = createChoicesToolset({ choose: () => Promise.resolve(null) });
    expect((await tools.call(OFFER_CHOICES, { question: 'Q', choices: [{ label: 'a' }, { label: 'b' }] })).text).toBe(
      'The person did not pick any of them.',
    );
  });
});

describe('undo', () => {
  it('asks the host to undo the last reply and passes on what it said', async () => {
    const tools = createUndoToolset({ undoLast: () => Promise.resolve('Put back 2 changes.') });
    expect(await tools.call(UNDO_LAST_CHANGE, {})).toEqual({ text: 'Put back 2 changes.' });
  });

  it('a record toolset’s write keeps the values it replaced, for an undo to put back', async () => {
    const records = templateHost();
    const tools = bindRecordToolset(templateToolset, records);
    const alias = Object.entries(aliasesOf()).find(([, real]) => real === 'aaaaaaaaaa')![0];
    const answer = await tools.call('template_update', {
      id: 'tpl',
      version: 3,
      patches: [{ targetId: alias, node: { children: ['Our tools'] } }],
    });
    expect(answer.text).toMatch(/^Saved as version 4/);
    const [change] = answer.wrote!;
    expect(change).toMatchObject({ entity: 'Template', id: 'tpl', change: 'updated' });
    expect(change.before?.version).toBe(3);
    expect(String(change.before?.schema)).toMatch(/^data:application\/json/);
  });
});

describe('the assistant’s toolsets', () => {
  const data = { dataset: {}, invoker: 'did:me', invoke: () => Promise.resolve(undefined) };
  const names = (sets: SessionToolset[]) => sets.flatMap((s) => s.tools.map((t) => t.name));
  const may = { template: true, theme: true, models: true, flows: true, policy: true };

  it('offers pointing, choices and undo where the host carries them out', () => {
    const sets = assistantToolsets({
      data,
      may,
      point: { targets: [], point: () => Promise.resolve('') },
      choices: { choose: () => Promise.resolve(null) },
      undo: { undoLast: () => Promise.resolve('') },
    });
    expect(names(sets)).toEqual(expect.arrayContaining([POINT_AT, OFFER_CHOICES, UNDO_LAST_CHANGE]));
  });

  it('offers no theme cards to somebody who may not change the look', () => {
    const sets = assistantToolsets({
      data,
      may: { ...may, theme: false },
      choices: {
        choose: () => Promise.resolve(null),
        themes: [{ id: 'dark', name: 'Dark' }],
        applyTheme: () => Promise.resolve('x'),
      },
    });
    const tool = sets.flatMap((s) => s.tools).find((t) => t.name === OFFER_CHOICES)!;
    expect(JSON.stringify(tool.parameters)).not.toContain('"theme"');
    expect(tool.writes).toBe(false);
  });

  /*
    What went wrong the first time a book club was asked for: the kind was defined, and every call
    after it in the same reply still said there was no such kind — the record tools read a list taken
    when the reply began, and the template's check was never given the space's own kinds at all.
  */
  it('can use a kind it has just defined, in the same reply, and read the documentation it is told to', async () => {
    const models: EntityManifestEntry[] = [];
    const sets = assistantToolsets({
      data: {
        ...data,
        models: () => models,
        defineModel: (definition) => {
          models.push({
            name: definition.name,
            targetClass: `we://${definition.name}`,
            properties: [
              {
                name: 'title',
                predicate: 'we://title',
                type: 'string',
                isCollection: false,
                required: true,
                writable: true,
              },
            ],
          });
          return Promise.resolve(definition.name);
        },
      },
      records: templateHost(),
      may,
    });
    const call = (name: string, args: Record<string, unknown>) =>
      sets.find((set) => set.tools.some((t) => t.name === name))!.call(name, args);

    expect((await call('define_model', { name: 'Book', properties: [{ name: 'title', type: 'text' }] })).text).toBe(
      'Defined Book. Records of it can be made now, and a template can query it.',
    );
    expect((await call('describe_space', { entity: 'Book' })).text).toMatch(/^Book/);
    const alias = Object.entries(aliasesOf()).find(([, real]) => real === 'aaaaaaaaaa')![0];
    const checked = await call('template_update', {
      id: 'tpl',
      version: 3,
      dry_run: true,
      patches: [{ targetId: alias, node: { $queries: { books: { entity: 'Book' } } } }],
    });
    expect(checked.text).toMatch(/^Valid/);
    expect((await call('get_documentation', { topic: 'template' })).text.length).toBeGreaterThan(1000);
  });
});
