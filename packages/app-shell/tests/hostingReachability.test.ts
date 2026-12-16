import { describe, expect, it, vi } from 'vitest';

import { hostingReachabilityStep } from '../../templates/shell/src/HostingReachability.schema';
import { hostingPublicEndpoint, verifyHostingReachability } from '../src/shared/hosting/reachability';

function socket(answer: 'result' | 'error' | 'close' | 'silent' = 'result') {
  const ws = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    close: vi.fn(),
    send: vi.fn(() =>
      queueMicrotask(() => {
        if (answer === 'close') ws.onclose?.({} as CloseEvent);
        else if (answer !== 'silent')
          ws.onmessage?.({ data: JSON.stringify({ id: 'hosting-reachability', [answer]: {} }) } as MessageEvent);
      }),
    ),
  } as unknown as WebSocket;
  queueMicrotask(() => ws.onopen?.({} as Event));
  return ws;
}
const fetchOk = () => vi.fn(async () => new Response(JSON.stringify({ name: 'AD4M Executor', ws: '/api/v1/ws' })));

describe('public hosting endpoint', () => {
  it('normalizes HTTPS and the actual WSS RPC route', () => {
    const expected = {
      https: 'https://host.example:12001',
      wss: 'wss://host.example:12001/api/v1/ws',
      reach: 'public',
    };
    expect(hostingPublicEndpoint(' https://host.example:12001/ ')).toEqual(expected);
    expect(hostingPublicEndpoint('wss://host.example:12001/api/v1/ws')).toEqual(expected);
  });
  it.each([
    'https://host.example',
    'https://8.8.8.8',
    'https://host.example.',
    'https://[2606:4700:4700::1111]',
    'https://172.15.0.1',
  ])('classifies a publicly reachable address: %s', (input) => {
    expect(hostingPublicEndpoint(input).reach).toBe('public');
  });
  it.each([
    'https://localhost',
    'https://host.localhost',
    'https://127.0.0.1',
    'https://0.0.0.0',
    'https://0.1.2.3',
    'https://224.0.0.1',
    'https://10.1.1.1',
    'https://192.168.1.2',
    'https://172.31.0.1',
    'https://169.254.169.254',
    'https://100.64.0.1',
    'https://[::1]',
    'https://[::]',
    'https://[fd00::1]',
    'https://[fe80::1]',
    'https://[::ffff:7f00:1]',
    'https://host.local',
    'https://host.internal',
    'https://host.lan',
    'https://host.home.arpa',
    'https://joshs-macbook-pro.tail300736.ts.net',
    'https://singlelabel',
  ])('classifies a private-network address without refusing the probe: %s', (input) => {
    expect(hostingPublicEndpoint(input).reach).toBe('private');
  });
  it.each([
    'http://host.example',
    'ws://host.example',
    'https://a:b@host.example',
    'https://host.example?token=secret',
    'https://host.example/#secret',
    'https://host.example/proxy',
    'not a url',
  ])('still refuses unsafe input: %s', (input) => {
    expect(() => hostingPublicEndpoint(input)).toThrow();
  });
});

describe('actual HTTPS + WSS verification', () => {
  it.each(['result', 'error'] as const)('accepts a correlated RPC %s without sending credentials', async (answer) => {
    const fetch = fetchOk();
    let ws: WebSocket;
    const openSocket = vi.fn(() => (ws = socket(answer)));
    const result = await verifyHostingReachability('https://host.example', { timers: globalThis, fetch, openSocket });
    expect(result.scope).toBe('this-browser');
    expect(result.reach).toBe('public');
    expect(fetch).toHaveBeenCalledWith(
      'https://host.example/',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
    expect(openSocket).toHaveBeenCalledWith('wss://host.example/api/v1/ws');
    expect(ws!.send).toHaveBeenCalledWith(
      JSON.stringify({ id: 'hosting-reachability', type: 'runtime.info', params: {} }),
    );
    expect(ws!.close).toHaveBeenCalledOnce();
  });
  it('does not accept an unrelated HTTPS page or start its socket', async () => {
    const openSocket = vi.fn();
    await expect(
      verifyHostingReachability('https://host.example', {
        timers: globalThis,
        fetch: vi.fn(async () => new Response('{}')),
        openSocket,
      }),
    ).rejects.toThrow('did not identify an AD4M executor');
    expect(openSocket).not.toHaveBeenCalled();
  });
  it('reports certificate/network/CORS failure', async () => {
    await expect(
      verifyHostingReachability('https://host.example', {
        timers: globalThis,
        fetch: vi.fn(async () => {
          throw new Error('Failed to fetch');
        }),
      }),
    ).rejects.toThrow('certificate, DNS, firewall and browser CORS');
  });
  it('does not mistake upgrade followed by immediate rejection for success', async () => {
    await expect(
      verifyHostingReachability('https://host.example', {
        timers: globalThis,
        fetch: fetchOk(),
        openSocket: () => socket('close'),
      }),
    ).rejects.toThrow('closed before an RPC answer');
  });
  it('times out a silent socket and closes it', async () => {
    vi.useFakeTimers();
    try {
      let ws: WebSocket;
      const result = verifyHostingReachability('https://host.example', {
        timers: globalThis,
        fetch: fetchOk(),
        openSocket: () => (ws = socket('silent')),
        timeoutMs: 20,
      });
      const rejected = expect(result).rejects.toThrow('WSS check timed out');
      await vi.runAllTimersAsync();
      await rejected;
      expect(ws!.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('probes a private-network address and reports it as private', async () => {
    const result = await verifyHostingReachability('https://host.lan:12001', {
      timers: globalThis,
      fetch: fetchOk(),
      openSocket: () => socket(),
    });
    expect(result.reach).toBe('private');
    expect(result.https).toBe('https://host.lan:12001');
  });
  it('wires the real probe and keeps the operator help behind disclosures', () => {
    const schema = JSON.stringify(hostingReachabilityStep);
    for (const phrase of [
      'hostingVerifyReachability',
      'hostingReachabilityOutcome',
      'hostingReachabilityPrivate',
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

it('accepts a public host name with the secure port without requiring a URL scheme', () => {
  expect(hostingPublicEndpoint('host.example:12001')).toEqual({
    https: 'https://host.example:12001',
    wss: 'wss://host.example:12001/api/v1/ws',
    reach: 'public',
  });
});
