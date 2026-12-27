/**
 * Settings → Billing, drawn by the real schema over the real platform store: a person connects, sees
 * credits in plain words, the past-due and canceled lines, and loads more of the entries.
 */
export const name = 'Billing connects, shows credits in words and pages the entries';
export const scenario = 'settings:platform-billing';
export const widths = [420, 1100];

export async function check({ click, count, screenshot }) {
  const problems = [];
  if (!(await count('we-button:has-text("Connect")'))) problems.push('nothing asks the person to connect');
  if (await count('text=Load more')) problems.push('entries show before the person connects');
  await click('we-button:has-text("Connect")');
  if (!(await count('text=Payment canceled. Nothing was charged.'))) problems.push('the canceled payment is not said');
  if (!(await count('we-button:has-text("Manage billing")'))) problems.push('past due offers no way to the portal');
  if (!(await count('text=1,050 credits'))) problems.push('what can be spent is not in credits');
  if (!(await count('text=Renews on 13 Jan 2027'))) problems.push('the subscription date is missing');
  if (!(await count('text=Credit pack'))) problems.push('the entries are missing');
  if (!(await count('text=+500 credits'))) problems.push('an entry is not in signed credits');
  if (await count('text=/micro/i')) problems.push('micro is shown');
  await screenshot('billing');
  await click('we-button:has-text("Load more")');
  if (!(await count('text=Plan credits'))) problems.push('Load more did not add the next page');
  if (await count('we-button:has-text("Load more")')) problems.push('Load more stays after the last page');
  return problems;
}
