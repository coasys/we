import { expect, it } from 'vitest';

import { executorSettings } from '../../../packages/templates/shell/src/RuntimeSettings.schema';

// Evaluate only the section gates; nested controls need no DOM to verify their visibility boundary.
function sections(runtime: Record<string, unknown>) {
  const children = executorSettings.children as Array<{ type: string; props: { condition: { $: string } } }>;
  return children.filter((node) => {
    if (node.type !== '$if') return true;
    const condition = node.props.condition.$ as string;
    return condition.split(' && ').every((path) => Boolean(runtime[path.replace('weApp.runtime.', '')]));
  });
}

it('offers live filtering without a config file or startup-config capability', () => {
  const visible = sections({ canSetExecutorLogFilter: true, canConfigureExecutor: false, executorConfigFile: '' });
  expect(visible).toHaveLength(1);
  const controls = JSON.stringify(visible);
  expect(controls).toContain('weApp.runtime.setLogPreset');
  expect(controls).toContain('weApp.runtime.revertExecutorLogFilter');
  expect(controls).toContain('weApp.runtime.loadExecutorLogFilter');
  expect(controls).not.toContain('Startup log preset');
});

it('keeps startup settings file-gated and live filtering capability-gated', () => {
  expect(sections({ canConfigureExecutor: true, executorConfigFile: '' })).toHaveLength(0);
  const visible = sections({ canConfigureExecutor: true, executorConfigFile: '/account/config.json' });
  expect(visible).toHaveLength(1);
  expect(JSON.stringify(visible)).toContain('Startup log preset');
  expect(JSON.stringify(visible)).not.toContain('weApp.runtime.revertExecutorLogFilter');
});
