/** Settings → Coasys account for a signed-in person: Close account asks before it closes anything. */
export const name = 'Close account opens its confirmation';
export const scenario = 'settings:platform-account-signed-in';
export const widths = [420, 1100];

export async function check({ click, count, recorded, screenshot }) {
  const problems = [];
  await click('we-button:has-text("Connect")');
  if (!(await count('we-button:has-text("Close account")'))) problems.push('no Close account');
  if (await count('text=Make a Coasys account')) problems.push('sign-up shows for a person with an account');
  if (!(await count('text="Active"'))) problems.push('the account status is not worded Active');
  await screenshot('account');
  await click('we-button:has-text("Close account")');
  if (!(await count('text=Close your Coasys account?'))) problems.push('the confirmation did not open');
  if ((await recorded('__platformCalls')).some((c) => c.method === 'DELETE')) problems.push('closed without asking');
  // The dialog is centred in the browser's viewport, which is wider than a narrow mount: only the 1100 shot holds it.
  await screenshot('account-close');
  return problems;
}
