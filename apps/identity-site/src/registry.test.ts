import { describe, expect, it } from 'vitest';

import { staticRegistry } from './registry.ts';

describe('staticRegistry', () => {
  const registry = staticRegistry({ 'https://dev.coasys.app': 'Coasys' });

  it("knows an app by its exact origin and says the build's name for it", () => {
    expect(registry('https://dev.coasys.app')).toEqual({
      origin: 'https://dev.coasys.app',
      name: 'Coasys',
      callbacks: ['https://dev.coasys.app/'],
    });
  });

  it('makes whole addresses on the app’s own origin of the paths an answer may go to', () => {
    const listed = staticRegistry({ 'https://a.test': { name: 'A', callbacks: ['/signed-in', '/'] } });
    expect(listed('https://a.test')?.callbacks).toEqual(['https://a.test/signed-in', 'https://a.test/']);
  });

  it('knows no other origin: not a sibling host, a port, a scheme or a lookalike suffix', () => {
    for (const origin of [
      'https://evil.coasys.app',
      'https://dev.coasys.app:8443',
      'http://dev.coasys.app',
      'https://dev.coasys.app.evil.test',
      '',
      'null',
    ]) {
      expect(registry(origin), origin).toBeUndefined();
    }
  });

  it('does not take Object.prototype names for apps', () => {
    expect(registry('constructor')).toBeUndefined();
    expect(registry('__proto__')).toBeUndefined();
  });
});
