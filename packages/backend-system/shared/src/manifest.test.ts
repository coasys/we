import { describe, expect, it } from 'vitest';

import {
  CONTAINMENT_PREDICATE,
  type EntityManifest,
  getProperty,
  getRelation,
  resolvesPolymorphically,
  validateManifest,
} from './manifest';

// A hand-authored manifest for a domain that is NOT WE's (a library) — proving the format is
// backend- and domain-neutral, i.e. it serves third parties describing their own entities.
const library: EntityManifest = {
  version: '1',
  entities: {
    Book: {
      properties: {
        title: { type: 'string', required: true },
        publishedAt: { type: 'datetime' },
        pageCount: { type: 'number' },
      },
      relations: {
        author: { target: 'Author', cardinality: 'one', reverseOf: 'books' },
        tags: { target: 'Tag', cardinality: 'many' },
      },
    },
    Author: {
      properties: { name: { type: 'string', required: true } },
      relations: { books: { target: 'Book', cardinality: 'many' } },
    },
    Tag: {
      properties: { label: { type: 'string', required: true } },
      relations: {},
    },
  },
};

describe('EntityManifest', () => {
  it('refuses a property named like a field every record already has', () => {
    const result = validateManifest({
      version: '1',
      entities: { Book: { properties: { author: { type: 'string' }, title: { type: 'string' } }, relations: {} } },
    } as never);
    expect(result.valid).toBe(false);
    if (!result.valid)
      expect(result.errors).toContainEqual({
        path: 'entities.Book.properties.author',
        message: expect.stringContaining('"author" is a field every record already has'),
      });
  });

  it('validates a well-formed, non-WE manifest', () => {
    const result = validateManifest(library);
    expect(result.valid).toBe(true);
    if (result.valid) expect(Object.keys(result.manifest.entities)).toEqual(['Book', 'Author', 'Tag']);
  });

  it('accepts an adoption rule of ask, auto or never, and refuses any other word', () => {
    const withRule = (adoption: string) =>
      validateManifest({
        version: '1',
        entities: { Book: { properties: { title: { type: 'string' } }, relations: {}, extractable: true, adoption } },
      } as never);
    for (const rule of ['ask', 'auto', 'never']) expect(withRule(rule).valid).toBe(true);
    const refused = withRule('sometimes');
    expect(refused.valid).toBe(false);
    if (!refused.valid) expect(refused.errors[0].path).toContain('Book.adoption');
  });

  it('rejects a structurally invalid manifest (bad scalar type)', () => {
    const bad = { version: '1', entities: { X: { properties: { n: { type: 'int' } }, relations: {} } } };
    const result = validateManifest(bad);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.errors[0].path).toContain('X.properties.n.type');
  });

  it('rejects a relation pointing at an unknown entity', () => {
    const bad: EntityManifest = {
      version: '1',
      entities: { Book: { properties: {}, relations: { author: { target: 'Ghost', cardinality: 'one' } } } },
    };
    const result = validateManifest(bad);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors).toContainEqual({
        path: 'entities.Book.relations.author.target',
        message: 'unknown target entity "Ghost"',
      });
    }
  });

  it('rejects two relations that each name the other as reverseOf, since neither owns the link', () => {
    const bad: EntityManifest = {
      version: '1',
      entities: {
        Book: { properties: {}, relations: { author: { target: 'Author', cardinality: 'one', reverseOf: 'books' } } },
        Author: { properties: {}, relations: { books: { target: 'Book', cardinality: 'many', reverseOf: 'author' } } },
      },
    };
    const result = validateManifest(bad);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors).toEqual([
        {
          path: 'entities.Author.relations.books.reverseOf',
          message: expect.stringContaining('"Author.books" and "Book.author" each name the other as reverseOf'),
        },
      ]);
    }
  });

  it('rejects a reverseOf that is not a relation on the target', () => {
    const bad: EntityManifest = {
      version: '1',
      entities: {
        Book: { properties: {}, relations: { author: { target: 'Author', cardinality: 'one', reverseOf: 'nope' } } },
        Author: { properties: {}, relations: {} },
      },
    };
    const result = validateManifest(bad);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.errors[0].message).toContain('"nope" is not a relation on "Author"');
  });

  it('lookup helpers resolve properties and relations (what the IR compiler needs)', () => {
    expect(getProperty(library, 'Book', 'title')).toEqual({ type: 'string', required: true });
    expect(getRelation(library, 'Book', 'author')).toEqual({
      target: 'Author',
      cardinality: 'one',
      reverseOf: 'books',
    });
    expect(getRelation(library, 'Book', 'missing')).toBeUndefined();
  });

  describe('ordered and polymorphic relations', () => {
    it('accepts an ordered untyped collection — the shape the field exists for', () => {
      // A collection's children name no target class and are still in the order somebody dragged
      // them into, so the two halves have to be declarable together.
      const result = validateManifest({
        version: '1',
        entities: {
          Collection: { properties: {}, relations: { children: { target: '', cardinality: 'many', ordered: true } } },
        },
      });
      expect(result.valid).toBe(true);
    });

    it('accepts containment under the one predicate, or with none named', () => {
      for (const predicate of [CONTAINMENT_PREDICATE, undefined]) {
        const result = validateManifest({
          version: '1',
          entities: {
            Folder: {
              properties: {},
              relations: { items: { target: '', cardinality: 'many', containment: true, predicate } },
            },
          },
        });
        expect(result.valid).toBe(true);
      }
    });

    it('rejects containment under any other predicate', () => {
      // Containment is the one relation every backend names the same way, so a space reads the same
      // whatever holds it. A manifest spelling its own would be overruled silently by the backend.
      const result = validateManifest({
        version: '1',
        entities: {
          Folder: {
            properties: {},
            relations: { items: { target: '', cardinality: 'many', containment: true, predicate: 'app://holds' } },
          },
        },
      });
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.errors[0].message).toContain(CONTAINMENT_PREDICATE);
    });

    it('rejects ordered on a relation holding one record', () => {
      const result = validateManifest({
        version: '1',
        entities: {
          Book: { properties: {}, relations: { author: { target: 'Author', cardinality: 'one', ordered: true } } },
          Author: { properties: {}, relations: {} },
        },
      });
      expect(result.valid).toBe(false);
      if (!result.valid) expect(result.errors[0].message).toContain('no order to declare');
    });

    it('treats an untyped relation as polymorphic without being told', () => {
      // The default is not a convenience: with no target there is no shape to hydrate against, so
      // the alternative to reading each member as its own class is a failed read, not a cheaper one.
      expect(resolvesPolymorphically({ target: '', cardinality: 'many' })).toBe(true);
    });

    it('leaves a typed relation alone unless it says otherwise', () => {
      expect(resolvesPolymorphically({ target: 'Author', cardinality: 'one' })).toBe(false);
      // A relation naming a base class is the case that must declare it — nothing about the target
      // says whether the members are plain nodes or a mix of subclasses.
      expect(resolvesPolymorphically({ target: 'WeNode', cardinality: 'many', polymorphic: true })).toBe(true);
    });

    it('lets an untyped relation opt out explicitly', () => {
      expect(resolvesPolymorphically({ target: '', cardinality: 'many', polymorphic: false })).toBe(false);
    });
  });
});

describe('a type from a vocabulary outside WE', () => {
  const question = (over: Partial<EntityManifest['entities'][string]> = {}): EntityManifest => ({
    version: '1',
    entities: {
      Question: {
        namespace: 'conv://',
        typed: false,
        properties: { text: { type: 'string', predicate: 'conv://text', required: true } },
        relations: {},
        ...over,
      },
    },
  });

  it('may name its namespace and carry no type statement', () => {
    expect(validateManifest(question()).valid).toBe(true);
    expect(validateManifest(question({ namespace: 'https://example.org/ns#' })).valid).toBe(true);
  });

  it('needs a required property when it carries no type statement, since that is how its records are known', () => {
    const result = validateManifest(question({ properties: { text: { type: 'string', predicate: 'conv://text' } } }));
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.errors.map((e) => e.path)).toContain('entities.Question.typed');
  });

  it('refuses a namespace that is not an IRI prefix', () => {
    for (const namespace of ['conv', 'conv://Question', 'not an iri']) {
      const result = validateManifest(question({ namespace }));
      expect(result.valid, namespace).toBe(false);
      if (!result.valid) expect(result.errors.map((e) => e.path)).toContain('entities.Question.namespace');
    }
  });
});
