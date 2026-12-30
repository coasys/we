/**
 * What a bundle lands as, the same for a deployment's built-in bundle and an installed one, and how
 * the app's display policy picks a space's template.
 */
import { bundlePieces } from '@shared/bundles/bundlePieces';
import { appSpacePolicy, followedTemplateId } from '@shared/bundles/display';
import type { Bundle } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const meta = (name: string, role?: string, themeId?: string) => ({
  name,
  description: '',
  icon: 'x',
  ...(role ? { role } : {}),
  ...(themeId ? { themeId } : {}),
});

const bundle = {
  format: 'we-bundle',
  formatVersion: 1,
  id: 'field-guide',
  version: '1.2.0',
  name: 'Field guide',
  description: '',
  icon: 'x',
  app: { id: 'app', type: 'Column', meta: meta('App', 'app') },
  templates: [
    { id: 'shell', type: 'Column', meta: meta('Shell', undefined, 'moss') },
    { id: 'other', type: 'Column', meta: meta('Other', undefined, 'light') },
    { id: 'species', type: 'Column', meta: meta('Species', 'view') },
  ],
  theme: { id: 'moss', name: 'Moss', overrides: {} },
  display: { spaces: 'ours', template: 'shell' },
} as unknown as Bundle;

describe('the pieces a bundle lands as', () => {
  const pieces = bundlePieces(bundle);

  it('puts every piece under the bundle’s id', () => {
    expect(pieces.app?.id).toBe('field-guide--app');
    expect(pieces.spaceTemplates.map((t) => t.id)).toEqual(['field-guide--shell', 'field-guide--other']);
    expect(pieces.views.map((t) => t.id)).toEqual(['field-guide--species']);
    expect(pieces.themes.map((t) => t.id)).toEqual(['field-guide--moss']);
  });

  it('lands the app before a session under the bundle’s id, and none where it brings none', () => {
    const base = { id: 'base', type: 'Column', meta: meta('Before sign-in', 'base') };
    const withBase = bundlePieces({ ...bundle, base } as unknown as Bundle);
    expect(withBase.base?.id).toBe('field-guide--base');
    expect(withBase.base?.source).toEqual({ bundle: 'field-guide', version: '1.2.0', piece: 'base' });
    // Landed as a copy: the bundle itself is not changed.
    expect(base.id).toBe('base');
    expect(pieces.base).toBeUndefined();
  });

  it('says where each template came from', () => {
    expect(pieces.views[0].source).toEqual({ bundle: 'field-guide', version: '1.2.0', piece: 'species' });
  });

  it('rewrites the references a bundle makes to its own pieces, and only those', () => {
    expect(pieces.spaceTemplates[0].meta.themeId).toBe('field-guide--moss');
    expect(pieces.spaceTemplates[1].meta.themeId).toBe('light');
    expect(pieces.display).toEqual({ spaces: 'ours', template: 'field-guide--shell' });
  });

  it('points a template’s record views at the landed views, and leaves any other as written', () => {
    const inline = { type: 'Column' };
    const recordViews = { 'Species:bird': 'species', Sighting: 'cards', Call: inline };
    const landed = bundlePieces({
      ...bundle,
      templates: [
        { id: 'shell', type: 'Column', meta: { ...meta('Shell'), recordViews } },
        { id: 'species', type: 'Column', meta: meta('Species', 'view') },
      ],
    } as unknown as Bundle);
    expect(landed.spaceTemplates[0].meta.recordViews).toEqual({
      'Species:bird': 'field-guide--species',
      Sighting: 'cards',
      Call: inline,
    });
  });

  it('leaves the bundle it was given alone', () => {
    expect(bundle.templates![0].id).toBe('shell');
  });

  it('lands every theme a bundle offers, and the list a template names, under the bundle’s id', () => {
    const offering = bundlePieces({
      ...bundle,
      theme: undefined,
      themes: [
        { id: 'flat', name: 'Flat', overrides: {} },
        { id: 'glow', name: 'Glow', overrides: {} },
      ],
      app: { id: 'app', type: 'Column', meta: { ...meta('App', 'app'), themeIds: ['flat', 'glow', 'dark'] } },
    } as unknown as Bundle);
    expect(offering.themes.map((t) => t.id)).toEqual(['field-guide--flat', 'field-guide--glow']);
    expect(offering.app?.meta.themeIds).toEqual(['field-guide--flat', 'field-guide--glow', 'dark']);
  });

  it('lands its pages under the bundle’s id, and points the brand’s About at the landed one', () => {
    const paged = bundlePieces({
      ...bundle,
      pages: [{ id: 'about', type: 'Column', meta: meta('About', 'page') }],
      brand: { name: 'Field Guide', aboutPage: 'about' },
    } as unknown as Bundle);
    expect(paged.pages.map((t) => t.id)).toEqual(['field-guide--about']);
    expect(paged.pages[0].source).toEqual({ bundle: 'field-guide', version: '1.2.0', piece: 'about' });
    expect(paged.brand?.aboutPage).toBe('field-guide--about');
    expect(paged.spaceTemplates.map((t) => t.id)).not.toContain('field-guide--about');
  });

  it('carries the brand and the sign-in screen as they are', () => {
    const branded = bundlePieces({
      ...bundle,
      brand: { name: 'Field Guide', mark: '<svg/>' },
      bootScreen: { type: 'Column' },
    } as unknown as Bundle);
    expect(branded.brand).toEqual({ name: 'Field Guide', mark: '<svg/>' });
    expect(branded.bootScreen).toEqual({ type: 'Column' });
    expect(pieces.brand).toBeUndefined();
  });

  it('points a starter’s template and theme at the landed pieces, and leaves a built-in’s name alone', () => {
    const started = bundlePieces({
      ...bundle,
      starters: [
        { id: 'own', settings: { defaultTemplateId: 'shell', defaultThemeId: 'moss', autoInterpret: true } },
        { id: 'builtIn', settings: { defaultTemplateId: 'workshop', defaultThemeId: 'dark' } },
      ],
    } as unknown as Bundle);
    expect(started.starters.map((s) => s.settings)).toEqual([
      { defaultTemplateId: 'field-guide--shell', defaultThemeId: 'field-guide--moss', autoInterpret: true },
      { defaultTemplateId: 'workshop', defaultThemeId: 'dark' },
    ]);
    expect(pieces.starters).toEqual([]);
  });

  it('forks a starter’s template from the landed piece, and a built-in’s by its own name', () => {
    const started = bundlePieces({
      ...bundle,
      starters: [
        { id: 'own', template: 'shell' },
        { id: 'builtIn', template: 'workshop' },
      ],
    } as unknown as Bundle);
    expect(started.starters.map((s) => s.template)).toEqual(['field-guide--shell', 'workshop']);
  });
});

describe('the app’s display policy', () => {
  const sources = [bundlePieces(bundle)];

  it('shows every space with the bundle’s template while its app is the one in use', () => {
    expect(appSpacePolicy('field-guide--app', sources)).toEqual({ template: 'field-guide--shell', every: true });
    expect(followedTemplateId('space-own', appSpacePolicy('field-guide--app', sources))).toBe('field-guide--shell');
  });

  it('by default, shows only the spaces with no template of their own its way', () => {
    const byDefault = bundlePieces({ ...bundle, display: { spaces: 'default', template: 'shell' } } as Bundle);
    const policy = appSpacePolicy('field-guide--app', [byDefault]);
    expect(policy).toEqual({ template: 'field-guide--shell', every: false });
    expect(followedTemplateId('space-own', policy)).toBe('space-own');
    expect(followedTemplateId(undefined, policy)).toBe('field-guide--shell');
  });

  it('leaves spaces their own in any other app, or when the bundle says so', () => {
    expect(appSpacePolicy('we-app', sources)).toBeUndefined();
    const theirs = bundlePieces({ ...bundle, display: { spaces: 'theirs' } } as Bundle);
    expect(appSpacePolicy('field-guide--app', [theirs])).toBeUndefined();
    expect(followedTemplateId('space-own', undefined)).toBe('space-own');
  });
});
