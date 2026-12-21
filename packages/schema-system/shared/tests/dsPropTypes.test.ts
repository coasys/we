import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { contextData } from '../src/generated/contextData';
import { DS_PROP_TYPE_OVERRIDES } from '../src/semanticValidation';

/*
  The validator types a design-system prop as a string unless DS_PROP_TYPE_OVERRIDES says otherwise,
  so a prop the type declares as taking a number warned on every `"lineClamp": 2` until someone
  listed it. This reads the declaration itself, so a number-taking prop added to it fails here.
*/
const typesSource = readFileSync(resolve(__dirname, '../../../design-system/types/src/index.ts'), 'utf8');

function numberTakingKeys(): string[] {
  const body = /export interface DesignSystemProps[^{]*\{([\s\S]*?)\n\}/.exec(typesSource)?.[1] ?? '';
  const keys: string[] = [];
  for (const line of body.split('\n')) {
    const m = /^\s{2}([a-zA-Z]+)\??:\s*([^;]+);/.exec(line);
    if (!m) continue;
    const [, key, type] = m;
    if (key === 'styles') continue; // a record, not a value
    if (/(^|\|)\s*number\s*(\||$)/.test(type)) keys.push(key);
  }
  return keys;
}

describe('design-system prop types in the validator', () => {
  it('finds the number-taking props in the declaration', () => {
    expect(numberTakingKeys()).toContain('opacity');
  });

  it('accepts a number for every prop the declaration types as taking one', () => {
    const missing = numberTakingKeys().filter(
      (key) => !(DS_PROP_TYPE_OVERRIDES[key] ?? 'string').split('|').includes('number'),
    );
    expect(missing).toEqual([]);
  });
});

/*
  A design-system key is read off every element that takes its layer, so a component prop of the
  same name with another meaning is shadowed: `Canvas`'s `backdrop` (a dot grid) would have been
  read as a backdrop filter. A component may carry a DS key only as the DS prop itself, declared
  with the same type (CodeEditor takes the layout props that way).
*/
function declaredTypes(): Map<string, string> {
  const body = /export interface DesignSystemProps[^{]*\{([\s\S]*?)\n\}/.exec(typesSource)?.[1] ?? '';
  const out = new Map<string, string>();
  for (const line of body.split('\n')) {
    const m = /^\s{2}([a-zA-Z]+)\??:\s*([^;]+);/.exec(line);
    if (m) out.set(m[1], m[2]);
  }
  return out;
}

const normalise = (type: string): string =>
  type
    .replace(/\s*\|\s*undefined/g, '')
    .replace(/"/g, "'")
    .split('|')
    .map((part) => part.trim())
    .sort()
    .join(' | ');

describe('component props that share a name with a design-system prop', () => {
  it('are the design-system prop itself, not another prop under its name', () => {
    const ds = declaredTypes();
    const clashes: string[] = [];
    for (const component of [
      ...contextData.components,
      ...contextData.primitives.map((p) => ({ name: p.tagName, props: p.ownProps })),
    ])
      for (const prop of component.props) {
        const declared = ds.get(prop.name);
        if (declared && normalise(declared) !== normalise(prop.type))
          clashes.push(`${component.name}.${prop.name}: ${prop.type} (DS: ${declared})`);
      }
    // Already there when this check came in. The same meaning narrowed (a colour as `string`, a
    // pixel width as a number) except `ToastContainer.position` (a corner of the screen) and
    // `we-sortable.direction` (an axis), which do clash: see the follow-ups for renaming them.
    const known = [
      'ImageDisplay.width',
      'ImageDisplay.height',
      'TagDisplay.color',
      'VideoDisplay.width',
      'Deck.gap',
      'ToastContainer.position',
      'GraphView.bg',
      'we-animated-icon.color',
      'we-divider.color',
      'we-icon.color',
      'we-live-cursor.color',
      'we-sortable.direction',
      'we-sortable.gap',
    ];
    expect(clashes.filter((clash) => !known.includes(clash.split(':')[0]))).toEqual([]);
  });
});

describe('dividers', () => {
  /*
    `dividers: true` is how a template asks for rules between a box's children, and a named type
    classified as a string warned on it ("expects string, got boolean"), on every Row, Column and
    Card that used it.
  */
  it('takes true or a line style', async () => {
    const { classifyPropType } = await import('../src/semanticValidation');
    expect(classifyPropType('Dividers').split('|').sort()).toEqual(['boolean', 'string']);
    expect(DS_PROP_TYPE_OVERRIDES.dividers.split('|').sort()).toEqual(['boolean', 'string']);
  });
});
