/**
 * Signing in at the steps depth: every state described as data — what it asks for, what can be
 * done, why the last attempt failed — in a form's own row shape, with no credential ever a value.
 */
import { describe, expect, it } from 'vitest';

import { describeSignIn, type SignInFlowFacts } from '../src/shared/signInFlow';
import type { SignInStep } from '../src/shared/signInStep';

const facts = (step: SignInStep, more: Partial<SignInFlowFacts> = {}): SignInFlowFacts => ({
  step,
  passwordError: false,
  loginError: '',
  bootError: '',
  createAgentError: '',
  loginLoading: false,
  createAgentLoading: false,
  waitingOn: '',
  ...more,
});

const STEPS: SignInStep[] = [
  'switching',
  'setUpAi',
  'settingUp',
  'starting',
  'waitingOnPerson',
  'preparing',
  'unlock',
  'create',
  'failed',
  'ready',
];

describe('a described sign-in step', () => {
  it('describes every state, with at most one primary action', () => {
    for (const step of STEPS) {
      const view = describeSignIn(facts(step));
      expect(view.step).toBe(step);
      expect(view.actions.filter((action) => action.primary).length).toBeLessThanOrEqual(1);
    }
  });

  it('asks to unlock with the host’s password field, and says why the last try failed', () => {
    const view = describeSignIn(facts('unlock', { passwordError: true }));
    expect(view.fields).toEqual([
      expect.objectContaining({ name: 'password', control: 'credential', purpose: 'current' }),
    ]);
    expect(view.actions).toEqual([{ id: 'unlock', label: 'Sign in', primary: true }]);
    expect(view.error).toBe('Incorrect password.');
    // A timed-out unlock is said as it is, never as a wrong password.
    expect(describeSignIn(facts('unlock', { loginError: 'The backend took too long.' })).error).toBe(
      'The backend took too long.',
    );
  });

  it('asks a new account for a name, a picture and a new password, in a form’s row shape', () => {
    const view = describeSignIn(facts('create', { createAgentLoading: true }));
    expect(view.fields.map((field) => [field.name, field.control, field.required])).toEqual([
      ['name', 'text', true],
      ['picture', 'image', false],
      ['password', 'credential', true],
    ]);
    const [name, picture, password] = view.fields;
    expect(name.rules).toEqual([{ rule: 'required', message: 'Name is needed.' }]);
    expect(picture.accept).toBe('image/*');
    expect(password.purpose).toBe('new');
    expect(view.busy).toBe(true);
  });

  it('is a wait, with nothing to answer, while the host is busy', () => {
    for (const step of ['starting', 'preparing', 'settingUp', 'switching'] as const) {
      const view = describeSignIn(facts(step));
      expect(view.fields).toEqual([]);
      expect(view.actions).toEqual([]);
      expect(view.busy).toBe(true);
    }
  });

  it('names the window the person is wanted in, and offers Start again', () => {
    const view = describeSignIn(facts('waitingOnPerson', { waitingOn: 'Coasys ID' }));
    expect(view.title).toBe('Finish in the Coasys ID window');
    expect(view.message).not.toBe('');
    expect(view.fields).toEqual([]);
    expect(view.actions).toEqual([{ id: 'startAgain', label: 'Start again', primary: false }]);
    expect(view.busy).toBe(false);
  });

  it('points at the host’s part for the AI choice, which is not fields', () => {
    const view = describeSignIn(facts('setUpAi'));
    expect(view.part).toBe('host.signIn.form');
    expect(view.actions).toEqual([{ id: 'skip', label: 'Not now', primary: false }]);
  });

  it('offers to try again when the session could not start, saying why', () => {
    const view = describeSignIn(facts('failed', { bootError: 'No backend answered.' }));
    expect(view.message).toBe('No backend answered.');
    expect(view.actions).toEqual([{ id: 'retry', label: 'Try again', primary: true }]);
  });
});
