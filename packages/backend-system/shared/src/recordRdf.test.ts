/** The lexical forms the RDF reading's N-Quads are written in, which the vectors take for granted. */
import { describe, expect, it } from 'vitest';

import { canonicalDouble, canonicalJson, iri, literal, TERM, toNQuads } from './recordRdf';

describe('the reading’s lexical forms', () => {
  it('writes a double in its canonical form', () => {
    expect(canonicalDouble(1)).toBe('1.0E0');
    expect(canonicalDouble(0.25)).toBe('2.5E-1');
    expect(canonicalDouble(1234)).toBe('1.234E3');
    expect(canonicalDouble(-3)).toBe('-3.0E0');
    expect(canonicalDouble(0)).toBe('0.0E0');
  });

  it('writes JSON with its keys in order and nothing else changed', () => {
    expect(canonicalJson({ b: 1, a: [{ d: true, c: null }], e: undefined })).toBe('{"a":[{"c":null,"d":true}],"b":1}');
  });

  it('escapes a literal, leaves xsd:string implicit, and keeps one line per triple', () => {
    const s = iri('https://example.org/r');
    const p = iri('https://example.org/p');
    expect(
      toNQuads([
        [s, p, literal('say "hi"\nthen go')],
        [s, p, literal('say "hi"\nthen go')],
        [s, p, literal('2', TERM.xsdInteger)],
      ]),
    ).toEqual([
      '<https://example.org/r> <https://example.org/p> "2"^^<http://www.w3.org/2001/XMLSchema#integer> .',
      '<https://example.org/r> <https://example.org/p> "say \\"hi\\"\\nthen go" .',
    ]);
  });
});
