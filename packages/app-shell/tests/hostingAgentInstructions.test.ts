import { describe, expect, it } from 'vitest';

import { hostingAgentInstructions } from '../src/shared/hosting/agentInstructions';

describe('hosting instructions for an AI agent', () => {
  it('fills only current non-secret facts into the setup steps', () => {
    const text = hostingAgentInstructions({
      platform: 'electron',
      tlsPort: '14443',
      publicUrl: 'wss://host.example:14443/api/v1/ws',
      certificateSet: true,
      privateKeySet: false,
    });
    expect(text).toContain('Electron desktop app');
    expect(text).toContain('TLS port: 14443');
    expect(text).toContain('https://host.example:14443');
    expect(text).toContain('Certificate file already selected: yes');
    expect(text).toContain('Private key file already selected: no');
    for (const phrase of [
      'What this is:',
      'in the background',
      '/api/v1/ws',
      'TCP passthrough',
      'HoloFuel payments are separate',
      'existing reverse proxy',
      'several machines',
      'another validation machine',
      'Re-saving alone does not reload',
      'CGNAT',
      'FRITZ!Box',
      'DNS-only',
      'Let’s Encrypt',
      'HTTP-01',
      'DNS-01',
      'scoped DNS token',
      'cron',
      'systemd user timer',
      'Tailscale Funnel',
      'Save connection settings',
      'Verify HTTPS and WSS',
      'Do not run unknown scripts',
    ])
      expect(text).toContain(phrase);
    expect(text.split('\n').length).toBeGreaterThanOrEqual(60);
    expect(text.split('\n').length).toBeLessThanOrEqual(80);
    expect(text).not.toMatch(/ad4m-executor|--tls-/);
  });
  it('defaults unknown facts safely and never serializes extra secrets or unsafe URLs', () => {
    const facts = {
      tlsPort: 'secret-port',
      publicUrl: 'https://user:secret-password@host.example/?token=secret-token',
      certificateSet: true,
      privateKeySet: true,
      password: 'secret-smtp',
      privateKey: 'secret-key',
      adminCredential: 'secret-admin',
    };
    const text = hostingAgentInstructions(facts);
    expect(text).toContain('TLS port: 12001');
    expect(text).toContain('App/platform: not known');
    expect(text).not.toContain('secret-');
    expect(text).not.toContain('user:');
  });
});
