import { emailAnswer, type EmailRequest } from './emailRequest';
import { actions, button, caution, linkTo, paragraph, type Stage } from './look/parts';
import { type EmailStep, emailStep } from './screens/email';

export interface EmailPageDeps extends Pick<EmailStep, 'stage' | 'vouch' | 'captcha'> {
  /** Undefined: the link was not one of the Coasys app's. */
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
export function runEmailPage({ stage, vouch, captcha, request, go }: EmailPageDeps): void {
  if (!request) return showWrongLink(stage);

  const leave = (title: string, address: string): void => {
    // Only a click may open an app in some browsers: then the button does.
    stage.show(title, paragraph('Go back to the Coasys app.'), actions(linkTo('Open the Coasys app', address, 'main')));
    go(address);
  };
  const stop = () => button('Stop', () => leave('Stopped', emailAnswer(request, { error: 'cancelled' })), 'txt');

  const start = emailStep({
    stage,
    vouch,
    captcha,
    did: request.did,
    exits: { address: () => [stop()], code: () => [stop()] },
    used: (another) => [button('Use another address', another, 'main'), stop()],
    onToken: (token) => leave('Your email is checked', emailAnswer(request, { token })),
  });

  stage.show(
    'Are you setting up your ID in the Coasys app?',
    paragraph('Then check your email here. It is for the new ID you are making right now.'),
    caution(
      'Only go on if you are setting up your ID in the Coasys app now. Did somebody send you this link? Then close this page.',
    ),
    actions(
      button('Go on', () => start(), 'main'),
      stop(),
    ),
  );
}

const showWrongLink = (stage: Stage): void =>
  stage.show(
    'This link does not work',
    paragraph('Go back to the Coasys app and start the email check again.'),
    actions(linkTo('Go to the start', '/')),
  );
