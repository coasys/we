// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';

import { createConnectPrompts } from './prompts';
import type { PickerDevice } from './record';

const device = (keyId: string, name: string): PickerDevice => ({
  keyId,
  name,
  kind: 'desktop-app',
  address: `ws://127.0.0.1:${keyId}`,
});

describe('the connect prompts', () => {
  it('resolves with the device the person picks and takes the dialog away', async () => {
    const prompts = createConnectPrompts();
    const picked = prompts.pick([device('1', 'Laptop'), device('2', 'Server')], new AbortController().signal);
    document.querySelector<HTMLButtonElement>('[data-we-device="2"]')!.click();
    await expect(picked).resolves.toMatchObject({ keyId: '2' });
    expect(document.querySelector('[data-we-connect]')).toBeNull();
  });

  it('rejects when the person cancels', async () => {
    const prompts = createConnectPrompts();
    const picked = prompts.pick([device('1', 'Laptop')], new AbortController().signal);
    document.querySelector<HTMLButtonElement>('[data-we-cancel]')!.click();
    await expect(picked).rejects.toThrow('cancelled');
    expect(document.querySelector('[data-we-connect]')).toBeNull();
  });

  it('rejects and closes when the sign-in is aborted', async () => {
    const prompts = createConnectPrompts();
    const abort = new AbortController();
    const picked = prompts.pick([device('1', 'Laptop')], abort.signal);
    abort.abort();
    await expect(picked).rejects.toThrow('cancelled');
    expect(document.querySelector('[data-we-connect]')).toBeNull();
  });

  it('sets a device name as text, never as markup', () => {
    const prompts = createConnectPrompts();
    void prompts.pick([device('1', '<img src=x onerror=alert(1)>')], new AbortController().signal).catch(() => {});
    expect(document.querySelector('[data-we-connect] img')).toBeNull();
    expect(document.querySelector('[data-we-device]')!.textContent).toBe('<img src=x onerror=alert(1)>');
    prompts.close();
  });

  it('lets the person cancel the link at the offer and at the match code', () => {
    const prompts = createConnectPrompts();
    let cancels = 0;
    const cancel = () => void cancels++;
    prompts.offer('device-string', cancel);
    document.querySelector<HTMLButtonElement>('[data-we-cancel]')!.click();
    prompts.match('123456', cancel);
    document.querySelector<HTMLButtonElement>('[data-we-cancel]')!.click();
    expect(cancels).toBe(2);
    expect(document.querySelector('[data-we-connect]')).toBeNull();
  });

  it('shows the offer with a QR code and the match code', () => {
    const prompts = createConnectPrompts();
    prompts.offer('device-string', () => {});
    expect(document.querySelector('[data-we-connect] svg')).not.toBeNull();
    expect(document.querySelector('[data-we-connect] code')!.textContent).toBe('device-string');
    prompts.match('123456', () => {});
    expect(document.querySelector('[data-we-match]')!.textContent).toBe('123456');
    expect(document.querySelectorAll('[data-we-connect]')).toHaveLength(1);
    prompts.close();
  });
});
