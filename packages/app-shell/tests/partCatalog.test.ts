/**
 * The parts catalog: one list of what modules publish, read by the library's Parts shelf
 * (`weApp.bundles.moduleParts`) and the editor's parts palette alike.
 */
import { moduleRegistry } from '@shared/registries/moduleRegistry';
import { catalogParts } from '@shared/registries/partCatalog';
import type { ModuleDefinition } from '@we/module-shared';
import { forEachNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const host = { backend: 'ad4m', framework: 'solid' };

const charts: ModuleDefinition = {
  manifest: { id: 'charty', name: 'Charty', icon: 'chart-bar' },
  contributes: {
    parts: {
      bars: { node: { type: 'Column', children: [{ type: 'we-text', children: ['bars'] }] }, label: 'Bars' },
      // A part composed of another part, as a module's panel is.
      board: { node: { type: 'Row', children: [{ type: '$part', props: { id: 'charty.bars' } }] } },
      button: {
        node: { type: 'we-button', children: [{ $: 'label' }] },
        inputs: { label: { description: 'What it says', default: 'Go' } },
      },
    },
  },
};

const alpha: ModuleDefinition = {
  manifest: { id: 'alpha', name: 'Alpha' },
  contributes: { parts: { one: { type: 'we-badge' } } },
};

function withModules<T>(run: () => T): T {
  moduleRegistry.register(charts, host);
  moduleRegistry.register(alpha, host);
  try {
    return run();
  } finally {
    moduleRegistry.unregister('charty');
    moduleRegistry.unregister('alpha');
  }
}

describe('catalogParts', () => {
  it('lists every published part by module name, then name, with the module it uses', () => {
    const parts = withModules(() => catalogParts().filter((p) => ['alpha', 'charty'].includes(p.module.id)));
    expect(parts.map((p) => p.id)).toEqual(['alpha.one', 'charty.bars', 'charty.board', 'charty.button']);
    expect(parts[1]).toMatchObject({ name: 'Bars', module: { id: 'charty', name: 'Charty', icon: 'chart-bar' } });
    // No label: its name, as a person reads it. No icon: the parts icon.
    expect(parts[2]?.name).toBe('Board');
    expect(parts[0]?.module.icon).toBe('puzzle-piece');
    expect(parts[3]?.inputs).toEqual([{ name: 'label', description: 'What it says' }]);
  });

  it('carries each part opened: nested parts inlined, no frames, so a card draws it out of any space', () => {
    const board = withModules(() => catalogParts().find((p) => p.id === 'charty.board'));
    const types: string[] = [];
    forEachNode(board!.schema!, (node) => {
      if (node.type) types.push(node.type);
    });
    expect(types).toContain('we-text');
    expect(types).not.toContain('$part');
    expect(types).not.toContain('PartFrame');
  });

  it('follows the modules registered: a module gone takes its parts with it', () => {
    withModules(() => expect(catalogParts().some((p) => p.module.id === 'charty')).toBe(true));
    expect(catalogParts().some((p) => p.module.id === 'charty')).toBe(false);
  });

  it('leaves out an unlisted part, and says which are controls', () => {
    const extra: ModuleDefinition = {
      manifest: { id: 'extra', name: 'Extra' },
      contributes: {
        parts: {
          old: { node: { type: 'Column' }, unlisted: true },
          press: { node: { type: 'we-button' }, control: true },
        },
      },
    };
    moduleRegistry.register(extra, host);
    try {
      const parts = catalogParts().filter((p) => p.module.id === 'extra');
      expect(parts.map((p) => [p.id, p.control])).toEqual([['extra.press', true]]);
    } finally {
      moduleRegistry.unregister('extra');
    }
  });

  it('pictures a part with its own example: rows for its queries, and its inputs bound around it', () => {
    const votes = [{ id: 'v1', option: 'Yes' }];
    const asks: ModuleDefinition = {
      manifest: { id: 'asks', name: 'Asks' },
      contributes: {
        parts: {
          card: {
            node: { type: 'Column', $queries: { votes: { entity: 'Vote' } }, children: [{ $: 'block.question' }] },
            example: { inputs: { block: { question: 'Tea?' } }, rows: { votes } },
          },
        },
      },
    };
    moduleRegistry.register(asks, host);
    try {
      const card = catalogParts().find((p) => p.id === 'asks.card');
      expect(card?.schema).toHaveProperty('$queries.votes');
      // A list of one: `$single` draws nothing for a record written out.
      expect(card?.picture).toMatchObject({
        type: '$each',
        props: { items: [{ question: 'Tea?' }], as: 'block' },
        children: [{ type: 'Column', $queries: {}, $localState: { votes: { type: 'array', initial: votes } } }],
      });
    } finally {
      moduleRegistry.unregister('asks');
    }
  });
});
