/**
 * Golden test: the compiler is faithful on everything the manifest layer can express.
 *
 * Every hand-written WE model is projected to its manifest entry (the neutral-expressible
 * subset: predicates, scalar types, required/writable, resolveLanguage, typed relations and
 * cardinality), compiled back into a dynamic class through the public decorator API, and the
 * compiled class's own generated shape is projected again — the two projections must be
 * identical. Type statements, defaults, and enums are outside the projection by design (the
 * module compile path writes its own; models needing the rest stay decorated).
 */
import type { Ad4mModel, SHACLShape } from '@coasys/ad4m';
import { CONTAINMENT_PREDICATE, type EntityManifest } from '@we/backend-shared';
import { FILE_STORAGE_LANGUAGE, getEntityPredicates } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { AD4M_CONTAINMENT_PREDICATE } from '../src/containment';
import { WeNode } from '../src/entities';
import { buildEntityFromEntry, compileManifest, CORE_VOCABULARY, manifestToEntries } from '../src/manifestCompiler';
import { buildEntityManifest } from '../src/perspectiveHelpers';
import { ROOT_MODELS, SPACE_MODELS } from '../src/sdnaEntities';

type Shaped = { generateSHACL: () => { shape: SHACLShape | null } };

const ALL_MODELS = [...new Set<unknown>([...ROOT_MODELS, ...SPACE_MODELS])] as Array<typeof Ad4mModel>;

function entryOf(model: { name: string } & Shaped) {
  const shape = model.generateSHACL().shape;
  if (!shape) throw new Error(`${model.name}: no shape generated`);
  return buildEntityManifest([{ name: model.name, shape }])[0];
}

describe('manifest compiler — golden round-trip over every hand-written model', () => {
  for (const model of ALL_MODELS) {
    it(`round-trips ${model.name}`, () => {
      const original = entryOf(model as unknown as { name: string } & Shaped);

      // Compile from the projection alone. Relations resolve back to the hand-written classes so
      // conformance metadata derives from the same targets the original used.
      // sh:class URIs use the node-shape name ("SignalShape") — resolve both forms, exactly as
      // the runtime's buildEntityClasses does.
      const byName = new Map(ALL_MODELS.map((m) => [m.name, m]));
      const compiled = buildEntityFromEntry(original, {
        classResolver: (name) => byName.get(name) ?? byName.get(name.replace(/Shape$/, '')),
      });

      const recompiled = entryOf(compiled as unknown as { name: string } & Shaped);

      // targetClass is namespaced by the runtime and not part of the projection contract.
      const strip = ({ targetClass: _t, ...rest }: typeof original) => ({
        ...rest,
        properties: [...rest.properties].sort((a, b) => a.name.localeCompare(b.name)),
      });
      expect(strip(recompiled)).toEqual(strip(original));
    });
  }
});

describe('file-valued properties', () => {
  // The projection the golden test compares (name/predicate/type/resolveLanguage/…) does not
  // carry transforms, so a compiled model could silently lose the data-URI read and the
  // round-trip would still pass. These assert against the generated shape itself.
  const shapeOf = (cls: unknown) => (cls as Shaped).generateSHACL().shape!;

  it('distinguishes a file read back rendered from one read back raw', () => {
    // WE stores both kinds: avatars and image blocks read as data URIs, while stored templates,
    // themes and editor state are decoded by the caller. Collapsing them would either break
    // rendering or corrupt what the caller decodes, so `readAs` is explicit.
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Doc: {
            properties: {
              image: { type: 'string', format: 'file', readAs: 'dataUri' },
              blob: { type: 'string', format: 'file' },
              caption: { type: 'string' },
            },
            relations: {},
          },
        },
      },
      { moduleId: 'test' },
    );

    const props = shapeOf(classes.Doc).properties;
    const image = props.find((p) => p.name === 'image')!;
    const blob = props.find((p) => p.name === 'blob')!;
    const caption = props.find((p) => p.name === 'caption')!;

    expect(image.resolveLanguage).toBe(FILE_STORAGE_LANGUAGE);
    expect(image.transform, 'declared readAs: dataUri').toBeDefined();

    expect(blob.resolveLanguage, 'still stored as a file').toBe(FILE_STORAGE_LANGUAGE);
    expect(blob.transform, 'but handed back for the caller to decode').toBeUndefined();

    // A plain scalar declares no storage language at all, and gains no transform. Absence is the
    // declaration: AD4M reads an unset `resolveLanguage` as "store this as a deterministic typed
    // literal" — the indexed fast path — where `'literal'` would ask for a signed envelope.
    expect(caption.resolveLanguage).toBeUndefined();
    expect(caption.transform).toBeUndefined();
  });

  it('carries declared defaults onto the class and its stored initial value', () => {
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Task: {
            properties: {
              status: { type: 'string', default: 'todo' },
              weight: { type: 'number', default: 3 },
            },
            relations: {},
          },
        },
      },
      { moduleId: 'test' },
    );

    const instance = new (classes.Task as unknown as new () => Record<string, unknown>)();
    expect(instance.status).toBe('todo');
    expect(instance.weight).toBe(3);
  });

  it('matches how the hand-written models declare the same thing', () => {
    // Space.avatar is the reference: file storage + data-URI transform.
    const spaceImage = shapeOf(ALL_MODELS.find((m) => m.name === 'Space')!).properties.find(
      (p) => p.name === 'avatar',
    )!;
    const compiled = compileManifest(
      {
        version: '1',
        entities: {
          X: { properties: { avatar: { type: 'string', format: 'file', readAs: 'dataUri' } }, relations: {} },
        },
      },
      { moduleId: 'test', predicates: { 'X.avatar': 'we://image' } },
    );
    const compiledImage = shapeOf(compiled.X).properties.find((p) => p.name === 'avatar')!;

    expect(compiledImage.path).toBe(spaceImage.path);
    expect(compiledImage.resolveLanguage).toBe(spaceImage.resolveLanguage);
    expect(typeof compiledImage.transform).toBe(typeof spaceImage.transform);
  });
});

describe('compileManifest — module-declared entities', () => {
  const manifest = {
    version: '1',
    entities: {
      Note: {
        properties: {
          title: { type: 'string' as const },
          content: { type: 'string' as const },
          pinned: { type: 'boolean' as const },
          viewCount: { type: 'number' as const, required: true },
        },
        relations: {
          attachments: { target: 'Attachment', cardinality: 'many' as const },
          author: { target: 'Attachment', cardinality: 'one' as const },
        },
      },
      Attachment: {
        properties: { url: { type: 'string' as const } },
        relations: {},
      },
    },
  };

  it('mints every predicate inside the module subtree, sharing nothing by accident', () => {
    const entries = manifestToEntries(manifest, { moduleId: 'notes' });
    const note = entries.find((e) => e.name === 'Note')!;
    const byName = Object.fromEntries(note.properties.map((p) => [p.name, p.predicate]));

    // Names that happen to match core vocabulary are NOT quietly bound to it: a module's `title`
    // is its own until the author says otherwise. Predicates are a one-way door, so inheriting a
    // shared name by accident is not a trade the compiler gets to make.
    expect(byName.title).toBe('we://module/notes/title');
    expect(byName.content).toBe('we://module/notes/content');
    expect(byName.pinned).toBe('we://module/notes/pinned');
    expect(byName.viewCount).toBe('we://module/notes/viewCount');
    expect(byName.attachments).toBe('we://module/notes/attachments');
  });

  it('names the forward a reverse relation inverts, beside marking it reverse', () => {
    // A `reverseOf` read has no setter of its own; the entry is where a caller moving the link learns
    // which property the other end writes it through.
    const entries = manifestToEntries(
      {
        version: '1',
        entities: {
          Book: {
            properties: {},
            relations: { chapters: { target: 'Chapter', cardinality: 'many' as const } },
          },
          Chapter: {
            properties: {},
            relations: { book: { target: 'Book', cardinality: 'one' as const, reverseOf: 'chapters' } },
          },
        },
      },
      { moduleId: 'notes' },
    );
    const book = entries.find((e) => e.name === 'Chapter')!.properties.find((p) => p.name === 'book');
    expect(book).toMatchObject({ reverse: true, reverseOf: 'chapters', relatedEntity: 'Book' });
  });

  it("stores a reverse relation with no predicate of its own under its forward's", () => {
    // Minted under its own name, the reverse read a predicate nothing writes, and an include of it
    // read null.
    const entries = manifestToEntries(
      {
        version: '1',
        entities: {
          Book: {
            properties: {},
            relations: {
              chapters: { target: 'Chapter', cardinality: 'many' as const },
              shelf: { target: 'Shelf', cardinality: 'one' as const, predicate: 'test://on_shelf' },
            },
          },
          Chapter: {
            properties: {},
            relations: { book: { target: 'Book', cardinality: 'one' as const, reverseOf: 'chapters' } },
          },
          Shelf: {
            properties: {},
            relations: { books: { target: 'Book', cardinality: 'many' as const, reverseOf: 'shelf' } },
          },
        },
      },
      { moduleId: 'notes' },
    );
    const predicate = (entity: string, relation: string) =>
      entries.find((e) => e.name === entity)!.properties.find((p) => p.name === relation)!.predicate;
    expect(predicate('Chapter', 'book')).toBe('we://module/notes/chapters');
    expect(predicate('Chapter', 'book')).toBe(predicate('Book', 'chapters'));
    // A forward with a predicate of its own lends that one.
    expect(predicate('Shelf', 'books')).toBe('test://on_shelf');
  });

  it('gives both ends of a pair that each name the other as reverseOf the same predicate', () => {
    const entries = manifestToEntries(
      {
        version: '1',
        entities: {
          Book: {
            properties: {},
            relations: { author: { target: 'Author', cardinality: 'one' as const, reverseOf: 'books' } },
          },
          Author: {
            properties: {},
            relations: { books: { target: 'Book', cardinality: 'many' as const, reverseOf: 'author' } },
          },
        },
      },
      { moduleId: 'notes' },
    );
    const predicate = (entity: string, relation: string) =>
      entries.find((e) => e.name === entity)!.properties.find((p) => p.name === relation)!.predicate;
    expect(predicate('Author', 'books')).toBe('we://module/notes/books');
    expect(predicate('Book', 'author')).toBe('we://module/notes/books');
  });

  it('stores a containment relation as the one containment predicate, whatever it would have minted', () => {
    // Containment is how anything reading the graph finds a record's context, so it cannot live in
    // a module's own subtree the way its other relations do.
    const entries = manifestToEntries(
      {
        version: '1',
        entities: {
          Folder: {
            properties: {},
            relations: { items: { target: '', cardinality: 'many' as const, containment: true } },
          },
        },
      },
      { moduleId: 'notes' },
    );
    const folder = entries.find((e) => e.name === 'Folder')!;
    expect(folder.properties.find((p) => p.name === 'items')!.predicate).toBe(CONTAINMENT_PREDICATE);
  });

  it('reports containment by its neutral key and stores it as AD4M’s own has_child', () => {
    // The entries are also what `schemas.entries` hands the rest of WE, so they keep the neutral
    // key; the class they compile to is what writes links, and it writes AD4M's containment.
    const declaration: EntityManifest = {
      version: '1',
      entities: {
        Folder: {
          properties: {},
          relations: { items: { target: '', cardinality: 'many' as const, containment: true } },
        },
      },
    };
    const classes = compileManifest(declaration, { moduleId: 'notes' });
    const stored = (classes.Folder as unknown as Shaped)
      .generateSHACL()
      .shape!.properties.find((p) => p.name === 'items')!.path;
    expect(stored).toBe(AD4M_CONTAINMENT_PREDICATE);
  });

  it('shares a core predicate when the declaration asks for it', () => {
    // Opting in is what makes generic UI keyed on `we://name` work against a module's entity.
    const entries = manifestToEntries(manifest, {
      moduleId: 'notes',
      predicates: { 'Note.title': CORE_VOCABULARY.title },
    });
    const note = entries.find((e) => e.name === 'Note')!;
    expect(note.properties.find((p) => p.name === 'title')!.predicate).toBe('we://title');
  });

  it('honours explicit predicate overrides', () => {
    const entries = manifestToEntries(manifest, {
      moduleId: 'notes',
      predicates: { 'Note.pinned': 'we://module/notes/is_pinned' },
    });
    const note = entries.find((e) => e.name === 'Note')!;
    expect(note.properties.find((p) => p.name === 'pinned')!.predicate).toBe('we://module/notes/is_pinned');
  });

  it('compiles installable classes with a type statement and typed relations', () => {
    const classes = compileManifest(manifest, { moduleId: 'notes' });
    expect(Object.keys(classes).sort()).toEqual(['Attachment', 'Note']);

    const noteShape = (classes.Note as unknown as Shaped).generateSHACL().shape!;
    // The type statement: `rdf:type` and the class IRI, under the module subtree.
    const typeStatement = noteShape.properties.find((p) => p.hasValue !== undefined);
    expect(typeStatement?.path).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
    expect(typeStatement?.hasValue).toBe('we://module/notes/Note');
    expect(noteShape.targetClass).toBe('we://module/notes/Note');

    // Typed relation carries its target class for include/conformance.
    const attachments = noteShape.properties.find((p) => p.name === 'attachments');
    expect(attachments?.maxCount).toBeUndefined();
    const author = noteShape.properties.find((p) => p.name === 'author');
    expect(author?.maxCount).toBe(1);

    // Numeric scalar with required carries minCount; predicates all resolvable.
    const viewCount = noteShape.properties.find((p) => p.name === 'viewCount');
    expect(viewCount?.minCount).toBe(1);

    // Every predicate the compiled class writes is inside the module subtree or core vocabulary —
    // i.e. it would pass the module registry's predicate enforcement — or is the type statement.
    const predicates = getEntityPredicates(classes.Note);
    for (const predicate of predicates) {
      const allowed =
        predicate.startsWith('we://module/notes/') ||
        /^we:\/\/[a-z_]+$/.test(predicate) ||
        predicate === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
      expect(allowed, `unexpected predicate ${predicate}`).toBe(true);
    }
  });
});

describe('a manifest extending the core vocabulary', () => {
  it('inherits WeNode’s relations under their core predicates, though the manifest does not declare WeNode', () => {
    // How a space shape arrives: a manifest holding only itself, naming a parent in the core manifest.
    const shape: EntityManifest = {
      version: '1',
      entities: {
        Sighting: {
          extends: 'WeNode',
          properties: { species: { type: 'string', predicate: 'we://shape/abc/species' } },
          relations: {},
        },
      },
    };
    const [entry] = manifestToEntries(shape, { moduleId: 'shape/abc' });
    const byName = Object.fromEntries(entry.properties.map((p) => [p.name, p.predicate]));
    expect(byName.species).toBe('we://shape/abc/species');
    expect(byName.responses).toBe('we://response');
    expect(byName.signals).toBe('we://signal');
  });

  it('reads an inherited reverse relation backwards, as the hand-written models do', () => {
    // `partOf` is `CollectionBlock.children` read from the child's end. Compiled as a forward
    // relation it reads the record's own children instead of its container — and makes every
    // runtime-compiled entity look like a container to anything matching shapes by relation.
    const classes = compileManifest(
      {
        version: '1',
        entities: { Sighting: { extends: 'WeNode', properties: { species: { type: 'string' } }, relations: {} } },
      },
      { moduleId: 'shape/abc' },
    );
    const kinds = (cls: unknown) =>
      Object.fromEntries(
        (cls as Shaped)
          .generateSHACL()
          .shape!.properties.map((p) => [p.name, (p as { relationKind?: string }).relationKind]),
      );
    const compiled = kinds(classes.Sighting);
    const handWritten = kinds(ALL_MODELS.find((m) => m.name === 'TextBlock'));

    for (const name of ['partOf', 'respondsTo', 'inThread', 'extractedFrom']) {
      expect(compiled[name], name).toBe('belongsToOne');
    }
    for (const name of ['partOf', 'respondsTo', 'inThread', 'extractedFrom', 'responses', 'thread', 'signals']) {
      expect(compiled[name], name).toBe(handWritten[name]);
    }
  });
});

describe('extends — the parent as a shape the child names', () => {
  const shapeOf = (cls: unknown) => (cls as Shaped).generateSHACL().shape!;

  const manifest: EntityManifest = {
    version: '1',
    entities: {
      // Declared after its child on purpose: build order must come from `extends`, not order.
      Sighting: {
        extends: 'BirdBase',
        properties: { species: { type: 'string' } },
        relations: {},
      },
      BirdBase: {
        abstract: true,
        properties: { wingspan: { type: 'number' } },
        relations: { sightings: { target: '', cardinality: 'many' } },
      },
    },
  };

  it('marks an abstract entity’s shape abstract', () => {
    const classes = compileManifest(manifest, { moduleId: 'birds' });
    expect(shapeOf(classes.BirdBase).isAbstract).toBe(true);
    expect(shapeOf(classes.Sighting).isAbstract).not.toBe(true);
  });

  it('declares the abstract parent through `implements` — proved by what fails without it', () => {
    /*
      `implements` asserts structure rather than writing a link, so its presence shows only in
      `checkImplements` refusing a child that lacks a name of the parent's. Flattening is what
      makes the positive case pass; the negative build below is what proves `implements` was
      declared at all — without it nothing checks, and nothing throws.
    */
    const classes = compileManifest(manifest, { moduleId: 'birds' });
    const [sighting] = manifestToEntries(manifest, { moduleId: 'birds' });
    const broken = {
      ...sighting,
      properties: sighting.properties.filter((p) => p.name !== 'wingspan'),
    };
    expect(() => buildEntityFromEntry(broken, { classResolver: () => classes.BirdBase })).toThrow(
      /implements BirdBase.*`wingspan`/,
    );
  });

  it('keeps the parent’s members flattened onto the child', () => {
    const classes = compileManifest(manifest, { moduleId: 'birds' });
    const names = shapeOf(classes.Sighting).properties.map((p) => p.name);
    expect(names).toContain('species');
    expect(names).toContain('wingspan');
    expect(names).toContain('sightings');
  });

  it('names an abstract parent by http://www.w3.org/ns/shacl#node, and a second generateSHACL writes that link once', () => {
    // `implements` still checks the child's names. It writes no link, so the parent's shape URI
    // is added on the compiled shape itself. Sighting is declared before BirdBase; the link does
    // not depend on that order. Calling generateSHACL again must not add a second link.
    const classes = compileManifest(manifest, { moduleId: 'birds' });
    const child = shapeOf(classes.Sighting);
    const parent = shapeOf(classes.BirdBase);
    expect(child.parentShapes).toContain(parent.nodeShapeUri);
    const targets = () =>
      shapeOf(classes.Sighting)
        .toLinks()
        .filter((l) => l.predicate === 'http://www.w3.org/ns/shacl#node')
        .map((l) => l.target);
    expect(targets()).toContain(parent.nodeShapeUri);
    expect(targets().filter((target) => target === parent.nodeShapeUri)).toHaveLength(1);
  });

  /** Parent `sh:class` and target class name for one relation, and the child's parent link, twice. */
  function keepsTypedParentRelation(
    classes: Record<string, unknown>,
    parentName: string,
    relationName: string,
    targetName: string,
    childName: string,
  ) {
    const read = () => {
      const parent = shapeOf(classes[parentName]);
      const target = shapeOf(classes[targetName]);
      const child = shapeOf(classes[childName]);
      const relation = parent.properties.find((property) => property.name === relationName);
      return { parent, target, child, relation };
    };
    const first = read();
    expect(first.relation?.class).toBe(first.target.nodeShapeUri);
    expect(first.relation?.targetClassName).toBe(targetName);
    expect(first.child.parentShapes).toContain(first.parent.nodeShapeUri);
    const second = read();
    expect(second.relation?.class).toBe(second.target.nodeShapeUri);
    expect(second.relation?.targetClassName).toBe(targetName);
    expect(second.child.parentShapes.filter((uri) => uri === second.parent.nodeShapeUri)).toHaveLength(1);
  }

  it('keeps a typed relation from an abstract parent to the child that extends it', () => {
    // Sighting is not in the class map while it is being built. Generating BirdBase then, to learn
    // its URI, resolves `sightings` to nothing, and the SDK keeps that shape.
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Sighting: {
            extends: 'BirdBase',
            properties: { species: { type: 'string' } },
            relations: {},
          },
          BirdBase: {
            abstract: true,
            properties: { wingspan: { type: 'number' } },
            relations: { sightings: { target: 'Sighting', cardinality: 'many' } },
          },
        },
      },
      { moduleId: 'birds' },
    );
    keepsTypedParentRelation(classes, 'BirdBase', 'sightings', 'Sighting', 'Sighting');
  });

  it('keeps a typed relation from an abstract parent to a class compiled later', () => {
    // Build order is BirdBase, then Sighting, then FieldNote. Generating BirdBase while Sighting
    // is still being built asks for FieldNote before that class exists.
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Sighting: {
            extends: 'BirdBase',
            properties: { species: { type: 'string' } },
            relations: {},
          },
          BirdBase: {
            abstract: true,
            properties: { wingspan: { type: 'number' } },
            relations: { notes: { target: 'FieldNote', cardinality: 'many' } },
          },
          FieldNote: {
            properties: { text: { type: 'string' } },
            relations: {},
          },
        },
      },
      { moduleId: 'birds' },
    );
    keepsTypedParentRelation(classes, 'BirdBase', 'notes', 'FieldNote', 'Sighting');
  });

  it('extends a concrete parent in the TypeScript sense, so the shape names it by http://www.w3.org/ns/shacl#node', () => {
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Base: { properties: { shared: { type: 'string' } }, relations: {} },
          Kid: { extends: 'Base', properties: { own: { type: 'string' } }, relations: {} },
        },
      },
      { moduleId: 'kids' },
    );
    const kid = shapeOf(classes.Kid);
    const base = shapeOf(classes.Base);
    expect(kid.parentShapes).toContain(base.nodeShapeUri);
    expect(
      kid
        .toLinks()
        .filter((l) => l.predicate === 'http://www.w3.org/ns/shacl#node')
        .map((l) => l.target),
    ).toContain(base.nodeShapeUri);
    // Flattening still stands — the link names the parent on top of carrying its members.
    expect(kid.properties.map((p) => p.name)).toEqual(expect.arrayContaining(['shared', 'own']));
  });

  it('binds a core parent the manifest does not declare through the resolver, as the generated classes do', () => {
    // `WeNode` is the case every space shape hits: abstract in the manifest, but its hand-written
    // class is deliberately not AD4M-abstract — so the child extends it in the TypeScript sense,
    // which is exactly what every generated class's `extends WeNode` already is.
    const classes = compileManifest(
      {
        version: '1',
        entities: {
          Sighting: { extends: 'WeNode', properties: { species: { type: 'string' } }, relations: {} },
        },
      },
      { moduleId: 'shape/abc', resolveExternal: (name) => (name === 'WeNode' ? WeNode : undefined) },
    );
    const sighting = shapeOf(classes.Sighting);
    const weNode = shapeOf(WeNode);
    expect(sighting.parentShapes).toContain(weNode.nodeShapeUri);
  });
});

describe('a class built from its entry alone', () => {
  it('takes its namespace from the class IRI its records are typed with', () => {
    const topic = buildEntityFromEntry(
      { name: 'Topic', properties: [{ name: 'title', predicate: 'flux://title', type: 'string' }] } as never,
      { classIri: 'flux://Topic' },
    );
    expect((topic as unknown as { getTargetClass(): string }).getTargetClass()).toBe('flux://Topic');
  });
});
