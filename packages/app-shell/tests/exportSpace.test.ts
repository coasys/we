/**
 * A space saved as an app: what goes in, what is left behind and said so, and that the file is one
 * the installer reads — exported, then read back and landed as an install would land it.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { readBundle } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { bundlePieces } from '../src/shared/bundles/bundlePieces';
import { bundleIdOf, type SpaceFacts, spaceToBundle } from '../src/shared/bundles/exportSpace';

const template = {
  schemaVersion: 1,
  id: 'blank-slate-1a2b3c4d',
  meta: { name: 'Elm Road' },
  type: 'Column',
  children: [],
  _fromSpace: true,
} as unknown as TemplateSchema;
const section = {
  schemaVersion: 1,
  id: 'Map_of_tools',
  meta: { name: 'Map', role: 'view' },
  type: 'Column',
  children: [],
} as unknown as TemplateSchema;

const facts: SpaceFacts = {
  name: 'Elm Road Tool Share',
  description: 'Neighbours lending tools.',
  author: { did: 'did:me' },
  template,
  sections: [section],
  theme: { name: 'Moss', icon: 'leaf', overrides: '{"colors":{"accent":"#4a7"}}', css: null },
  recordTypes: [
    {
      name: 'Item',
      icon: 'wrench',
      manifest: {
        entities: {
          Item: { properties: { name: { type: 'string', predicate: 'we://shape/item/name' } } },
        },
      } as never,
    },
  ],
  workflows: [
    {
      name: 'Loan',
      entities: ['Item'],
      states: [{ name: 'Home' }, { name: 'Lent' }],
      transitions: [{ from: 'Home', to: 'Lent' }],
    },
  ],
  policy: 'community',
  enabledModules: ['globe'],
};

describe('a space saved as an app', () => {
  it('holds its layout, sections, look, kinds of record, flows and a starter for a space like it', () => {
    const exported = spaceToBundle(facts);
    if (!exported.bundle) throw new Error(exported.problems.join(' '));
    const { bundle } = exported;
    expect(bundle.id).toBe('elm-road-tool-share');
    expect(bundle.display).toEqual({ spaces: 'theirs' });
    expect(bundle.templates?.map((t) => t.id)).toEqual(['space', 'view-1']);
    // Nothing is kept of where the template was read from: installed, it is the app's.
    expect(bundle.templates?.[0]).not.toHaveProperty('_fromSpace');
    expect(bundle.theme).toEqual({
      id: 'theme',
      name: 'Moss',
      icon: 'leaf',
      overrides: { colors: { accent: '#4a7' } },
    });
    expect(bundle.recordTypes?.map((r) => r.name)).toEqual(['Item']);
    expect(bundle.workflows?.map((w) => w.name)).toEqual(['Loan']);
    expect(bundle.starters).toEqual([
      {
        id: 'space',
        name: 'Elm Road Tool Share',
        description: 'Neighbours lending tools.',
        icon: 'squares-four',
        settings: { defaultThemeId: 'theme', enabledModules: ['globe'] },
        template: 'space',
        policy: 'community',
      },
    ]);
    expect(exported.notes).toEqual([]);
  });

  it('saves a template that reaches it as a reactive store, a proxy no structured clone can copy', () => {
    const proxied = <T extends object>(value: T): T => new Proxy(value, {});
    const template = facts.template!;
    const exported = spaceToBundle({
      ...facts,
      template: proxied(template),
      sections: facts.sections.map((section) => proxied(section)),
    });
    expect(exported.bundle?.templates?.[0]).toMatchObject({ id: 'space', type: template.type });
  });

  it('is read by the installer, and lands its starter on the installed pieces', () => {
    const exported = spaceToBundle(facts);
    const read = readBundle(JSON.parse(JSON.stringify(exported.bundle)));
    expect(read.problems).toEqual([]);
    const landed = bundlePieces(read.bundle!);
    expect(landed.starters[0]).toMatchObject({
      template: 'elm-road-tool-share--space',
      settings: { defaultThemeId: 'elm-road-tool-share--theme' },
    });
  });

  it('keeps a record’s own page, naming the section by the id it is exported under', () => {
    const recordViews = { Item: 'Map_of_tools', Note: 'cards' };
    const exported = spaceToBundle({
      ...facts,
      template: { ...template, meta: { ...template.meta, recordViews } } as TemplateSchema,
    });
    const own = exported.bundle?.templates?.find((piece) => piece.id === 'space');
    expect(own?.meta.recordViews).toEqual({ Item: 'view-1', Note: 'cards' });
  });

  it('says what does not travel: a built-in layout, and rules of the space’s own', () => {
    const exported = spaceToBundle({ ...facts, template: undefined, policy: null });
    if (!exported.bundle) throw new Error(exported.problems.join(' '));
    expect(exported.bundle.starters?.[0]).not.toHaveProperty('template');
    expect(exported.bundle.starters?.[0]).not.toHaveProperty('policy');
    expect(exported.notes).toHaveLength(2);
  });

  it('refuses a look it cannot read rather than writing a file without it', () => {
    const exported = spaceToBundle({ ...facts, theme: { name: 'Broken', overrides: '{not json', css: null } });
    expect(exported.bundle).toBeNull();
  });

  it('names the app from the space, in the letters an id may have', () => {
    expect(bundleIdOf('Café  Ñandú — Club!')).toBe('cafe-nandu-club');
    expect(bundleIdOf('***')).toBe('space');
  });
});
