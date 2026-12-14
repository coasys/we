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

  it('offers the capture bar as a part, wired to its own actions, putting captures under an optional parent', () => {
    const part = captureModule.contributes?.parts?.bar as { inputs?: object; node?: unknown } | undefined;
    expect(part?.inputs).toHaveProperty('parent');
    const text = JSON.stringify(part?.node);
    for (const action of ['start', 'lock', 'send', 'cancel', 'attach'])
      expect(text).toContain(`modules.capture.${action}`);
    expect(text).toContain('parent ? { parent: parent } : {}');
  });
});
