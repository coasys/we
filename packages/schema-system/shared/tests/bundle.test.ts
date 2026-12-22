import { describe, expect, it } from 'vitest';

import { bundleFormatVersionFor, bundlePieceId, bundleThemes, readBundle, svgProblem } from '../src/bundle';

const meta = (role?: string) => ({ name: 'X', description: '', icon: 'x', ...(role ? { role } : {}) });

const minimal = () => ({
  format: 'we-bundle',
  formatVersion: 1,
  id: 'field-guide',
  version: '1.0.0',
  name: 'Field guide',
  description: 'Species and sightings',
  icon: 'binoculars',
  app: { id: 'app', type: 'Column', meta: meta('app') },
  templates: [
    { id: 'shell', type: 'Column', meta: meta() },
    { id: 'species', type: 'Column', meta: meta('view') },
  ],
  theme: { id: 'moss', name: 'Moss', overrides: {} },
  recordTypes: [{ name: 'Species', manifest: { version: '1', entities: { Species: {} } } }],
  display: { spaces: 'ours', template: 'shell' },
});

const paths = (input: unknown) => {
  const read = readBundle(input);
  return read.bundle ? [] : read.problems.map((p) => p.path);
};

describe('reading a bundle', () => {
  it('reads a well-formed bundle', () => {
    expect(readBundle(minimal())).toMatchObject({ bundle: { id: 'field-guide' }, problems: [] });
  });

  it('stops at once on a file that is not a bundle, or a format this build cannot read', () => {
    expect(paths({ format: 'something-else' })).toEqual(['format']);
    expect(paths({ ...minimal(), formatVersion: 5 })).toEqual(['formatVersion']);
    expect(paths(null)).toEqual(['']);
  });

  describe('operations, which need format 2', () => {
    const ping = {
      description: 'Make a species.',
      steps: [{ create: { entity: 'Species', fields: {} } }],
    };

    it('reads a format-2 bundle carrying them, and still reads format 1', () => {
      expect(readBundle({ ...minimal(), formatVersion: 2, operations: { ping } }).problems).toEqual([]);
      expect(readBundle({ ...minimal(), formatVersion: 2 }).problems).toEqual([]);
      expect(readBundle(minimal()).problems).toEqual([]);
    });

    it('refuses them in a bundle claiming format 1, which an older host would read without them', () => {
      expect(paths({ ...minimal(), operations: { ping } })).toEqual(['operations']);
    });

    it('refuses operations that are not the format', () => {
      const bad = { ...ping, steps: [{ upsert: {} }] };
      expect(paths({ ...minimal(), formatVersion: 2, operations: { ping: bad } })).toEqual(['operations.ping.steps.0']);
    });

    it('is written at the lowest format that holds what it carries', () => {
      expect(bundleFormatVersionFor({})).toBe(1);
      expect(bundleFormatVersionFor({ operations: {} })).toBe(1);
      expect(bundleFormatVersionFor({ operations: { ping } as never })).toBe(2);
    });
  });

  describe('slots, which need format 3', () => {
    const review = {
      name: 'review',
      entities: ['Species'],
      states: [
        { name: 'draft' },
        { name: 'checked', requires: [{ kind: 'approvals', count: 2, from: { slot: 'reviewer' } }] },
      ],
      transitions: [{ from: 'draft', to: 'checked' }],
    };
    const needsRoles = [{ slot: 'reviewer', hint: 'Checks an identification before it counts.' }];

    it('reads a format-3 bundle whose workflows count the slots it declares', () => {
      expect(readBundle({ ...minimal(), formatVersion: 3, needsRoles, workflows: [review] }).problems).toEqual([]);
      const parts = { needsParts: [{ slot: 'reviewer', hint: 'Reviewing this record.' }] };
      expect(readBundle({ ...minimal(), formatVersion: 3, ...parts, workflows: [review] }).problems).toEqual([]);
    });

    it('refuses a slot no list declares, one declared twice, a slot with no hint, and slots under format 2', () => {
      expect(paths({ ...minimal(), formatVersion: 3, workflows: [review] })).toEqual(['workflows.0.states.1']);
      expect(
        paths({ ...minimal(), formatVersion: 3, needsRoles, needsParts: needsRoles, workflows: [review] }),
      ).toEqual(['needsParts.0.slot']);
      expect(paths({ ...minimal(), formatVersion: 3, needsRoles: [{ slot: 'Reviewer', hint: 'x' }] })).toEqual([
        'needsRoles.0.slot',
      ]);
      expect(paths({ ...minimal(), formatVersion: 3, needsRoles: [{ slot: 'reviewer', hint: ' ' }] })).toEqual([
        'needsRoles.0.hint',
      ]);
      expect(paths({ ...minimal(), formatVersion: 2, needsRoles, workflows: [review] })).toEqual([
        'needsRoles',
        'workflows.0.states.1',
      ]);
    });

    it('is written at format 3 once it carries a slot', () => {
      expect(bundleFormatVersionFor({ needsRoles })).toBe(3);
      expect(bundleFormatVersionFor({ workflows: [review] as never })).toBe(3);
      expect(bundleFormatVersionFor({ needsRoles: [] })).toBe(1);
    });
  });

  it('finds the mistakes an author makes by hand', () => {
    const bundle = minimal();
    bundle.templates[1].id = 'shell';
    expect(paths(bundle)).toContain('templates.1.id');
    expect(paths({ ...minimal(), id: 'Field Guide' })).toContain('id');
    expect(paths({ ...minimal(), app: { id: 'app', type: 'Column', meta: meta() } })).toContain('app.meta.role');
    expect(
      paths({ ...minimal(), templates: [{ id: 'x', type: 'Column', meta: meta('app') }], display: undefined }),
    ).toContain('templates.0.meta.role');
  });

  it('refuses a display naming a template the bundle does not have, or a section', () => {
    expect(paths({ ...minimal(), display: { spaces: 'ours', template: 'nope' } })).toContain('display.template');
    expect(paths({ ...minimal(), display: { spaces: 'ours', template: 'species' } })).toContain('display.template');
    expect(paths({ ...minimal(), display: { spaces: 'ours' } })).toContain('display.template');
    expect(paths({ ...minimal(), display: { spaces: 'theirs' } })).toEqual([]);
  });

  it('refuses a record type whose manifest defines something else', () => {
    const bundle = minimal();
    bundle.recordTypes[0].manifest.entities = { Sighting: {} } as never;
    expect(paths(bundle)).toContain('recordTypes.0.manifest');
    expect(
      paths({ ...minimal(), recordTypes: [{ name: 'species', manifest: { version: '1', entities: {} } }] }),
    ).toContain('recordTypes.0.name');
  });

  it('refuses a bundle with nothing to install', () => {
    const {
      app: _app,
      templates: _templates,
      theme: _theme,
      display: _display,
      recordTypes: _types,
      ...empty
    } = minimal();
    expect(paths(empty)).toContain('');
  });
});

describe('one thing kept from a space', () => {
  const { app: _app, templates: _templates, theme: _theme, display: _display, recordTypes, ...bare } = minimal();

  it('may be only a kind of record, or only a flow', () => {
    expect(paths({ ...bare, recordTypes })).toEqual([]);
    const flow = {
      name: 'Review',
      entities: ['Species'],
      states: [{ name: 'new' }, { name: 'done' }],
      transitions: [{ from: 'new', to: 'done', name: 'Finish' }],
    };
    expect(paths({ ...bare, workflows: [flow] })).toEqual([]);
  });

  it('may be only a space’s rules, which must be rules', () => {
    const policy = {
      format: 1,
      permissions: [
        { action: '*', by: ['member'] },
        { action: 'Policy.edit', by: [{ role: 'admin' }] },
      ],
    };
    expect(readBundle({ ...bare, policy }).problems).toEqual([]);
    expect(paths({ ...bare, policy: 'everyone may do anything' })).toContain('policy');
  });
});

describe('workflows a bundle brings', () => {
  const sighting = {
    name: 'Confirm',
    entities: ['Species'],
    states: [{ name: 'seen', hint: 'Somebody says they saw it' }, { name: 'confirmed' }],
    transitions: [{ from: 'seen', to: 'confirmed', name: 'Confirm' }],
  };

  it('reads them in the shape a workflow is installed in', () => {
    expect(readBundle({ ...minimal(), workflows: [sighting] })).toMatchObject({
      bundle: { workflows: [{ name: 'Confirm' }] },
      problems: [],
    });
  });

  it('refuses one that is not a workflow, one that breaks a workflow’s rules, and a name used twice', () => {
    expect(paths({ ...minimal(), workflows: {} })).toContain('workflows');
    expect(paths({ ...minimal(), workflows: [{ name: 'Confirm' }] })).toContain('workflows.0');
    expect(paths({ ...minimal(), workflows: [{ ...sighting, name: 'not a name' }] })).toContain('workflows.0');
    expect(
      paths({ ...minimal(), workflows: [{ ...sighting, transitions: [{ from: 'seen', to: 'gone' }] }] }),
    ).toContain('workflows.0');
    expect(paths({ ...minimal(), workflows: [sighting, sighting] })).toContain('workflows.1.name');
  });
});

describe('the themes a bundle offers', () => {
  const two = [
    { id: 'flat', name: 'Flat', overrides: {} },
    { id: 'glow', name: 'Glow', overrides: {} },
  ];

  it('reads a list of themes, or one theme, the same way', () => {
    const { theme: _theme, ...rest } = minimal();
    expect(paths({ ...rest, themes: two })).toEqual([]);
    expect(bundleThemes({ themes: two }).map((t) => t.id)).toEqual(['flat', 'glow']);
    expect(bundleThemes(minimal() as never).map((t) => t.id)).toEqual(['moss']);
  });

  it('refuses both at once, a theme id used twice, and a theme with no overrides', () => {
    expect(paths({ ...minimal(), themes: two })).toContain('themes');
    const { theme: _theme, ...rest } = minimal();
    expect(paths({ ...rest, themes: [two[0], two[0]] })).toContain('themes.1.id');
    expect(paths({ ...rest, themes: [{ id: 'flat', name: 'Flat' }] })).toContain('themes.0.overrides');
  });

  it('counts a list of themes as something to install', () => {
    const { app: _app, templates: _templates, theme: _theme, display: _display, ...empty } = minimal();
    expect(paths({ ...empty, themes: two })).toEqual([]);
  });
});

describe('a brand', () => {
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>';

  it('reads a name, a mark, a wordmark and an About page', () => {
    expect(paths({ ...minimal(), brand: { name: 'Coasys', mark, wordmark: mark, about: '# About' } })).toEqual([]);
  });

  it('needs a name', () => {
    expect(paths({ ...minimal(), brand: { mark } })).toContain('brand.name');
  });

  it('refuses a mark that would do more than draw', () => {
    expect(paths({ ...minimal(), brand: { name: 'X', mark: '<p>not svg</p>' } })).toContain('brand.mark');
    expect(svgProblem('<svg><script>alert(1)</script></svg>')).toMatch(/script/);
    expect(svgProblem('<svg onload="x()"></svg>')).toMatch(/event handler/);
    expect(svgProblem('<svg><foreignObject/></svg>')).toMatch(/foreign/);
    expect(svgProblem('<svg><script/></svg>')).toMatch(/script/);
    expect(svgProblem('<svg><image href="https://example.com/a.png"/></svg>')).toMatch(/outside/);
    expect(svgProblem('<svg><rect fill="url(#g)"/><image href="data:image/png;base64,AA"/></svg>')).toBeNull();
    expect(svgProblem('<?xml version="1.0"?>\n<!-- made by hand -->\n<svg></svg>')).toBeNull();
  });
});

describe('pages of the app’s own', () => {
  const about = { id: 'about', type: 'Column', meta: meta('page') };

  it('reads a page, and a brand whose About is one', () => {
    expect(paths({ ...minimal(), pages: [about], brand: { name: 'X', aboutPage: 'about' } })).toEqual([]);
  });

  it('keeps pages and templates apart', () => {
    expect(paths({ ...minimal(), pages: [{ ...about, meta: meta() }] })).toContain('pages.0.meta.role');
    expect(paths({ ...minimal(), templates: [about], display: undefined })).toContain('templates.0.meta.role');
  });

  it('refuses an About page the bundle does not have', () => {
    expect(paths({ ...minimal(), brand: { name: 'X', aboutPage: 'about' } })).toContain('brand.aboutPage');
    expect(paths({ ...minimal(), pages: [about, about] })).toContain('pages.1.id');
  });

  it('takes the app’s own words for the host’s things it names, and no others', () => {
    expect(paths({ ...minimal(), brand: { name: 'X', words: { how: 'Social DNA' } } })).toEqual([]);
    expect(
      paths({
        ...minimal(),
        brand: {
          name: 'X',
          words: { record: 'Shape', records: 'Shapes', recordType: 'shape type', recordTypes: 'Shape types' },
        },
      }),
    ).toEqual([]);
    expect(paths({ ...minimal(), brand: { name: 'X', words: { settings: 'Knobs' } } })).toContain(
      'brand.words.settings',
    );
    expect(paths({ ...minimal(), brand: { name: 'X', words: { how: '' } } })).toContain('brand.words.how');
    expect(paths({ ...minimal(), brand: { name: 'X', words: 'Social DNA' } })).toContain('brand.words');
  });

  it('counts a page as something to install', () => {
    const { app: _app, templates: _templates, theme: _theme, display: _display, ...empty } = minimal();
    expect(paths({ ...empty, pages: [about] })).toEqual([]);
  });
});

describe('a sign-in screen', () => {
  it('is a node, and nothing else', () => {
    expect(paths({ ...minimal(), bootScreen: { type: 'Column' } })).toEqual([]);
    expect(paths({ ...minimal(), bootScreen: 'Column' })).toContain('bootScreen');
  });
});

describe('space starters', () => {
  const starter = { id: 'default', settings: { defaultTemplateId: 'shell' }, records: [], landmarks: {} };

  it('reads a list of starters in the shape a seed’s take', () => {
    expect(paths({ ...minimal(), starters: [starter] })).toEqual([]);
  });

  it('refuses a starter that is not one, an id used twice, and a key nothing reads', () => {
    expect(paths({ ...minimal(), starters: starter })).toEqual(['starters']);
    expect(paths({ ...minimal(), starters: [starter, starter] })).toEqual(['starters.1.id']);
    // `roles` became `landmarks`; a starter still saying it named nothing, silently.
    expect(paths({ ...minimal(), starters: [{ ...starter, roles: {} }] })).toEqual(['starters.0.roles']);
    expect(paths({ ...minimal(), starters: [{ ...starter, records: {} }] })).toEqual(['starters.0.records']);
  });
});

describe('the id a piece installs under', () => {
  it('is the bundle’s id and the piece’s, which no id of either can contain', () => {
    expect(bundlePieceId('field-guide', 'species')).toBe('field-guide--species');
    expect(paths({ ...minimal(), id: 'field--guide' })).toContain('id');
  });
});

describe('the app before a session', () => {
  const base = { id: 'base', type: 'Column', meta: meta('base') };

  it('reads a base of role "base"', () => {
    expect(paths({ ...minimal(), base })).toEqual([]);
    expect(readBundle({ ...minimal(), base }).bundle?.base).toEqual(base);
  });

  it('keeps the base in "base" and nowhere else', () => {
    expect(paths({ ...minimal(), base: { ...base, meta: meta() } })).toContain('base.meta.role');
    expect(paths({ ...minimal(), base: { ...base, meta: meta('app') } })).toContain('base.meta.role');
    expect(paths({ ...minimal(), templates: [...minimal().templates, base] })).toContain('templates.2.meta.role');
    expect(paths({ ...minimal(), pages: [base] })).toContain('pages.0.meta.role');
  });

  it('refuses a base whose id another piece has', () => {
    expect(paths({ ...minimal(), base: { ...base, id: 'app' } })).toContain('base.id');
  });
});
