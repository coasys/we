import { describe, expect, it } from 'vitest';

import { IDENTITY_CSP, identityCspFor } from '../vite.js';

describe('identityCspFor', () => {
  const csp = identityCspFor({ origin: 'https://store.example' });
  it('lets a window run WebAssembly and reach its store, and nothing more', () => {
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(csp).toContain("connect-src 'self' https://store.example;");
    expect(csp).not.toMatch(/unsafe-inline|'unsafe-eval'|ipc:/);
  });
  it('keeps the rest of the default policy', () => {
    const rest = (p: string) => p.replace(/script-src [^;]*;|connect-src [^;]*;/g, '');
    expect(rest(csp)).toBe(rest(IDENTITY_CSP));
    expect(csp).toContain("require-trusted-types-for 'script'");
  });
});
