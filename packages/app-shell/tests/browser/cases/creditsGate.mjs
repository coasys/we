export const name =
  'a paid host with no credits shows "Add credits to start", asks for a payment, and closes when credits arrive';
export const scenario = 'blank';
export const widths = [900];

const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

const UNYT = 'The host is still syncing the Unyt currency network. Try again in a minute.';

/**
 * The probe is the real hosted account over a fake host, drawn by the real `creditsGate` schema in
 * the chrome bag. What it checks is what a person on a new paid tenant meets: one screen, the
 * balance and wallet on record, a payment asked for with the amount chosen, the host's own words
 * when it says no, and the screen gone once the balance grows.
 */
export async function check({ call, count, click, screenshot }) {
  const problems = [];
  const showing = async (text) => (await count(`text=${text}`)) > 0;

  await call('creditsGateProbe');
  await settle();
  if (!(await showing('Add credits to start'))) return ['a hosted account with no credits did not show the screen'];
  if (!(await showing('This host charges for use, and your balance is empty.')))
    problems.push('the sentence is missing');
  if (!(await showing('0 HF'))) problems.push('the balance is not shown');
  if (!(await showing('Choose another host'))) problems.push('there is no way to choose another host');
  if (!(await showing('Sign out'))) problems.push('there is no way to sign out');
  if (await showing('Your name')) problems.push('the name dialog is up beside the credits screen');
  await screenshot?.('credits-idle');

  // A refusal from the host is shown as it came, and the screen stays up.
  await call('creditsProbeRefuse', UNYT);
  await click('we-button:has-text("25 HF")');
  await click('we-button:has-text("Top up")');
  await settle();
  const asked = await call('creditsProbeAsked');
  if (asked.requests.join() !== '25')
    problems.push(`the payment asked for ${asked.requests.join() || 'nothing'}, not 25`);
  if (!(await showing(UNYT))) problems.push("the host's own words were not shown");
  await screenshot?.('credits-error');

  // A request that goes through waits for the credit, and says so.
  await call('creditsProbeRefuse', '');
  await click('we-button:has-text("Top up")');
  await settle();
  if (!(await showing('Add credits to start'))) problems.push('the screen closed before any credit arrived');
  await screenshot?.('credits-requested');

  // Credit arrives: the screen goes by itself.
  await call('creditsProbeCredit', '25');
  await settle();
  if (await showing('Add credits to start')) problems.push('the screen stayed up after credits arrived');
  await screenshot?.('credits-after');

  // A guest is asked before signing out ends their account, as in Settings.
  await call('creditsGateProbe', false, true);
  await settle();
  await click('we-button:has-text("Sign out")');
  await settle();
  if (!(await showing('Sign out of this guest account?'))) problems.push('a guest was not asked before signing out');
  if ((await call('creditsProbeAsked')).signedOut !== 0) problems.push('a guest was signed out before saying yes');
  await screenshot?.('credits-guest-sign-out');
  await click('we-button:has-text("Sign out anyway")');
  await settle();
  if ((await call('creditsProbeAsked')).signedOut !== 1) problems.push('"Sign out anyway" did not sign the guest out');

  return problems;
}
