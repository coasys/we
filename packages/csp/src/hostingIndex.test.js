import { describe, expect, it } from 'vitest';

import { hostingIndexProblem } from './hostingIndex.js';

describe('hostingIndexProblem', () => {
  it('accepts an https address at the root, with or without the trailing slash', () => {
    expect(hostingIndexProblem('https://hosting.example.org')).toBeNull();
    expect(hostingIndexProblem('https://hosting.example.org/')).toBeNull();
    expect(hostingIndexProblem(' https://hosting.example.org:8443 ')).toBeNull();
  });

  it.each([
    ['a query', 'https://hosting.example.org?region=eu'],
    ['an empty query', 'https://hosting.example.org/?'],
    ['a fragment', 'https://hosting.example.org/#top'],
    ['credentials', 'https://user:pass@hosting.example.org'],
    ['a path', 'https://hosting.example.org/api'],
    ['http', 'http://hosting.example.org'],
    ['http on loopback', 'http://localhost:8080'],
    ['no host', 'https://'],
    ['not a URL', 'hosting.example.org'],
    ['no slashes after the scheme', 'https:hosting.example.org'],
    ['one slash after the scheme', 'https:/hosting.example.org'],
    ['backslashes', 'https:\\\\hosting.example.org'],
    ['a backslash in the host part', 'https://hosting.example.org\\@evil.example'],
    ['an empty string', '  '],
    ['a number', 42],
    ['nothing', undefined],
  ])('rejects %s', (_what, value) => {
    expect(hostingIndexProblem(value)).toEqual(expect.any(String));
  });
});
