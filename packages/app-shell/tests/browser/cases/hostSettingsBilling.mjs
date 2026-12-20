export const name =
  'Settings shows a hosted balance with Add credits at any time, and Change host asks before it leaves the host';
export const scenario = 'blank';
export const widths = [900];

const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

/**
 * The probe is the real hosted account over a fake host, with the real Settings pieces (the balance
 * row, the Change host button) and the real credits screen in one bag. A person with credits in hand
 * sees the balance, opens the host's own top-up screen from Settings, can say "Not now", and can leave
 * the host after a confirmation.
 */
export async function check({ call, count, click, screenshot }) {
  const problems = [];
  const showing = async (text) => (await count(`text=${text}`)) > 0;

  await call('creditsGateProbe', true);
  await settle();
  if (!(await showing('Credits'))) return ['Settings shows no balance row for a hosted session'];
  if (!(await showing('12 HF'))) problems.push('the balance is not shown');
  if (await showing('Add credits to start')) problems.push('the host asked for credits with a balance in hand');
  if (!(await showing('Change host'))) problems.push('there is no Change host button');
  await screenshot?.('settings-billing');

  // Add credits opens the host's own screen, and it is not the demand: it can be put away.
  await click('we-button:has-text("Add credits")');
  await settle();
  if (!(await showing('Credits pay for what you use on this host.'))) problems.push('the screen did not open');
  if (await showing('Choose another host')) problems.push('the demand wording shows for a screen the person asked for');
  await screenshot?.('settings-add-credits');
  await click('we-button:has-text("Not now")');
  await settle();
  if (await showing('Credits pay for what you use on this host.')) problems.push('Not now left the screen up');

  // Change host asks first; Stay leaves nothing changed; Change host leaves.
  await click('we-button:has-text("Change host")');
  await settle();
  if (!(await showing('Your spaces stay on this host.'))) return [...problems, 'Change host did not ask first'];
  await screenshot?.('settings-change-host');
  await click('we-button:has-text("Stay")');
  await settle();
  if ((await call('creditsProbeAsked')).changedHost !== 0) problems.push('Stay left the host');
  await click('we-button:has-text("Change host")');
  await settle();
  await click('we-modal we-button:has-text("Change host")');
  await settle();
  if ((await call('creditsProbeAsked')).changedHost !== 1) problems.push('confirming did not leave the host');

  return problems;
}
