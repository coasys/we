/**
 * What the UI copy check reports, and what it leaves alone (docs/ui-copy.md).
 *
 * The second half matters as much as the first: a check that cries wolf about an id, a log line or a
 * CSS value is one people learn to skip. Each case is a few lines of source in memory.
 *
 * `node:test` rather than vitest: this is root tooling, the root has no test runner, and CI runs it
 * beside the check itself.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { check, EM_DASH_PATHS, scanRepo, scanSource } from './copy-check.mjs';

/** The phrases reported for a `.ts` source. */
const found = (source, file = 'packages/templates/shell/src/x.ts') =>
  scanSource(file, source).map((f) => f.phrase.toLowerCase());

describe('forbidden phrases', () => {
  const cases = [
    ['go on', "const a = { label: 'Go on' };"],
    ['proceed', "const a = { label: 'Proceed' };"],
    ['node', "const a = { sub: 'Restart the node now' };"],
    ['nodes', "const a = { sub: 'Older nodes refuse this.' };"],
    ['please', "const a = { hint: 'Please try again' };"],
    ['invalid', "const a = { error: 'That code is invalid' };"],
    ['act as you', "const a = { description: 'It can act as you in this space.' };"],
    ['acts as you', "const a = { description: 'It acts as you in this space.' };"],
    ['counts as you', "const a = { sub: 'A phone that counts as you' };"],
    ['bring back', "const a = { sub: 'This will bring back your keys.' };"],
    ['mnemonic', "const a = { label: 'Enter your mnemonic' };"],
    ['seed phrase', "const a = { label: 'Enter your seed phrase' };"],
    ['rotate', "const a = { label: 'Rotate master key' };"],
    ['rotated', "const a = { title: 'Rotated the master key' };"],
    ['12 words', "const a = { sub: 'Show your 12 words again.' };"],
    ['executor', "const a = { sub: 'Restart the executor to apply.' };"],
    ['unlink', "const a = { label: 'Unlink this device' };"],
    ['revoked', "const a = { title: 'Revoked this phone' };"],
    ['—', "const a = { description: 'Hosts one thing — and more.' };"],
  ];
  for (const [phrase, source] of cases) {
    it(`reports "${phrase}"`, () => {
      assert.deepEqual(found(source, 'packages/identity-portal/src/x.ts'), [phrase]);
    });
  }

  it('names the right word beside the file and line', () => {
    const [f] = scanSource('a/b.ts', "\n\nconst a = { label: 'Go on' };");
    assert.equal(f.message, 'a/b.ts:3: "Go on" -> Continue');
  });

  it('lets "12 words" through as a count and after an instruction verb', () => {
    assert.deepEqual(found("const a = { label: '3 of 12 words' };"), []);
    assert.deepEqual(found("const a = { lead: 'Enter the 12 words from your paper.' };"), []);
  });

  it('flags "12 words" as a noun after have or check', () => {
    assert.equal(found("const a = { lead: 'You have 12 words.' };").length, 1);
    assert.equal(found("const a = { lead: 'Check your 12 words are safe.' };").length, 1);
  });

  it('does not take a turn of a picture for a key rotation, nor a hyperlink for a device', () => {
    assert.deepEqual(found("const a = { label: 'Rotate image' };"), []);
    assert.deepEqual(found("const a = { label: 'Rotate 90 degrees clockwise' };"), []);
    assert.deepEqual(found("const a = { label: 'Unlink' };"), []);
    assert.deepEqual(found("const a = { label: 'Revoke invite' };"), []);
    assert.deepEqual(found("const a = { label: 'Revoke app access' };"), []);
  });

  it('applies the em dash rule only where the guide lists', () => {
    assert.ok(EM_DASH_PATHS.length > 0);
    const text = 'A thing — and more';
    assert.equal(check(text, 'packages/identity-portal/src/x.ts').length, 1);
    assert.equal(check(text, 'packages/templates/shell/src/about/Page.ts').length, 0);
  });
});

describe('where a string is read', () => {
  it('reads a string prop of a template schema', () => {
    const source = `export const page = { type: 'Text', props: { label: 'Needs your node' }, children: ['Restart the node now'] };`;
    assert.deepEqual(found(source), ['node', 'node']);
  });

  it('reads the argument of a template helper', () => {
    assert.deepEqual(found("settingRow('Keep on the node', 'Needs a restart');"), ['node']);
  });

  it('reads the quoted words inside a `$` expression of a schema', () => {
    assert.deepEqual(found(`const a = { $: "ok ? 'The node is back' : 'Hide'" };`), ['node']);
  });

  it('reads the words of a backtick template inside a `$` expression', () => {
    assert.deepEqual(found('const a = { $: "`Your node isn’t reachable at ${x}`" };'), ['node']);
  });

  it('reads the text and the attributes of a Solid component', () => {
    const source = [
      'export const A = () => (',
      '  <div>',
      '    <we-text>This node has none.</we-text>',
      '    <we-button aria-label="Executor log" label="Go on" />',
      '  </div>',
      ');',
    ].join('\n');
    assert.deepEqual(
      scanSource('a.tsx', source).map((f) => [f.line, f.phrase]),
      [
        [3, 'node'],
        [4, 'Executor'],
        [4, 'Go on'],
      ],
    );
  });

  it('reads a sentence that is not a prop', () => {
    assert.deepEqual(found("const message = 'Stopped when the node restarted';"), ['node']);
    assert.deepEqual(found('setError(`This node offers no setup. Reopen ${what}.`);'), ['node']);
  });

  it('reads one word of a schema child, and one word in the quotes of a `$` expression of one', () => {
    assert.deepEqual(found("const a = { type: 'we-button', children: ['Proceed'] };"), ['proceed']);
    assert.deepEqual(found("const a = { type: 'we-text', children: [{ $: \"ready ? 'Proceed' : 'Continue'\" }] };"), [
      'proceed',
    ]);
    assert.deepEqual(
      found("const a = { type: 'we-text', props: { label: { $: \"ready ? 'Proceed' : 'Continue'\" } } };"),
      ['proceed'],
    );
  });

  it('does not read one word that is not in a place a person reads', () => {
    assert.deepEqual(found("const a = { type: 'we-icon', props: { name: 'proceed' } };"), []);
    assert.deepEqual(
      found("const a = { type: 'we-icon', props: { name: { $: \"ready ? 'proceed' : 'stop'\" } } };"),
      [],
    );
    assert.deepEqual(found("const a = { $: \"ready ? 'proceed' : 'stop'\" };"), []);
  });

  it('reads a call that shows a message even when it starts in lower case, and a one-word label of a button helper', () => {
    assert.deepEqual(found("setError('could not reach the node');"), ['node']);
    assert.deepEqual(found("rowButton('Proceed', { $invoke: 'weApp.devices.unlink' });"), ['proceed']);
    assert.deepEqual(found("settingRow('weApp.devices.unlink');"), []);
  });

  it('reads the branches of a conditional and the parts of a sum that sit in a UI property', () => {
    assert.deepEqual(found("const a = { label: ready ? 'Proceed' : 'Continue' };"), ['proceed']);
    assert.deepEqual(found("const a = { label: 'Then ' + (ready ? 'proceed' : 'stop') };"), ['proceed']);
    assert.deepEqual(
      scanSource('a.tsx', "const A = () => <we-text label={ready ? 'Proceed' : 'Continue'} />;").length,
      1,
    );
  });

  it('reads a template literal by its text parts', () => {
    assert.deepEqual(found('const a = { sub: `Restarting the node for ${name}` };'), ['node']);
  });
});

describe('what it does not read', () => {
  it('skips comments, imports, type literals, property names and regular expressions', () => {
    const source = [
      "import { node } from 'node:fs';",
      '// Please restart the node',
      '/** The node, please. */',
      "type Kind = 'node' | 'executor';",
      "const a = { node: 1, 'the node': 2 };",
      'const b = /the node/.test(x);',
    ].join('\n');
    assert.deepEqual(found(source), []);
  });

  it('skips log lines, errors, selectors, ids and event names', () => {
    const source = [
      "console.log('Please restart the node');",
      "throw new Error('The node refused the request');",
      "document.querySelector('.node-list');",
      "const a = { id: 'the node page', testId: 'node-row', class: 'node list', type: 'node' };",
      "el.addEventListener('node-changed', go);",
      "if (kind === 'node') go();",
      "emit('Node changed now');",
    ].join('\n');
    assert.deepEqual(found(source), []);
  });

  it('skips css values, urls, paths, rpc names and lower-case identifiers', () => {
    const source = [
      "const a = { transform: 'rotate(5deg)', href: '/node', src: 'https://example.com/node' };",
      "const b = { $invoke: 'weApp.devices.unlink' };",
      "rowButton('Remove', { $invoke: 'weApp.devices.revoke' });",
      "stepButton('Replace master key', 'weApp.devices.rotateMaster', runs('rotate-master'));",
      "const c = 'rotate-master';",
      "const d = 'the_node';",
    ].join('\n');
    assert.deepEqual(found(source), []);
  });

  it('skips the properties that name a machine thing, however their value reads', () => {
    const source =
      "const a = { id: 'The node page', role: 'The node host', type: 'The node list', href: 'The node page' };";
    assert.deepEqual(found(source), []);
  });

  it('skips the AI prompt properties and the body of `<style>`', () => {
    assert.deepEqual(found("const a = { prompt: 'Describe this node in a sentence.' };"), []);
    assert.deepEqual(scanSource('a.tsx', 'const A = () => <style>The node, in css</style>;'), []);
  });

  it('does not read a value compared in a `$` expression, only the words it shows', () => {
    assert.deepEqual(found(`const a = { label: { $: "status == 'invalid' ? 'Try again' : 'Continue'" } };`), []);
    assert.deepEqual(found(`const a = { label: { $: "'node' !== kind ? 'Retry' : 'Continue'" } };`), []);
    assert.equal(found(`const a = { label: { $: "status == 'ok' ? 'Proceed' : 'Continue'" } };`).length, 1);
  });

  it('does not take a colon in a `$` expression for a button label', () => {
    assert.deepEqual(found(`button({ $: "open ? 'Hide' : 'Details'" }, 'run', []);`), []);
  });

  it('tells a toast, which a person reads, from a console line, which nobody does', () => {
    const source = [
      "toasts.error('Guest links require a node');",
      "toasts.info('The node is still counting');",
      "toastService.error('The node refused the request');",
      "console.error('The node refused the request');",
      "console.info('The node is still counting');",
    ].join('\n');
    assert.deepEqual(
      scanSource('a.ts', source).map((f) => f.line),
      [1, 2, 3],
    );
  });

  it('reads a one-word toast, which is not a sentence', () => {
    assert.equal(found("toasts.error('Invalid');").length, 1);
    assert.equal(found("toastService.warning('Proceed');").length, 1);
    assert.deepEqual(found("console.warn('Invalid');"), []);
  });
});

describe('buttons', () => {
  it('reports a colon in a button label', () => {
    assert.deepEqual(found("button('Next: Go');"), [': ']);
    assert.deepEqual(found("stepButton('Step: Next', 'weApp.x.y');"), [': ']);
  });

  it('reports a colon in the text of a button element', () => {
    const phrases = scanSource('a.tsx', 'const A = () => <we-button>Next: Go</we-button>;').map((f) => f.phrase);
    assert.deepEqual(phrases, [': ']);
  });

  it('reports a colon in the children and the label of a schema button, and in the words of a `$` expression there', () => {
    assert.deepEqual(found("const a = { type: 'we-button', children: ['Next: Go'] };"), [': ']);
    assert.deepEqual(found("const a = { type: 'we-button', props: { label: 'Next: Go' } };"), [': ']);
    assert.deepEqual(found("const a = { type: 'we-button', children: [{ $: \"ok ? 'Next: Go' : 'Stop' }\" }] };"), [
      ': ',
    ]);
    assert.deepEqual(
      found("const a = { type: 'we-button', props: { label: { $: \"ok ? 'Next: Go' : 'Stop' }\" } } };"),
      [': '],
    );
    assert.deepEqual(
      scanSource('a.tsx', 'const A = () => <we-button label="Next: Go" />;').map((f) => f.phrase),
      [': '],
    );
  });

  it('does not take the colon of a text or of another prop of a schema button for a label', () => {
    assert.deepEqual(found("const a = { type: 'we-text', children: ['Name: Go'] };"), []);
    assert.deepEqual(found("const a = { type: 'we-button', props: { name: 'Next: Go', label: 'Next' } };"), []);
  });

  it('allows a colon in a field label and a plain button', () => {
    assert.deepEqual(found("const a = { label: 'Name: ' };"), []);
    assert.deepEqual(found("button('Save');"), []);
  });
});

describe('the escape', () => {
  it('skips a line that carries ui-copy-ignore', () => {
    assert.deepEqual(found("const a = { sub: 'Restart the node now' }; // ui-copy-ignore"), []);
  });

  it('skips the line after a comment that stands alone', () => {
    const source = [
      '// ui-copy-ignore: a graph node',
      "const a = { sub: 'Planned under a node' };",
      "const b = { sub: 'The node again' };",
    ].join('\n');
    assert.deepEqual(
      scanSource('a.ts', source).map((f) => f.line),
      [3],
    );
  });

  it('skips a block between ui-copy-ignore-start and ui-copy-ignore-end', () => {
    const source = [
      '// ui-copy-ignore-start',
      "const a = { sub: 'Planned under a node' };",
      "const b = { sub: 'The nodes below' };",
      '// ui-copy-ignore-end',
      "const c = { sub: 'The node after' };",
    ].join('\n');
    assert.deepEqual(
      scanSource('a.ts', source).map((f) => f.line),
      [5],
    );
  });

  it('works in JSX', () => {
    const source = [
      'const A = () => (',
      '  <div>',
      '    {/* ui-copy-ignore */}',
      '    <we-text>This node has none.</we-text>',
      '  </div>',
      ');',
    ].join('\n');
    assert.deepEqual(scanSource('a.tsx', source), []);
  });
});

describe('this repository', () => {
  it('has no forbidden phrase in its UI strings', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    assert.deepEqual(
      scanRepo(root).map((f) => f.message),
      [],
    );
  });
});
