/**
 * Signing in at the steps depth: the current step described as data, which a template draws in its
 * own style and answers through `session.submitSignIn`. See `docs/spec/host-contracts/session.md`.
 *
 * Sign-in is met at three depths. **Whole**: the template places `host.signIn.form` and the host draws
 * it. **Redraw**: the template reads `session.signInStep` and draws each state from the host's own
 * members, which ties it to WE's model of sign-in. **Steps**, here: the host says what the current
 * step asks for (fields, actions, a message, why the last attempt failed) in a form's own row shape,
 * so a template that draws record forms draws sign-in with the same fragment, and a host whose
 * sign-in is nothing like WE's (a passkey, a hosted provider) describes its own steps in the same
 * shape.
 *
 * A credential is never a value here. A `credential` row is the host's protected password field,
 * placed by the template and filled by the person; the host reads it from its own field when the
 * step is answered, and `values` never carry it.
 *
 * Pure: the facts are passed in, so the description is pinned by plain tests and another host can
 * check its own against them.
 */
import type { FormRule } from './kernels/recordForm';
import type { SignInStep } from './signInStep';

/** A field a step asks for: a record form's row, with sign-in's two controls besides. */
export interface SignInField {
  id: string;
  name: string;
  label: string;
  /** A record form's control, or `credential` (the host's password field) or `image` (a picture). */
  control: 'text' | 'credential' | 'image';
  required: boolean;
  rules: FormRule[];
  options: { label: string; value: string }[];
  placeholder: string;
  accept: string;
  initial: string;
  /** For a `credential` row: `current` to prove the password, `new` to set one. Empty otherwise. */
  purpose: '' | 'current' | 'new';
}

/** Something the person can do at a step. At most one is `primary`: the one that answers it. */
export interface SignInAction {
  id: string;
  label: string;
  primary: boolean;
}

/** The current step of signing in, described. */
export interface SignInStepView {
  step: SignInStep;
  title: string;
  message: string;
  fields: SignInField[];
  actions: SignInAction[];
  /** Why the last attempt failed, in the host's words, or `''`. */
  error: string;
  /** An answer is being acted on: a template disables its actions. */
  busy: boolean;
  /**
   * A host part to place for what this step asks that cannot be described as fields — WE's AI
   * choice, whose models and servers are the host's own — or `''`. A template draws the title and
   * the actions, and places the part for the rest.
   */
  part: string;
}

/** What the description is worked out from. */
export interface SignInFlowFacts {
  step: SignInStep;
  passwordError: boolean;
  loginError: string;
  bootError: string;
  createAgentError: string;
  loginLoading: boolean;
  createAgentLoading: boolean;
  /** The window the connector waits on the person in ("Coasys ID"), or `''`. */
  waitingOn: string;
}

const row = (
  name: string,
  label: string,
  control: SignInField['control'],
  opts: { required?: boolean; placeholder?: string; purpose?: SignInField['purpose']; message?: string } = {},
): SignInField => ({
  id: name,
  name,
  label,
  control,
  required: !!opts.required,
  rules: opts.required ? [{ rule: 'required', message: opts.message ?? `${label} is needed.` }] : [],
  options: [],
  placeholder: opts.placeholder ?? '',
  accept: control === 'image' ? 'image/*' : '',
  initial: '',
  purpose: opts.purpose ?? '',
});

const wait = (step: SignInStep, title: string, message = ''): SignInStepView => ({
  step,
  title,
  message,
  fields: [],
  actions: [],
  error: '',
  busy: true,
  part: '',
});

/** The current step, described. */
export function describeSignIn(facts: SignInFlowFacts): SignInStepView {
  switch (facts.step) {
    case 'starting':
      return wait('starting', 'Starting', 'Getting everything ready.');
    case 'waitingOnPerson':
      return {
        ...wait(
          'waitingOnPerson',
          `Finish in the ${facts.waitingOn || 'sign-in'} window`,
          'Look for it behind this window.',
        ),
        actions: [{ id: 'startAgain', label: 'Start again', primary: false }],
        busy: false,
      };
    case 'preparing':
      return wait('preparing', 'Making room for a new account');
    case 'settingUp':
      return wait('settingUp', 'Setting up your account', 'Making your keys and publishing your name and picture.');
    case 'switching':
      return wait('switching', 'Switching account');
    case 'ready':
      return { ...wait('ready', ''), busy: false };
    case 'unlock':
      return {
        step: 'unlock',
        title: 'Sign in',
        message: '',
        fields: [row('password', 'Password', 'credential', { required: true, purpose: 'current' })],
        actions: [{ id: 'unlock', label: 'Sign in', primary: true }],
        error: facts.passwordError ? 'Incorrect password.' : facts.loginError,
        busy: facts.loginLoading,
        part: '',
      };
    case 'create':
      return {
        step: 'create',
        title: 'Make your account',
        message: 'Your name and picture are what people in your spaces see.',
        fields: [
          row('name', 'Name', 'text', { required: true, placeholder: 'What people call you' }),
          row('picture', 'Picture', 'image'),
          row('password', 'Password', 'credential', { required: true, purpose: 'new' }),
        ],
        actions: [{ id: 'create', label: 'Create account', primary: true }],
        error: facts.createAgentError,
        busy: facts.createAgentLoading,
        part: '',
      };
    case 'setUpAi':
      return {
        step: 'setUpAi',
        title: 'Where should AI run?',
        message: 'On this device, on a model server, or not yet. You can change it in Settings.',
        fields: [],
        actions: [{ id: 'skip', label: 'Not now', primary: false }],
        error: '',
        busy: false,
        part: 'host.signIn.form',
      };
    case 'failed':
      return {
        step: 'failed',
        title: 'Could not start',
        message: facts.bootError,
        fields: [],
        actions: [{ id: 'retry', label: 'Try again', primary: true }],
        error: '',
        busy: false,
        part: '',
      };
  }
}
