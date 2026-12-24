import { createAd4mHostingAdmin, serverSettingsFrom, serverSettingsWrite } from '@we/backend-ad4m';
import type { ExecutorConfig, RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCredential } from '../src/shared/credential';
import type { PlatformStorage } from '../src/shared/platform/port';
import type { ExecutorHost, HostFileCheck } from '../src/shared/platform/types';
import { createHostingServer, HOSTING_RESUME_KEY, tlsListenerError } from '../src/shared/stores/runtime/hostingServer';
import { reactivityPorts } from './support/engines';

const ad4m = createAd4mHostingAdmin({ runtime: {} });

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

function runtimePort(multiUser: unknown, opts: { refuse?: boolean; file?: string | null; logTail?: string[] } = {}) {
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
    ...(opts.logTail ? { executorLogTail: vi.fn(async () => opts.logTail) } : {}),
    // The AD4M reading of the file, so the writes below are the ones a real node gets.
    // An AD4M node's own config, address and guide translations.
    hosting: {
      serverSettingsFrom,
      serverSettingsWrite,
      publicEndpoint: ad4m.publicEndpoint,
      setupGuide: ad4m.setupGuide,
    },
  } as unknown as RuntimeAdminPort;
  return { port, writes, set: (v: unknown) => (value = v) };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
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
      publicUrl?: string;
      fileCheckMs?: number;
    } = {},
  ) {
    const r: ReactivityPort = makePort();
    const credential = createCredential(r);
    const [active, setActive] = r.signal<RuntimeAdminPort | undefined>(node);
    const [verified, setVerified] = r.signal(false);
    const [typedUrl, setTypedUrl] = r.signal(extra.publicUrl ?? '');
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
          retry: { attempts: 3, delayMs: 1, busyWaitMs: 10, fileCheckMs: extra.fileCheckMs },
          publicUrl: typedUrl,
        });
      }),
    );
    return { s, credential, verify, setActive, setTypedUrl };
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
    expect(s.hostingServer().error).toContain('clipboard access');
  });

  it('loads, saves the password through the host and merges into a fresh read', async () => {
    const node = runtimePort({ enabled: true, keep: 'me' });
    const save = vi.fn(async () => '/data/ad4m/smtp-password');
    const { s, credential } = mount(node.port, { restart: vi.fn(), saveHostingSmtpPassword: save });
    await s.loadHostingServer();
    expect(s.hostingServer().fields.tlsPort).toBe('12001');
    s.hostingServerSet('smtpEnabled', true);
    s.hostingServerSet('smtpHost', 'smtp.example');
    s.hostingServerSet('smtpUser', 'u');
    s.hostingServerSet('smtpFrom', 'a@b');
    credential.set('hunter22');
    const done = s.hostingSaveServerSettings();
    // Consumed before the first await.
    expect(credential.entered()).toBe(false);
    await done;
    expect(s.hostingServer().error).toBe('');
    expect(save).toHaveBeenCalledWith('hunter22');
    expect(node.writes[0].multi_user_config).toMatchObject({
      enabled: true,
      keep: 'me',
      smtp_config: { password_file: '/data/ad4m/smtp-password', port: 587 },
    });
    expect(JSON.stringify(node.writes)).not.toContain('hunter22');
    expect(JSON.stringify(s.hostingServer().fields)).not.toContain('hunter22');
    expect(s.hostingServer().restartPending).toBe(true);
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
    expect(s.hostingServer().can.saveSmtpPassword).toBe(false);
    await s.loadHostingServer();
    credential.set('pw');
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().error).toMatch(/choose.*file/i);
    expect(node.writes).toHaveLength(0);
  });

  it('reports a refused write and does not claim a pending restart', async () => {
    const node = runtimePort({ enabled: true }, { refuse: true });
    const { s } = mount(node.port, { restart: vi.fn() });
    await s.loadHostingServer();
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().error).toMatch(/refused.*local-only/);
    expect(s.hostingServer().restartPending).toBe(false);
  });

  it('restart without reload re-verifies, retrying a node still starting, never false success', async () => {
    const node = runtimePort({ enabled: true });
    let n = 0;
    const { s, verify } = mount(
      node.port,
      { restart: vi.fn(async () => {}) },
      { verifyOk: () => ++n >= 2, publicUrl: 'https://host.example' },
    );
    await s.hostingRestartServer('https://host.example');
    expect(verify).toHaveBeenCalledTimes(2);
    expect(s.hostingServer().status).toMatch(/answer/);
    expect(s.hostingServer().error).toBe('');
  });

  it('gives up after bounded retries with the probe reason', async () => {
    const node = runtimePort({ enabled: true });
    const { s, verify } = mount(
      node.port,
      { restart: vi.fn(async () => {}) },
      { verifyOk: () => false, publicUrl: 'https://host.example' },
    );
    await s.hostingRestartServer('https://host.example');
    expect(verify).toHaveBeenCalledTimes(3);
    expect(s.hostingServer().error).toMatch(/HTTPS did not answer/);
  });

  it('does not re-verify an address the operator cleared while a retry waited', async () => {
    const node = runtimePort({ enabled: true });
    const { s, verify, setTypedUrl } = mount(
      node.port,
      { restart: vi.fn(async () => {}) },
      { verifyOk: () => false, publicUrl: 'https://host.example' },
    );
    // The field is editable again once a failed attempt enters its delay; clearing it ends the
    // retries rather than letting Verify re-save the old address.
    verify.mockImplementationOnce(async () => setTypedUrl(''));
    await s.hostingRestartServer('https://host.example');
    expect(verify).toHaveBeenCalledTimes(1);
    expect(s.hostingServer().status).toBe('Restarted.');
    expect(s.hostingServer().error).toBe('');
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
    expect(s.hostingServer().error).toContain('without credentials');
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
    expect(s.hostingServer().error).toContain('TLS port');
  });

  it('resumes after reload once the port names the same file, clearing the intent first', async () => {
    const storage = memoryStorage();
    storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: 'https://h', at: 1000, file: FILE }));
    const node = runtimePort({ enabled: true });
    // After the reload the field restores the remembered address — the one the intent names.
    const { verify, setActive } = mount(
      undefined,
      { restart: vi.fn() },
      { storage, now: () => 2000, publicUrl: 'https://h' },
    );
    expect(verify).not.toHaveBeenCalled();
    setActive(node.port);
    await until(() => verify.mock.calls.length > 0);
    expect(verify).toHaveBeenCalledWith('https://h');
    expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);
  });

  for (const saved of ['', 'https://older.example']) {
    it(`resumes the intent once after reload when the remembered URL is ${saved ? 'older' : 'empty'}`, async () => {
      const storage = memoryStorage();
      storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: 'https://h', at: 1000, file: FILE }));
      const node = runtimePort({ enabled: true });
      const { verify, setActive } = mount(
        undefined,
        { restart: vi.fn() },
        { storage, now: () => 2000, publicUrl: saved, verifyOk: () => true },
      );
      setActive(node.port);
      await until(() => verify.mock.calls.length > 0);
      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith('https://h');
      expect(storage.data.has(HOSTING_RESUME_KEY)).toBe(false);
    });
  }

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
    expect(mount(remote, { restart: vi.fn() }).s.hostingServer().can.configure).toBe(false);
    expect(mount({} as RuntimeAdminPort, { restart: vi.fn() }).s.hostingServer().can.configure).toBe(false);
  });

  it('checks the named TLS files before a save and refuses one the node could not read', async () => {
    const node = runtimePort({
      enabled: true,
      tls_config: {
        enabled: true,
        cert_file_path: '/srv/tls/fullchain.pem',
        key_file_path: '/srv/tls/privkey.pem',
        tls_port: 12001,
      },
    });
    // The typo'd path the form holds answers "not there" from the host.
    const checkFiles = vi.fn(async (files: { path: string; expect?: string }[]): Promise<HostFileCheck[]> =>
      files.map(({ path }) =>
        path === '/srv/tls/fullchian.pem'
          ? { path, exists: false, isFile: false, readable: false }
          : { path, exists: true, isFile: true, readable: true, contentOk: true },
      ),
    );
    const { s } = mount(node.port, { restart: vi.fn(), checkFiles });
    await s.loadHostingServer();
    s.hostingServerSet('tlsCertPath', '/srv/tls/fullchian.pem');
    await s.hostingSaveServerSettings();
    expect(checkFiles).toHaveBeenCalledWith([
      { path: '/srv/tls/fullchian.pem', expect: 'certificate' },
      { path: '/srv/tls/privkey.pem', expect: 'private-key' },
    ]);
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe('Certificate file not found: /srv/tls/fullchian.pem');
    expect(s.hostingServer().error).toContain('Certificate file not found');
    expect(node.writes).toHaveLength(0);
    // Retyping clears the stale word; a good path then saves.
    s.hostingServerSet('tlsCertPath', '/srv/tls/fullchain.pem');
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe('');
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().error).toBe('');
    expect(node.writes).toHaveLength(1);
  });

  it('names a directory, an unreadable file and a missing PEM block, each under its own field', async () => {
    const node = runtimePort({ enabled: true });
    const answers: Record<string, HostFileCheck> = {
      '/dir': { path: '/dir', exists: true, isFile: false, readable: false },
      '/locked': { path: '/locked', exists: true, isFile: true, readable: false, error: 'permission denied' },
      '/notpem': { path: '/notpem', exists: true, isFile: true, readable: true, contentOk: false },
    };
    const checkFiles = vi.fn(async (files: { path: string }[]) => files.map(({ path }) => answers[path]!));
    const { s } = mount(node.port, { restart: vi.fn(), checkFiles });
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/notpem');
    s.hostingServerSet('tlsKeyPath', '/locked');
    await s.hostingSaveServerSettings();
    const errs = s.hostingServer().fileErrors;
    expect(errs.tlsCertPath).toContain('does not contain a PEM certificate');
    expect(errs.tlsKeyPath).toMatch(/cannot be read \(permission denied\).*needs read access: \/locked/);
    expect(errs.smtpPasswordFile).toBe('');
    expect(node.writes).toHaveLength(0);
  });

  it('fails closed when a host that can check files does not vouch for them', async () => {
    const node = runtimePort({ enabled: true });
    const checkFiles = vi.fn(async (_files: { path: string; expect?: string }[]): Promise<HostFileCheck[]> => []);
    const restart = vi.fn();
    const { s } = mount(node.port, { restart, checkFiles });
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/srv/cert.pem');
    s.hostingServerSet('tlsKeyPath', '/srv/key.pem');

    // The check rejects: every path it was asked about is unusable, and nothing is written.
    checkFiles.mockRejectedValueOnce(new Error('IPC down'));
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe(
      'Certificate file could not be checked (IPC down): /srv/cert.pem',
    );
    expect(s.hostingServer().error).toContain('IPC down');
    expect(node.writes).toHaveLength(0);

    // A short answer: the path it left out is not vouched for.
    checkFiles.mockResolvedValueOnce([
      { path: '/srv/cert.pem', exists: true, isFile: true, readable: true, contentOk: true },
    ]);
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe('');
    expect(s.hostingServer().fileErrors.tlsKeyPath).toBe('Private key file could not be checked: /srv/key.pem');
    expect(node.writes).toHaveLength(0);

    // Opened, then the read failed: the flags say fine, the error and the missing content say not.
    checkFiles.mockResolvedValueOnce([
      { path: '/srv/cert.pem', exists: true, isFile: true, readable: true, error: 'EIO: i/o error' },
      { path: '/srv/key.pem', exists: true, isFile: true, readable: true },
    ]);
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().fileErrors.tlsCertPath).toContain('cannot be read (EIO: i/o error)');
    expect(s.hostingServer().fileErrors.tlsKeyPath).toContain('could not be checked for its PEM content');
    expect(node.writes).toHaveLength(0);
    expect(restart).not.toHaveBeenCalled();
  });

  it('checks the password file when set, unless a password is being typed over it', async () => {
    const node = runtimePort({
      enabled: true,
      smtp_config: {
        enabled: true,
        host: 'smtp.example',
        port: 25,
        username: 'u',
        from_address: 'a@b',
        password_file: '/old-password',
      },
    });
    const asked: string[] = [];
    const checkFiles = vi.fn(async (files: { path: string; expect?: string }[]) => {
      asked.push(...files.map((f) => f.path));
      return files.map(({ path }) => ({ path, exists: path !== '/old-password', isFile: true, readable: true }));
    });
    const save = vi.fn(async () => '/data/ad4m/smtp-password');
    const { s, credential } = mount(node.port, { restart: vi.fn(), checkFiles, saveHostingSmtpPassword: save });
    await s.loadHostingServer();
    // A stale file the form still names blocks the save — a fresh password must not keep it.
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().fileErrors.smtpPasswordFile).toContain('SMTP password file not found');
    expect(node.writes).toHaveLength(0);
    // A typed password replaces the file, which is then no longer what is being saved.
    credential.set('hunter33');
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().error).toBe('');
    expect(node.writes).toHaveLength(1);
    expect(asked).toEqual(['/old-password']); // only the first save asked about the file
    expect(save).toHaveBeenCalledWith('hunter33');
  });

  it('does not check a retained password file when the saved settings switch SMTP off', async () => {
    const node = runtimePort({
      enabled: true,
      smtp_config: {
        enabled: true,
        host: 'smtp.example',
        port: 25,
        username: 'u',
        from_address: 'a@b',
        password_file: '/gone-password',
      },
    });
    const checkFiles = vi.fn(async (_files: { path: string }[]): Promise<HostFileCheck[]> => []);
    const { s } = mount(node.port, { restart: vi.fn(), checkFiles });
    await s.loadHostingServer();
    // The form still names the retained path, but the proposed settings disable SMTP.
    s.hostingServerSet('smtpEnabled', false);
    await s.hostingSaveServerSettings();
    expect(checkFiles).not.toHaveBeenCalled();
    expect(s.hostingServer().error).toBe('');
    expect(node.writes[0].multi_user_config).toMatchObject({ smtp_config: { enabled: false } });
  });

  it('rechecks without the password file a credential entered mid-check replaces', async () => {
    const node = runtimePort({
      enabled: true,
      smtp_config: {
        enabled: true,
        host: 'smtp.example',
        port: 25,
        username: 'u',
        from_address: 'a@b',
        password_file: '/gone-password',
      },
    });
    const { s, credential } = mount(node.port, {
      restart: vi.fn(),
      checkFiles: async (files: { path: string }[]) => {
        credential.set('hunter44'); // the password lands while the host is still looking
        return files.map(({ path }) => ({ path, exists: false, isFile: false, readable: false }));
      },
    });
    await s.loadHostingServer();
    // A typed password replaces the file, so its being missing no longer refuses Verify.
    expect(await s.checkServerFiles()).toBeNull();
    expect(s.hostingServer().fileErrors.smtpPasswordFile).toBe('');
  });

  it('asks nothing of a host that cannot check files', async () => {
    const node = runtimePort({ enabled: true });
    const { s } = mount(node.port, { restart: vi.fn() });
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/nonexistent/cert.pem');
    s.hostingServerSet('tlsKeyPath', '/nonexistent/key.pem');
    await s.hostingSaveServerSettings();
    expect(s.hostingServer().error).toBe('');
    expect(node.writes).toHaveLength(1);
  });

  it('answers the file check for the reachability step, keeping the words under the fields', async () => {
    const node = runtimePort({ enabled: true });
    const { s } = mount(node.port, {
      restart: vi.fn(),
      checkFiles: async (files: { path: string; expect?: string }[]) =>
        files.map(({ path }) => ({ path, exists: false, isFile: false, readable: false })),
    });
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/gone/cert.pem');
    s.hostingServerSet('tlsKeyPath', '/gone/key.pem');
    const problem = await s.checkServerFiles();
    expect(problem).toContain('Certificate file not found: /gone/cert.pem');
    expect(problem).toContain('Private key file not found: /gone/key.pem');
    expect(s.hostingServer().fileErrors.tlsCertPath).toContain('not found');
  });

  it('drops a file check the form outdated while it ran, and checks the corrected form', async () => {
    const node = runtimePort({ enabled: true });
    let s!: ReturnType<typeof mount>['s'];
    let calls = 0;
    const checkFiles = vi.fn(async (files: { path: string; expect?: string }[]) => {
      // The operator corrects the path while the first check is still out.
      if (calls++ === 0) s.hostingServerSet('tlsCertPath', '/ok/cert.pem');
      return files.map(({ path }) =>
        path.startsWith('/ok/')
          ? { path, exists: true, isFile: true, readable: true, contentOk: true }
          : { path, exists: false, isFile: false, readable: false },
      );
    });
    ({ s } = mount(node.port, { restart: vi.fn(), checkFiles }));
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/missing.pem');
    s.hostingServerSet('tlsKeyPath', '/ok/key.pem');
    expect(await s.checkServerFiles()).toBeNull();
    expect(checkFiles).toHaveBeenCalledTimes(2);
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe('');
  });

  it('fails a file check that never answers in time and ignores the late answer', async () => {
    const node = runtimePort({ enabled: true });
    let finish!: (checks: HostFileCheck[]) => void;
    const checkFiles = vi.fn(
      (_files: { path: string }[]) => new Promise<HostFileCheck[]>((resolve) => (finish = resolve)),
    );
    const { s } = mount(node.port, { restart: vi.fn(), checkFiles }, { fileCheckMs: 5 });
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/stalled/cert.pem');
    s.hostingServerSet('tlsKeyPath', '/stalled/key.pem');
    const done = s.hostingSaveServerSettings();
    // The deadline fails the check and releases the save: busy drops, nothing is written.
    await until(() => s.hostingServer().error.includes('timed out'));
    expect(s.hostingServer().busy).toBe(false);
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe(
      'Certificate file could not be checked (timed out): /stalled/cert.pem',
    );
    expect(node.writes).toHaveLength(0);
    // The host answering after the deadline changes nothing.
    finish([
      { path: '/stalled/cert.pem', exists: true, isFile: true, readable: true, contentOk: true },
      { path: '/stalled/key.pem', exists: true, isFile: true, readable: true, contentOk: true },
    ]);
    await done;
    await flush();
    expect(s.hostingServer().fileErrors.tlsCertPath).toBe(
      'Certificate file could not be checked (timed out): /stalled/cert.pem',
    );
  });

  it('refuses the reachability step when the form kept changing through every check', async () => {
    const node = runtimePort({ enabled: true });
    let s!: ReturnType<typeof mount>['s'];
    let calls = 0;
    const checkFiles = vi.fn(async (files: { path: string; expect?: string }[]) => {
      s.hostingServerSet('tlsCertPath', `/moving-${calls++}.pem`);
      return files.map(({ path }) => ({ path, exists: true, isFile: true, readable: true, contentOk: true }));
    });
    ({ s } = mount(node.port, { restart: vi.fn(), checkFiles }));
    await s.loadHostingServer();
    s.hostingServerSet('tlsEnabled', true);
    s.hostingServerSet('tlsCertPath', '/a.pem');
    s.hostingServerSet('tlsKeyPath', '/b.pem');
    expect(await s.checkServerFiles()).toContain('changed while their files were being checked');
    expect(checkFiles).toHaveBeenCalledTimes(3);
  });

  it('warns while a portless HTTPS address meets a TLS port that is not 443', async () => {
    const node = runtimePort({ enabled: true });
    const { s } = mount(node.port, { restart: vi.fn() }, { publicUrl: 'https://hosting-test.ad4m.dev' });
    await s.loadHostingServer();
    expect(s.hostingServer().fields.tlsPort).toBe('12001');
    expect(s.hostingServer().urlHint).toContain('https://hosting-test.ad4m.dev:12001');
    // A port in the address, or 443 as the node's, means exactly the listener's port: no hint.
    const withPort = mount(node.port, { restart: vi.fn() }, { publicUrl: 'https://host:12001' });
    await withPort.s.loadHostingServer();
    expect(withPort.s.hostingServer().urlHint).toBe('');
    s.hostingServerSet('tlsPort', '443');
    expect(s.hostingServer().urlHint).toBe('');
  });

  it('says why the restarted node listens nowhere when its own log says', async () => {
    const node = runtimePort(
      { enabled: true },
      {
        logTail: [
          '[2025-01-01T00:00:00Z INFO  ad4m] executor started',
          '[2025-01-01T00:00:01Z ERROR ad4m_executor::api] API HTTPS listener on port 12001 not started: TLS config error for certificate /srv/tls/fullchian.pem and key /srv/tls/privkey.pem: No such file or directory (os error 2).',
        ],
      },
    );
    const { s } = mount(
      node.port,
      { restart: vi.fn(async () => {}) },
      { verifyOk: () => false, publicUrl: 'https://host.example' },
    );
    await s.hostingRestartServer('https://host.example');
    expect(s.hostingServer().error).toContain('HTTPS did not answer');
    expect(s.hostingServer().error).toContain(
      'The node started without TLS: API HTTPS listener on port 12001 not started',
    );
    expect(s.hostingServer().error).toContain('fullchian.pem');
  });

  it('does not report a restart failure once a Verify during the log read succeeded', async () => {
    const node = runtimePort({ enabled: true }, { logTail: [] });
    let ok = false;
    const { s, verify } = mount(
      node.port,
      { restart: vi.fn(async () => {}) },
      { verifyOk: () => ok, publicUrl: 'https://host.example' },
    );
    (node.port as unknown as { executorLogTail: unknown }).executorLogTail = vi.fn(async () => {
      ok = true;
      await verify(); // a manual Verify that succeeds while the log tail is read
      return [];
    });
    await s.hostingRestartServer('https://host.example');
    expect(s.hostingServer().error).toBe('');
  });

  describe('allowing sign-in at the verified origin', () => {
    const ORIGIN = 'https://host.example:12001';
    function originsPort(
      listed: unknown,
      write: () => Promise<{ restartPending: boolean; refused: { key: string; reason: string }[] }>,
      // The other executor settings the file reports, which of them a flag pins, whether a restart
      // already waits, and the port the app dialled the executor at (`null`: not known).
      more: {
        entries?: Record<string, unknown>;
        pinned?: string[];
        restartPending?: boolean;
        apiPort?: number | null;
      } = {},
    ) {
      return {
        ...(more.apiPort === null ? {} : { apiPort: more.apiPort ?? 12000 }),
        executorConfig: vi.fn(async (): Promise<ExecutorConfig> => ({
          file: FILE,
          restartPending: more.restartPending ?? false,
          entries: [
            { key: 'public_origins', kind: 'object', value: listed, writableFrom: 'this-machine', pinned: false },
            ...Object.entries(more.entries ?? {}).map(([key, value]) => ({
              key,
              kind: 'object' as const,
              value,
              writableFrom: 'this-machine' as const,
              pinned: more.pinned?.includes(key) ?? false,
            })),
          ],
        })),
        setExecutorConfig: vi.fn(write),
        hosting: { serverSettingsFrom, serverSettingsWrite, publicEndpoint: ad4m.publicEndpoint },
      } as unknown as RuntimeAdminPort;
    }
    const pending = async () => ({ restartPending: true, refused: [] });
    const LOOPBACK = (p: number) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`, `http://[::1]:${p}`];
    const ASK = 'Restart Coasys so people can sign in at this address.';
    const go = { restart: true, current: () => true };
    const tlsOn = { multi_user_config: { enabled: true, tls_config: { enabled: true } } };

    it('adds the origin, keeps the ones already there, and restarts when the write waits for one', async () => {
      const node = originsPort(['https://other.example'], pending);
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      const note = await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: ['https://other.example', ORIGIN] });
      expect(note).toContain('Restarting Coasys');
      await until(() => restart.mock.calls.length === 1);
    });

    it('writes nothing and starts no restart when the check goes stale while the config loads', async () => {
      let valid = true;
      const node = originsPort(['https://other.example'], pending);
      const load = node.executorConfig!.bind(node);
      node.executorConfig = vi.fn(async () => {
        const config = await load();
        valid = false; // the address was retyped while the config was being read
        return config;
      });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, { restart: true, current: () => valid })).toBe('');
      await flush();
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
      expect(restart).not.toHaveBeenCalled();
    });

    it('starts no restart for an origin already listed with a restart waiting once the check is stale', async () => {
      let valid = true;
      const node = originsPort([ORIGIN], pending, { restartPending: true });
      const load = node.executorConfig!.bind(node);
      node.executorConfig = vi.fn(async () => {
        const config = await load();
        valid = false;
        return config;
      });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, { restart: true, current: () => valid })).toBe('');
      await flush();
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
      expect(restart).not.toHaveBeenCalled();
    });

    it('starts no restart when the check goes stale while the write is in flight', async () => {
      let valid = true;
      const node = originsPort([], async () => {
        valid = false;
        return { restartPending: true, refused: [] };
      });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, { restart: true, current: () => valid })).toBe('');
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it('keeps the executor’s own loopback origins when the list is empty on a loopback-only listener', async () => {
      const node = originsPort(undefined, pending);
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [...LOOPBACK(12000), ORIGIN] });
    });

    it('takes the loopback port from the port the app dialled, not the file’s pinned one', async () => {
      const node = originsPort([], pending, {
        entries: { port: 12000, localhost: true },
        pinned: ['port'],
        apiPort: 54321,
      });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [...LOOPBACK(54321), ORIGIN] });
    });

    it('takes the loopback port from the port the app dialled when the file sets none', async () => {
      const node = originsPort([], pending, { apiPort: 12345 });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [...LOOPBACK(12345), ORIGIN] });
    });

    it('moves loopback origins of an earlier start to the port the app dialled now', async () => {
      const node = originsPort([...LOOPBACK(12000), ORIGIN], pending, { apiPort: 12001 });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [...LOOPBACK(12001), ORIGIN] });
    });

    it('keeps the other origins and adds a missing one when it moves old loopback origins', async () => {
      const node = originsPort(['http://localhost:12000', 'https://other.example'], pending, { apiPort: 12001 });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({
        public_origins: [...LOOPBACK(12001), 'https://other.example', ORIGIN],
      });
    });

    it('leaves loopback origins alone when one is on the port the app dialled', async () => {
      const node = originsPort(['http://localhost:12000', `http://127.0.0.1:12001`, ORIGIN], pending, {
        apiPort: 12001,
      });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toBe('');
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
    });

    it('leaves a list without loopback origins alone when the origin is listed', async () => {
      const node = originsPort(['https://other.example', ORIGIN], pending, { apiPort: 12001 });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toBe('');
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
    });

    it('writes nothing, and says so, when the port the app dialled is not known', async () => {
      const node = originsPort([], pending, { entries: { port: 12000 }, apiPort: null });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      const note = await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
      expect(note).toContain("this computer's local address to public_origins");
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it.each(['localhost', 'multi_user_config'])('writes nothing when a flag pins %s', async (key) => {
      const node = originsPort([], pending, {
        entries: { [key]: key === 'localhost' ? true : tlsOn.multi_user_config },
        pinned: [key],
      });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      const note = await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
      expect(note).toContain(ORIGIN);
    });

    it('still keeps a list the file already holds when a flag pins the listener', async () => {
      const node = originsPort(['https://other.example'], pending, {
        entries: { localhost: true },
        pinned: ['localhost'],
      });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: ['https://other.example', ORIGIN] });
    });

    it('adds no loopback origin when TLS makes the listener a network one', async () => {
      const node = originsPort([], pending, { entries: tlsOn });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [ORIGIN] });
    });

    it('adds no loopback origin when localhost is off', async () => {
      const node = originsPort([], pending, { entries: { localhost: false } });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [ORIGIN] });
    });

    it('counts a disabled TLS section as no TLS', async () => {
      const node = originsPort([], pending, {
        entries: { multi_user_config: { enabled: true, tls_config: { enabled: false } } },
      });
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: [...LOOPBACK(12000), ORIGIN] });
    });

    it('writes the list without a restart when told not to restart, and says to restart', async () => {
      const node = originsPort(['https://other.example'], pending);
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, { restart: false, current: () => true })).toBe(ASK);
      expect(node.setExecutorConfig).toHaveBeenCalledWith({ public_origins: ['https://other.example', ORIGIN] });
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it('asks for the restart that is still pending when the origin is already listed', async () => {
      const node = originsPort([ORIGIN], pending, { restartPending: true });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, { restart: false, current: () => true })).toBe(ASK);
      await flush();
      expect(restart).not.toHaveBeenCalled();
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toContain('Restarting Coasys');
      await until(() => restart.mock.calls.length === 1);
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
    });

    it('writes nothing when the origin is listed, even typed with a slash', async () => {
      const node = originsPort([`${ORIGIN}/`], pending);
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toBe('');
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
      expect(restart).not.toHaveBeenCalled();
    });

    it('does not restart when the write needs none', async () => {
      const node = originsPort([], async () => ({ restartPending: false, refused: [] }));
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toBe('');
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it('says a pinned key is the host’s to change, and does not restart', async () => {
      const node = originsPort([], async () => ({
        restartPending: false,
        refused: [{ key: 'public_origins', reason: 'pinned-by-config' }],
      }));
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      const note = await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(note).toContain('sign-in addresses are set when Coasys starts');
      expect(note).toContain(ORIGIN);
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it('shows why a failed write failed, and does not restart', async () => {
      const node = originsPort([], async () => {
        throw new Error('the settings file is read-only');
      });
      const restart = vi.fn(async () => {});
      const { s } = mount(node, { restart }, { publicUrl: ORIGIN });
      const note = await s.allowPublicOrigin(ORIGIN, ORIGIN, go);
      expect(note).toContain('the settings file is read-only');
      expect(note).toContain('Verify again');
      await flush();
      expect(restart).not.toHaveBeenCalled();
    });

    it('leaves a server that is not on this machine alone', async () => {
      const node = originsPort([], pending);
      (node as unknown as { onThisMachine: boolean }).onThisMachine = false;
      const { s } = mount(node, { restart: vi.fn(async () => {}) }, { publicUrl: ORIGIN });
      expect(await s.allowPublicOrigin(ORIGIN, ORIGIN, go)).toBe('');
      expect(node.setExecutorConfig).not.toHaveBeenCalled();
    });
  });

  it('extracts the last listener failure from a log tail, dropping its level prefix', () => {
    expect(tlsListenerError([])).toBeNull();
    expect(tlsListenerError(['[t INFO  x] started'])).toBeNull();
    expect(
      tlsListenerError([
        '[t ERROR a::b] API HTTPS listener on port 1 not started: old',
        '[t INFO  a::b] something else',
        '[t ERROR a::b] API HTTPS listener on port 2 not started: TLS config error',
      ]),
    ).toBe('API HTTPS listener on port 2 not started: TLS config error');
  });
});
