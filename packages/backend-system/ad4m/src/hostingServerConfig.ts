/**
 * The hosting node's listener and mail settings as the executor's config file holds them:
 * `multi_user_config.tls_config` and `.smtp_config`, applied by a restart.
 *
 * The executor refuses an inline `smtp_config.password`, so the settings carry only a password file;
 * a write never puts an inline password in, and removes one should the file somehow hold it.
 */
import type { ExecutorConfig, HostingServerSettings } from '@we/backend-shared';

export const DEFAULT_TLS_PORT = 12001;
export const DEFAULT_SMTP_PORT = 587;
/** The config file's key for everything about hosting other people. */
export const MULTI_USER_KEY = 'multi_user_config';

export const DEFAULT_SERVER_SETTINGS: HostingServerSettings = {
  tlsEnabled: false,
  tlsCertPath: '',
  tlsKeyPath: '',
  tlsPort: String(DEFAULT_TLS_PORT),
  smtpEnabled: false,
  smtpHost: '',
  smtpPort: String(DEFAULT_SMTP_PORT),
  smtpUser: '',
  smtpFrom: '',
  smtpPasswordFile: '',
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** The `multi_user_config` object the file holds, or null. */
export function multiUserFrom(config: ExecutorConfig | null): Json | null {
  const entry = config?.entries.find((e) => e.key === MULTI_USER_KEY);
  return isObject(entry?.value) ? entry.value : null;
}

/** Settings from the file's `multi_user_config`; defaults where it says nothing. */
export function settingsFromMultiUser(multiUser: Json | null): HostingServerSettings {
  const tls = isObject(multiUser?.tls_config) ? multiUser.tls_config : null;
  const smtp = isObject(multiUser?.smtp_config) ? multiUser.smtp_config : null;
  return {
    tlsEnabled: tls?.enabled === true,
    tlsCertPath: str(tls?.cert_file_path),
    tlsKeyPath: str(tls?.key_file_path),
    tlsPort: typeof tls?.tls_port === 'number' ? String(tls.tls_port) : String(DEFAULT_TLS_PORT),
    smtpEnabled: smtp?.enabled === true,
    smtpHost: str(smtp?.host),
    smtpPort: typeof smtp?.port === 'number' ? String(smtp.port) : String(DEFAULT_SMTP_PORT),
    smtpUser: str(smtp?.username),
    smtpFrom: str(smtp?.from_address),
    smtpPasswordFile: str(smtp?.password_file),
  };
}

function parsePort(label: string, raw: string): number {
  const text = raw.trim();
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(`${label} must be a whole number from 1 to 65535.`);
  return n;
}

/**
 * The new `multi_user_config`: the fresh file value with only TLS/SMTP replaced. `enabled` and any key
 * this app does not know are kept as the file has them. Throws a readable reason for invalid input.
 */
export function mergeMultiUser(fresh: Json | null, f: HostingServerSettings): Json {
  const passwordFile = f.smtpPasswordFile;
  const base: Json = fresh ? { ...fresh } : { enabled: false };
  if (typeof base.enabled !== 'boolean') base.enabled = false;
  const oldTls = isObject(base.tls_config) ? base.tls_config : {};
  const oldSmtp = isObject(base.smtp_config) ? base.smtp_config : {};
  const tlsPort = parsePort('TLS port', f.tlsPort || String(DEFAULT_TLS_PORT));
  const smtpPort = parsePort('SMTP port', f.smtpPort || String(DEFAULT_SMTP_PORT));
  if (f.tlsEnabled && (!f.tlsCertPath.trim() || !f.tlsKeyPath.trim()))
    throw new Error('Choose the TLS certificate and key files.');
  if (f.smtpEnabled) {
    if (!f.smtpHost.trim() || !f.smtpUser.trim() || !f.smtpFrom.trim())
      throw new Error('Enter the SMTP host, user name and sender address.');
    if (!passwordFile) throw new Error('Enter the SMTP password or choose a password file.');
  }
  // Only write a section that is on or already present: an absent section stays absent.
  if (f.tlsEnabled || isObject(base.tls_config)) {
    base.tls_config = {
      ...oldTls,
      enabled: f.tlsEnabled,
      cert_file_path: f.tlsCertPath.trim(),
      key_file_path: f.tlsKeyPath.trim(),
      tls_port: tlsPort,
    };
  }
  if (f.smtpEnabled || isObject(base.smtp_config)) {
    const smtp: Json = {
      ...oldSmtp,
      enabled: f.smtpEnabled,
      host: f.smtpHost.trim(),
      port: smtpPort,
      username: f.smtpUser.trim(),
      from_address: f.smtpFrom.trim(),
    };
    delete smtp.password;
    if (passwordFile) smtp.password_file = passwordFile;
    else delete smtp.password_file;
    base.smtp_config = smtp;
  }
  return base;
}

/** `HostingAdminPort.serverSettingsFrom`. */
export function serverSettingsFrom(config: ExecutorConfig): HostingServerSettings {
  return settingsFromMultiUser(multiUserFrom(config));
}

/** `HostingAdminPort.serverSettingsWrite`: the one entry the settings live in. */
export function serverSettingsWrite(config: ExecutorConfig, settings: HostingServerSettings): Record<string, unknown> {
  return { [MULTI_USER_KEY]: mergeMultiUser(multiUserFrom(config), settings) };
}
