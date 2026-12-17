/**
 * The "Add credits to start" screen as the host draws it: one protected overlay, in the prompt layer
 * above every dialog, with nothing in the app able to replace it, remove it or open the name prompt
 * over it. What it says is data (`CreditsGate.schema.ts`), so the words are read from the schema.
 */
import { GUEST_LOGOUT_FLAG, guestLogoutQuestion, logOutOrAskGuest } from '@we/template-kit';
import { creditsGate, namePrompt } from '@we/template-shell';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PROTECTED_SLOTS, registerCoreSlots, slotRegistry } from '../src/shared/registries/slotRegistry';
import { TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';

/** Every string the schema shows or computes, in order. */
function strings(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, into);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, into);
  return into;
}

describe('the credits gate slot', () => {
  beforeEach(() => {
    slotRegistry.clear();
    registerCoreSlots();
  });

  it('is a safety prompt: drawn in the prompt layer, not with the app’s chrome', () => {
    expect(PROTECTED_SLOTS.has('core:creditsGate')).toBe(true);
    expect(slotRegistry.promptNodes()).toContain(creditsGate);
    expect(slotRegistry.nodes()).not.toContain(creditsGate);
  });

  it('is layered above the name prompt, which stays in the app layer the prompt layer makes inert', () => {
    // The name prompt is app chrome; while a safety prompt is open everything in the app layer is
    // inert and the top layer is held, so it cannot open over this screen.
    expect(PROTECTED_SLOTS.has('core:namePrompt')).toBe(false);
    expect(slotRegistry.nodes()).toContain(namePrompt);
    const order = slotRegistry.ordered();
    const gate = order.find((entry) => entry.id === 'core:creditsGate')!;
    const name = order.find((entry) => entry.id === 'core:namePrompt')!;
    expect(order.indexOf(gate)).toBeGreaterThan(order.indexOf(name));
    expect(gate.anchor).toBe('overlay');
  });

  it('cannot be replaced, removed or registered over by an app', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = { type: 'Column' };
    slotRegistry.replace('core:creditsGate', own);
    slotRegistry.remove('core:creditsGate');
    slotRegistry.register({ id: 'core:creditsGate', anchor: 'overlay', node: own });
    expect(slotRegistry.promptNodes()).toContain(creditsGate);
    expect(slotRegistry.promptNodes()).not.toContain(own);
    warn.mockRestore();
  });
});

describe('the credits gate schema', () => {
  it('opens on the session’s credit gate and has no way to dismiss it', () => {
    const modal = (creditsGate.props as { then: { type: string; props: Record<string, unknown> } }).then;
    expect(creditsGate.props).toMatchObject({ condition: { $: 'weApp.chrome.creditGate' } });
    expect(modal.type).toBe('we-modal');
    // No `close`: the backdrop and Escape do nothing, and no close button is drawn.
    expect(modal.props.close).toBeUndefined();
    expect(modal.props.hideclosebutton).toBe(true);
  });

  it('says what it is for, in the words the copy rules ask for', () => {
    const text = strings(creditsGate);
    expect(JSON.stringify(creditsGate)).toContain("'Add credits to start' : 'Add credits'");
    expect(JSON.stringify(creditsGate)).toContain('This host charges for use, and your balance is empty.');
    expect(JSON.stringify(creditsGate)).toContain('Credits pay for what you use on this host.');
    expect(text).toContain('Not now');
    expect(text).toContain('Top up');
    expect(text).toContain('Choose another host');
    expect(text).toContain('Sign out');
    expect(text).toContain('Wallet address');
  });

  it('lets a person the host stops sign out, asks a guest first, and offers it only then', () => {
    const json = JSON.stringify(creditsGate);
    const signOut = json.indexOf('"children":["Sign out"]');
    expect(signOut).toBeGreaterThan(-1);
    // The button sits in the branch the host's own gate opens (`required`), not in the one Settings opens.
    const branch = json.lastIndexOf('"$":"weApp.chrome.creditGate.required"', signOut);
    expect(branch).toBeGreaterThan(-1);
    const button = json.slice(branch, signOut);
    // A guest is asked before signing out ends their account; anyone else signs out at once.
    expect(button).toContain(JSON.stringify(logOutOrAskGuest));
    expect(json).toContain(JSON.stringify(guestLogoutQuestion));
    expect(json).toContain(`"${GUEST_LOGOUT_FLAG}":{"type":"boolean","initial":false}`);
  });

  it('never uses the words the copy rules rule out', () => {
    const text = strings(creditsGate).join('\n');
    expect(text).not.toMatch(/wHOT/);
    expect(text).not.toMatch(/\bnodes?\b/i);
  });

  it('asks the host for a payment through the session’s top-up, and leaves through sign-out', () => {
    const calls = new Set(strings(creditsGate).filter((s) => s.startsWith('weApp.')));
    const json = JSON.stringify(creditsGate);
    expect(json).toContain('"$invoke":"weApp.chrome.topUp"');
    expect(json).toContain('"$invoke":"weApp.session.changeHost"');
    expect(json).toContain('"$invoke":"weApp.chrome.dismissCreditGate"');
    expect(calls.size).toBeGreaterThan(0);
  });

  it('reads and calls only what the template surface puts in the host’s chrome bag', () => {
    expect(TEMPLATE_SURFACE.sessionStore.creditGate).toBeDefined();
    expect(TEMPLATE_SURFACE.sessionStore.topUp).toBeDefined();
    // Neither is something an installed template may reach.
    expect(TEMPLATE_SURFACE.sessionStore.creditGate).toMatchObject({ group: 'chrome-only', kind: 'state' });
    expect(TEMPLATE_SURFACE.sessionStore.topUp).toMatchObject({ group: 'chrome-only', kind: 'action' });
    expect(TEMPLATE_SURFACE.sessionStore.dismissCreditGate).toMatchObject({ group: 'chrome-only', kind: 'action' });
    // What an app may do from Settings holds no money: the balance, and the button that opens the screen.
    expect(TEMPLATE_SURFACE.sessionStore.billing).toMatchObject({ group: 'session', kind: 'state' });
    expect(TEMPLATE_SURFACE.sessionStore.addCredits).toMatchObject({ group: 'session', kind: 'action' });
  });
});
