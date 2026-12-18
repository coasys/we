/**
 * The browser's host and the choice between it and the phone's.
 */
import type { BackendConnector } from '@we/app-shell/shared';
import { describe, expect, it, vi } from 'vitest';

import { chooseHost } from './chooseBaseHost';
import type { DeviceKeyPlugin } from './deviceKey';
import { CONNECT, webBaseHost } from './webBaseHost';

const connector = { initialize: async () => ({}) } as unknown as BackendConnector;

describe('the browser host', () => {
  it('offers Coasys Connect as its one place, and keeps no identity and runs no executor', async () => {
    const host = webBaseHost(connector);
    expect(host.kind).toBe('browser');
    expect(host.identity).toBeUndefined();
    expect(host.executor).toBeUndefined();
    expect(await host.connections()).toEqual([CONNECT]);
    expect(CONNECT.label).toBe('Link this browser');
  });

  it('hands the Connect connector over as it is: there is no remembered executor to ask first', async () => {
    const host = webBaseHost(connector);
    expect(await host.connector(CONNECT)).toBe(connector);
    expect(await host.connector(CONNECT, { chosen: true })).toBe(connector);
  });

  it('tells a place it could not reach from one that refused', () => {
    const host = webBaseHost(connector, { online: () => true });
    expect(host.isUnreachable?.(new TypeError('Failed to fetch'))).toBe(true);
    expect(host.isUnreachable?.(new Error('The token was refused'))).toBe(false);
    expect(webBaseHost(connector, { online: () => false }).isUnreachable?.(new Error('x'))).toBe(true);
  });
});

describe('chooseHost', () => {
  it("is the phone's where the device key plugin answers, and the browser's everywhere else", async () => {
    const webConnector = vi.fn(async () => connector);
    expect((await chooseHost({ plugin: null, webConnector })).kind).toBe('browser');
    expect(webConnector).toHaveBeenCalledTimes(1);
  });

  it('never asks for the browser connector on the phone, so Coasys Connect is not loaded', async () => {
    const webConnector = vi.fn(async () => connector);
    expect((await chooseHost({ plugin: {} as DeviceKeyPlugin, webConnector })).kind).toBe('phone');
    expect(webConnector).not.toHaveBeenCalled();
  });
});
