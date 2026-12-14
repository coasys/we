import { lintModule } from '@we/module-testing';
import { describe, expect, it } from 'vitest';

import { captureModule, createModule } from './index';

describe('Capture', () => {
  it('is a definition the registry would accept', () => {
    const lint = lintModule(captureModule);
    expect(lint.problems).toEqual([]);
    expect(lint.warnings).toEqual([]);
  });

  it('exports the factory the generated registry imports', () => {
    expect(createModule({ components: {} })).toBe(captureModule);
  });
});
