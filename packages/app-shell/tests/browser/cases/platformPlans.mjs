/**
 * Settings → Plans, drawn by the real schema over the real platform store: after Connect each plan
 * shows its name and allowance in credits, the current plan says so, and Subscribe asks the platform
 * for a checkout and opens the page it names.
 */
export const name = 'Plans list the allowance in credits and Subscribe opens the checkout';
export const scenario = 'settings:platform-plans';
export const widths = [420, 1100];

export async function check({ click, count, recorded, screenshot }) {
  const problems = [];
  if (await count('text=Your plan')) problems.push('plans show before the person connects');
  await click('we-button:has-text("Connect")');
  for (const plan of ['Pro monthly', 'Team monthly'])
    if (!(await count(`text=${plan}`))) problems.push(`the plan ${plan} is missing`);
  if (!(await count('text=800 credits a month'))) problems.push('the allowance is not in credits a month');
  if ((await count('text=Your plan')) !== 1) problems.push('exactly one plan should carry "Your plan"');
  if ((await count('we-button:has-text("Subscribe")')) !== 1) problems.push('the other plan should offer Subscribe');
  if (await count('text=/micro/i')) problems.push('micro is shown');
  await screenshot('plans');
  await click('we-button:has-text("Subscribe") >> nth=0');
  const calls = await recorded('__platformCalls');
  const checkout = calls.find((c) => c.path === '/v1/billing/checkout');
  if (!checkout || checkout.method !== 'POST') problems.push('Subscribe did not POST /v1/billing/checkout');
  else if (checkout.body?.kind !== 'plan' || checkout.body?.id !== 'team_monthly')
    problems.push(`checkout body was ${JSON.stringify(checkout.body)}, not a plan with its id`);
  const opened = await recorded('__platformOpened');
  if (opened.length !== 1 || !/^https:\/\//.test(opened[0])) problems.push(`opened ${JSON.stringify(opened)}`);
  return problems;
}
