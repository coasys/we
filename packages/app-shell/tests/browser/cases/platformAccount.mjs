/**
 * Settings → Coasys account for an identity with no account: it offers one behind the terms, sends the
 * catalog's terms version, and then shows the account.
 */
export const name = 'Account sign-up needs the terms and then shows the account';
export const scenario = 'settings:platform-account';
export const widths = [420, 1100];

export async function check({ click, count, recorded, screenshot }) {
  const problems = [];
  await click('we-button:has-text("Connect")');
  if (!(await count('text=Make a Coasys account'))) problems.push('sign-up is not offered');
  if (!(await count('we-checkbox'))) problems.push('no terms checkbox');
  await screenshot('account-signup');
  await click('we-checkbox');
  await click('we-button:has-text("Make account")');
  const made = (await recorded('__platformCalls')).find((c) => c.method === 'POST' && c.path === '/v1/accounts');
  if (!made) problems.push('no POST /v1/accounts');
  else if (made.body?.terms !== '2026-12') problems.push(`terms were ${JSON.stringify(made.body?.terms)}`);
  if (await count('text=Make a Coasys account')) problems.push('sign-up stays after the account is made');
  if (!(await count('we-button:has-text("Close account")'))) problems.push('the account is not shown');
  return problems;
}
