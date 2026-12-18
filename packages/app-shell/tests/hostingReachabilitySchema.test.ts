import { describe, expect, it } from 'vitest';

import { hostingReachabilityStep } from '../../templates/shell/src/HostingReachability.schema';

describe('the reachability step', () => {
  it('wires the probe and keeps the operator help behind disclosures', () => {
    const schema = JSON.stringify(hostingReachabilityStep);
    for (const phrase of [
      'hostingVerifyReachability',
      'hostingReachability.outcome',
      'hostingReachability.private',
      'Verify HTTPS and WSS',
      'private address can’t be published',
      'No certificate? Use a tunnel',
      'What the check proves',
      'Email for hosted users',
      // Each help body sits in a `$if` on its toggle, so it renders only when opened.
      'local.hostingHelpReach',
      'local.hostingHelpCheck',
      'local.hostingHelpEmail',
      'hostingSaveServerSettings',
      'hostingChooseServerFile',
      'hostingRestartServer',
      'TLS certificate file',
      'SMTP',
    ])
      expect(schema).toContain(phrase);
    expect(schema).not.toContain('hostingWizardContinue');
    expect(schema).not.toContain('ad4m-executor');
    expect(schema).not.toContain('--tls-cert');
  });

  it('clears the Copied tick when a copy starts, and sets it to what the copy answered', () => {
    const find = (node: unknown): Record<string, unknown> | undefined => {
      if (Array.isArray(node)) return node.map(find).find(Boolean);
      if (node === null || typeof node !== 'object') return undefined;
      const record = node as Record<string, unknown>;
      const click = record.onClick;
      if (Array.isArray(click) && JSON.stringify(click).includes('hostingCopyAgentInstructions')) return record;
      return Object.values(record).map(find).find(Boolean);
    };
    const button = find(hostingReachabilityStep);
    expect(button?.onClick).toEqual([
      { $setLocal: 'hostingCopied', value: false },
      expect.objectContaining({
        $invoke: 'weApp.runtime.hostingCopyAgentInstructions',
        onSuccess: [{ $setLocal: 'hostingCopied', value: { $: 'result' } }],
      }),
    ]);
  });
});
