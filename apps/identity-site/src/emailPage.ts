import { emailAnswer, type EmailRequest } from './emailRequest';
import { actions, button, caution, linkTo, paragraph, type Stage } from './look/parts';
import { type EmailStep, emailStep } from './screens/email';

export interface EmailPageDeps extends Pick<EmailStep, 'stage' | 'vouch' | 'captcha'> {
  /** The app's name, from this site's list. The link says nothing that a person reads. */
  app: string;
  /** Undefined: the link was not one of the app's. */
  request?: EmailRequest;
  /** Leaves this page for an address, with nothing to come back to. */
  go: (address: string) => void;
}

/**
 * `/email`: the email check for an app that cannot show the captcha, which is every native app. It makes no ID, holds
 * no key and opens no vault: it only brings the services' token back to the app on this device.
 *
 * Anybody can write a link to this page. So it says when to go on, and before the person does, it loads and sends nothing.
 */
export function runEmailPage({ stage, vouch, captcha, request, app, go }: EmailPageDeps): void {
  if (!request) return showWrongLink(stage, app);

  /** The way back, as a button. */
  const show = (title: string, address: string): void =>
    stage.show(title, paragraph(`Go back to the ${app} app.`), actions(linkTo(`Open the ${app} app`, address, 'main')));
  const stop = () =>
    button(
      'Stop',
      () => {
        const address = emailAnswer(request, { error: 'cancelled' });
        show('Stopped', address);
        go(address);
      },
      'txt',
    );
  const done = (token: string): void => {
    const address = emailAnswer(request, { token });
    show('Your email is checked', address);
    // A phone's browser opens an app only after a tap, and without the app the token would be lost.
    if (request.waits === 'computer') go(address);
  };

  const start = emailStep({
    stage,
    vouch,
    captcha,
    did: request.did,
    exits: { address: () => [stop()], code: () => [stop()] },
    used: (another) => [button('Use another address', another, 'main'), stop()],
    onToken: done,
  });

  stage.show(
    `Are you setting up your ID in the ${app} app?`,
    paragraph('Then check your email here. It is for the new ID you are making right now.'),
    caution(
      `Only go on if you are setting up your ID in the ${app} app now. Did somebody send you this link? Then close this page.`,
    ),
    actions(
      button('Go on', () => start(), 'main'),
      stop(),
    ),
  );
}

const showWrongLink = (stage: Stage, app: string): void =>
  stage.show(
    'This link does not work',
    paragraph(`Go back to the ${app} app and start the email check again.`),
    actions(linkTo('Go to the start', '/')),
  );
