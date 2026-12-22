import type { CaptchaBox } from '../captcha';
import {
  actions,
  bold,
  button,
  field,
  form,
  paragraph,
  problem,
  quiet,
  reasonOf,
  type Stage,
  why,
} from '../look/parts';
import { type VouchClient, VouchError, vouchMessage } from '../vouch';

export interface EmailStep {
  stage: Stage;
  vouch: Pick<VouchClient, 'start' | 'verify'>;
  /** The check before each code mail, for one DID. */
  captcha: (did: string) => CaptchaBox;
  /** The ID that the check is for. */
  did: string;
  /** Above the title of each screen: how far the person is. */
  progress?: () => HTMLElement;
  /** The ways out of the screen with the address, and of the screen with the code. */
  exits?: { address?: () => HTMLElement[]; code?: () => HTMLElement[] };
  /** What a person with a used address can do besides taking another one. The first is the main button. */
  used: (another: () => void) => HTMLElement[];
  onToken: (token: string) => void | Promise<void>;
}

const messageOf = (failure: unknown): string =>
  failure instanceof VouchError ? vouchMessage(failure.failure) : reasonOf(failure);

/**
 * The check of an email address for one ID: the address with the captcha, the code, and what to do when the address is
 * used. It ends with the services' one-use token. The answer shows the first screen, again after a token that ran out.
 */
export function emailStep(deps: EmailStep): (error?: string) => void {
  const { stage, vouch, did } = deps;
  const above = () => (deps.progress ? [deps.progress()] : []);

  /** Every way to a code mail leads here: each mail takes a new captcha. */
  const showEmail = (error?: string, typed = '', note?: string): void => {
    const email = field('Email address', { type: 'email', inputMode: 'email', autocomplete: 'email', value: typed });
    const human = deps.captcha(did);
    const send = async (): Promise<void> => {
      const address = email.input.value.trim();
      if (!address.includes('@')) return showEmail('Enter your email address.', address);
      // A check that cannot be done here is for the services to judge: they send nothing where they want one.
      if (!human.answer() && !human.failed()) return human.ask();
      try {
        await vouch.start(address, did, human.answer());
      } catch (failure) {
        return showEmail(messageOf(failure), address);
      }
      showCode(address);
    };
    const exits = deps.exits?.address?.() ?? [];
    stage.show(
      'What’s your email?',
      ...above(),
      paragraph('One email address, one Coasys ID.'),
      quiet('It only checks that a person is here. It is not your login and can’t bring your ID back.'),
      quiet('We keep a fingerprint of the address, not the address itself.'),
      ...(note ? [why(note)] : []),
      ...(error ? [problem(error)] : []),
      form('Send me a code', send, email.label, human.element),
      ...(exits.length ? [actions(...exits)] : []),
    );
    if (error) email.input.focus();
  };

  const showCode = (address: string, error?: string): void => {
    const code = field('Code', { inputMode: 'numeric', autocomplete: 'one-time-code', code: true });
    const verify = async (): Promise<void> => {
      let token: string;
      try {
        token = await vouch.verify(address, did, code.input.value.replace(/\s/g, ''));
      } catch (failure) {
        if (failure instanceof VouchError && failure.failure.kind === 'already-vouched') {
          return showUsed(address);
        }
        // This code is over: only a new one helps.
        if (failure instanceof VouchError && ['tries', 'expired'].includes(failure.failure.kind)) {
          return showEmail(messageOf(failure), address);
        }
        return showCode(address, messageOf(failure));
      }
      await deps.onToken(token);
    };
    stage.show(
      'Enter the code',
      ...above(),
      paragraph('We sent it to ', bold(address), '.'),
      ...(error ? [problem(error)] : []),
      form('Continue', verify, code.label),
      actions(
        button(
          'I got no code',
          () => showEmail(undefined, address, 'Look in your spam folder, or send a new code.'),
          'txt',
        ),
        ...(deps.exits?.code?.() ?? []),
      ),
    );
    if (error) code.input.focus();
  };

  const showUsed = (address: string): void =>
    stage.show(
      'This address belongs to another ID',
      ...above(),
      paragraph(bold(address), ' already has its one Coasys ID.'),
      actions(...deps.used(() => showEmail())),
    );

  return (error) => showEmail(error);
}
