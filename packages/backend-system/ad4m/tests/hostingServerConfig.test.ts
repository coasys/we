/**
 * The hosting node's listener and mail settings, read from and written into the executor's config
 * file (`multi_user_config`).
 */
import type { ExecutorConfig } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SERVER_SETTINGS,
  mergeMultiUser,
  serverSettingsFrom,
  serverSettingsWrite,
  settingsFromMultiUser,
} from '../src/hostingServerConfig';

const config = (value: unknown): ExecutorConfig => ({
  file: '/data/ad4m/executor-config.json',
  restartPending: false,
  entries: [{ key: 'multi_user_config', kind: 'object', value, writableFrom: 'this-machine', pinned: false }],
});

describe('mergeMultiUser', () => {
  it('keeps enabled and unknown keys, nests tls_port and never writes an inline password', () => {
    const merged = mergeMultiUser(
      { enabled: true, future_key: 1, smtp_config: { password: 'leak', extra: 'x' } },
      {
        ...DEFAULT_SERVER_SETTINGS,
        tlsEnabled: true,
        tlsCertPath: '/c.pem',
        tlsKeyPath: '/k.pem',
        smtpEnabled: true,
        smtpHost: 'smtp.example',
        smtpUser: 'u',
        smtpFrom: 'a@b',
        smtpPasswordFile: '/pw',
      },
    );
    expect(merged).toEqual({
      enabled: true,
      future_key: 1,
      tls_config: { enabled: true, cert_file_path: '/c.pem', key_file_path: '/k.pem', tls_port: 12001 },
      smtp_config: {
        extra: 'x',
        enabled: true,
        host: 'smtp.example',
        port: 587,
        username: 'u',
        from_address: 'a@b',
        password_file: '/pw',
      },
    });
  });
  it('rejects bad ports, missing files and SMTP without a password file', () => {
    expect(() => mergeMultiUser(null, { ...DEFAULT_SERVER_SETTINGS, tlsPort: '70000' })).toThrow(/TLS port/);
    expect(() => mergeMultiUser(null, { ...DEFAULT_SERVER_SETTINGS, tlsEnabled: true })).toThrow(/certificate/);
    expect(() =>
      mergeMultiUser(null, {
        ...DEFAULT_SERVER_SETTINGS,
        smtpEnabled: true,
        smtpHost: 'h',
        smtpUser: 'u',
        smtpFrom: 'f',
      }),
    ).toThrow(/password/);
  });
  it('leaves absent sections absent when off', () => {
    expect(mergeMultiUser(null, DEFAULT_SERVER_SETTINGS)).toEqual({ enabled: false });
  });
  it('reads settings with defaults', () => {
    expect(settingsFromMultiUser(null)).toEqual(DEFAULT_SERVER_SETTINGS);
    expect(settingsFromMultiUser({ tls_config: { enabled: true, tls_port: 443 } }).tlsPort).toBe('443');
  });
});

describe('the port members', () => {
  it('read the settings from the config file, and write them as its one multi_user_config entry', () => {
    const file = config({ enabled: true, tls_config: { enabled: true, cert_file_path: '/c', key_file_path: '/k' } });
    const settings = serverSettingsFrom(file);
    expect(settings).toMatchObject({ tlsEnabled: true, tlsCertPath: '/c', tlsKeyPath: '/k', tlsPort: '12001' });
    expect(serverSettingsWrite(file, { ...settings, tlsPort: '8443' })).toEqual({
      multi_user_config: {
        enabled: true,
        tls_config: { enabled: true, cert_file_path: '/c', key_file_path: '/k', tls_port: 8443 },
      },
    });
  });
});
