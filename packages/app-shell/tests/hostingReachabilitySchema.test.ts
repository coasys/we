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
});
