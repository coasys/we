import type { ExecutorConfig, RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCredential } from '../src/shared/credential';
import type { PlatformStorage } from '../src/shared/platform/port';
import type { ExecutorHost } from '../src/shared/platform/types';
import {
  createHostingServer,
  DEFAULT_SERVER_FIELDS,
  fieldsFromConfig,
  HOSTING_RESUME_KEY,
  mergeMultiUser,
} from '../src/shared/stores/runtime/hostingServer';
import { reactivityPorts } from './support/engines';

const FILE = '/data/ad4m/executor-config.json';
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await flush();
  expect(ok()).toBe(true);
};

function memoryStorage(): PlatformStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function runtimePort(multiUser: unknown, opts: { refuse?: boolean; file?: string | null } = {}) {
  let value = multiUser;
  const writes: Record<string, unknown>[] = [];
  const port = {
    executorConfig: vi.fn(async (): Promise<ExecutorConfig> => ({
      file: opts.file === undefined ? FILE : opts.file,
      restartPending: false,
      entries: [{ key: 'multi_user_config', kind: 'object', value, writableFrom: 'this-machine', pinned: false }],
    })),
    setExecutorConfig: vi.fn(async (set: Record<string, unknown>) => {
      writes.push(set);
      if (opts.refuse) return { restartPending: false, refused: [{ key: 'multi_user_config', reason: 'local-only' }] };
      value = set.multi_user_config;
      return { restartPending: true, refused: [] };
    }),
  } as unknown as RuntimeAdminPort;
  return { port, writes, set: (v: unknown) => (value = v) };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

describe('mergeMultiUser', () => {
  it('keeps enabled and unknown keys, nests tls_port and never writes an inline password', () => {
    const merged = mergeMultiUser(
      { enabled: true, future_key: 1, smtp_config: { password: 'leak', extra: 'x' } },
      {
        ...DEFAULT_SERVER_FIELDS,
        tlsEnabled: true,
        tlsCertPath: '/c.pem',
        tlsKeyPath: '/k.pem',
        smtpEnabled: true,
        smtpHost: 'smtp.example',
        smtpUser: 'u',
        smtpFrom: 'a@b',
      },
      '/pw',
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
    expect(() => mergeMultiUser(null, { ...DEFAULT_SERVER_FIELDS, tlsPort: '70000' }, '')).toThrow(/TLS port/);
    expect(() => mergeMultiUser(null, { ...DEFAULT_SERVER_FIELDS, tlsEnabled: true }, '')).toThrow(/certificate/);
    expect(() =>
      mergeMultiUser(
        null,
        { ...DEFAULT_SERVER_FIELDS, smtpEnabled: true, smtpHost: 'h', smtpUser: 'u', smtpFrom: 'f' },
        '',
      ),
    ).toThrow(/password/);
  });
  it('leaves absent sections absent when off', () => {
    expect(mergeMultiUser(null, DEFAULT_SERVER_FIELDS, '')).toEqual({ enabled: false });
  });
  it('reads fields with defaults', () => {
    expect(fieldsFromConfig(null)).toEqual(DEFAULT_SERVER_FIELDS);
    expect(fieldsFromConfig({ tls_config: { enabled: true, tls_port: 443 } }).tlsPort).toBe('443');
  });
});

describe.each(reactivityPorts)('hosting server under %s', (_, makePort) => {
  function mount(
    node: RuntimeAdminPort | undefined,
    host: ExecutorHost | undefined,
    extra: {
      storage?: PlatformStorage;
      now?: () => number;
      verifyOk?: () => boolean;
      copyText?: (text: string) => Promise<boolean>;
    } = {},
  ) {
    const r: ReactivityPort = makePort();
    const credential = createCredential(r);
    const [active, setActive] = r.signal<RuntimeAdminPort | undefined>(node);
    const [verified, setVerified] = r.signal(false);
    const verify = vi.fn(async () => {
      setVerified(extra.verifyOk ? extra.verifyOk() : true);
    });
    let s!: ReturnType<typeof createHostingServer>;
    cleanups.push(
      r.root(() => {
        s = createHostingServer({
          reactivity: r,
          runtime: active,
          desktop: true,
          executorHost: () => host,
          credential,
          copyText: extra.copyText,
          platformName: 'electron',
          storage: extra.storage,
          now: extra.now,
          timers: globalThis,
          verify,
          verified,
          reachabilityStatus: () => 'HTTPS did not answer',
          hostingBusy: () => false,
          retry: { attempts: 3, delayMs: 1, busyWaitMs: 10 },
        });
      }),
    );
    return { s, credential, verify, setActive };
  }

  it('copies a safe prompt and reports clipboard refusal instead of success', async () => {
    const copyText = vi.fn(async (_text: string) => true);
    const { s, credential } = mount(runtimePort({ enabled: true }).port, { restart: vi.fn() }, { copyText });
    s.hostingServerSet('tlsPort', '14443');
    credential.set('never-copy-this-secret');
    await s.hostingCopyAgentInstructions('https://host.example:14443');
    expect(s.hostingAgentInstructionsCopied()).toBe(true);
    expect(copyText.mock.calls[0]?.[0]).toContain('TLS port: 14443');
    expect(copyText.mock.calls[0]?.[0]).not.toContain('never-copy-this-secret');
    copyText.mockResolvedValue(false);
    await s.hostingCopyAgentInstructions('https://host.example');
    expect(s.hostingAgentInstructionsCopied()).toBe(false);
    expect(s.hostingServerError()).toContain('clipboard access');
  });

  it('loads, saves the password through the host and merges into a fresh read', async () => {
    const node = runtimePort({ enabled: true, keep: 'me' });
    const save = vi.fn(async () => '/data/ad4m/smtp-password');
    const { s, credential } = mount(node.port, { restart: vi.fn(), saveHostingSmtpPassword: save });
    await s.loadHostingServer();
    expect(s.hostingServerFields().tlsPort).toBe('12001');
    s.hostingServerSet('smtpEnabled', true);
    s.hostingServerSet('smtpHost', 'smtp.example');
    s.hostingServerSet('smtpUser', 'u');
    s.hostingServerSet('smtpFrom', 'a@b');
    credential.set('hunter22');
    const done = s.hostingSaveServerSettings();
    // Consumed before the first await.
    expect(credential.entered()).toBe(false);
    await done;
    expect(s.hostingServerError()).toBe('');
    expect(save).toHaveBeenCalledWith('hunter22');
    expect(node.writes[0].multi_user_config).toMatchObject({
      enabled: true,
      keep: 'me',
      smtp_config: { password_file: '/data/ad4m/smtp-password', port: 587 },
    });
    expect(JSON.stringify(node.writes)).not.toContain('hunter22');
    expect(JSON.stringify(s.hostingServerFields())).not.toContain('hunter22');
    expect(s.hostingServerRestartPending()).toBe(true);
  });

  it('keeps the configured password file when no password is typed', async () => {
    const node = runtimePort({
      enabled: false,
      smtp_config: { enabled: true, host: 'h', port: 25, username: 'u', from_address: 'f', password_file: '/old' },
    });
    const { s } = mount(node.port, { restart: vi.fn() });
    await s.loadHostingServer();
    await s.hostingSaveServerSettings();
    expect(node.writes[0].multi_user_config).toMatchObject({ smtp_config: { password_file: '/old', port: 25 } });
  });

  it('asks for a file when the host cannot store a typed password', async () => {
    const node = runtimePort({ enabled: false });
    const { s, credential } = mount(node.port, { restart: vi.fn() });
    expect(s.hostingCanSaveSmtpPassword()).toBe(false);
    await s.loadHostingServer();
    credential.set('pw');
    await s.hostingSaveServerSettings();
    expect(s.hostingServerError()).toMatch(/choose.*file/i);
    expect(node.writes).toHaveLength(0);
  });

  it('reports a refused write and does not claim a pending restart', async () => {
    const node = runtimePort({ enabled: true }, { refuse: true });
    const { s } = mount(node.port, { restart: vi.fn() });
    await s.loadHostingServer();
    await s.hostingSaveServerSettings();
    expect(s.hostingServerError()).toMatch(/refused.*local-only/);
    expect(s.hostingServerRestartPending()).toBe(false);
  });

  it('restart without reload re-verifies, retrying a node still starting, never false success', async () => {
    const node = runtimePort({ enabled: true });
    let n = 0;
    const { s, verify } = mount(node.port, { restart: vi.fn(async () => {}) }, { verifyOk: () => ++n >= 2 });
    await s.hostingRestartServer('https://host.example');
    expect(verify).toHaveBeenCalledTimes(2);
    expect(s.hostingServerStatus()).toMatch(/answer/);
    expect(s.hostingServerError()).toBe('');
  });

  it('gives up after bounded retries with the probe reason', async () => {
    const node = runtimePort({ enabled: true });
    const { s, verify } = mount(node.port, { restart: vi.fn(async () => {}) }, { verifyOk: () => false });
    await s.hostingRestartServer('https://host.example');
    expect(verify).toHaveBeenCalledTimes(3);
    expect(s.hostingServerError()).toMatch(/HTTPS did not answer/);
  });

  it('stores only a non-secret resume intent before a reloading restart', async () => {
    const storage = memoryStorage();
    const node = runtimePort({ enabled: true });
    // A reloading restart never resolves in the old window.
    const { s } = mount(node.port, { restart: () => new Promise(() => {}) }, { storage, now: () => 1000 });
    void s.hostingRestartServer('https://host.example');
    await until(() => storage.data.has(HOSTING_RESUME_KEY));
    expect(JSON.parse(storage.data.get(HOSTING_RESUME_KEY)!)).toEqual({
      publicUrl: 'https://host.example',
      at: 1000,
      file: FILE,
    });
  });

  it('does not persist credentials from a URL or restart with an invalid endpoint', async () => {
    const storage = memoryStorage();
    const node = runtimePort({ enabled: true });
    const restart = vi.fn();
    const { s } = mount(node.port, { restart }, { storage, now: () => 1000 });
    await s.loadHostingServer();
    await s.hostingRestartServer('https://user:secret@host.example');
    expect(restart).not.toHaveBeenCalled();
    expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);
    expect(s.hostingServerError()).toContain('without credentials');
  });

  it('validates form errors before replacing an SMTP secret file', async () => {
    const save = vi.fn(async () => '/data/smtp-password');
    const { s, credential } = mount(runtimePort({ enabled: true }).port, {
      restart: vi.fn(),
      saveHostingSmtpPassword: save,
    });
    await s.loadHostingServer();
    s.hostingServerSet('tlsPort', '0');
    credential.set('a-new-password');
    await s.hostingSaveServerSettings();
    expect(save).not.toHaveBeenCalled();
    expect(s.hostingServerError()).toContain('TLS port');
  });

  it('resumes after reload once the port names the same file, clearing the intent first', async () => {
    const storage = memoryStorage();
    storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: 'https://h', at: 1000, file: FILE }));
    const node = runtimePort({ enabled: true });
    const { verify, setActive } = mount(undefined, { restart: vi.fn() }, { storage, now: () => 2000 });
    expect(verify).not.toHaveBeenCalled();
    setActive(node.port);
    await until(() => verify.mock.calls.length > 0);
    expect(verify).toHaveBeenCalledWith('https://h');
    expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);
  });

  it('drops an expired or foreign-file intent without probing', async () => {
    const storage = memoryStorage();
    storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: 'https://h', at: 0, file: FILE }));
    const { verify } = mount(runtimePort({}).port, { restart: vi.fn() }, { storage, now: () => 10 * 60_000 });
    await flush();
    expect(verify).not.toHaveBeenCalled();
    expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);

    storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: 'https://h', at: 1, file: '/other' }));
    const second = mount(runtimePort({}).port, { restart: vi.fn() }, { storage, now: () => 2 });
    for (let i = 0; i < 5; i++) await flush();
    expect(second.verify).not.toHaveBeenCalled();
    expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);
  });

  it('is not offered on a server or without a config port', () => {
    const remote = { ...runtimePort({}).port, onThisMachine: false } as RuntimeAdminPort;
    expect(mount(remote, { restart: vi.fn() }).s.canConfigureHostingServer()).toBe(false);
    expect(mount({} as RuntimeAdminPort, { restart: vi.fn() }).s.canConfigureHostingServer()).toBe(false);
  });
});
