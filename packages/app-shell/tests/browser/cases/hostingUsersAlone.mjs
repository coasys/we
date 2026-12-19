/** The hosted-users section embedded alone (host mode's Users page): it carries its own state. */
export const name = 'hosted users section works embedded on its own';
export const scenario = 'hosting:users-alone';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, click }) {
  const problems = [];
  for (const t of ['tenant@example.org', '● Online · Metered · 25.00 credits · 3 spaces · paid 1,000.00 HF'])
    if (!(await measureText(t))) problems.push(`${t} missing`);
  await click('we-button:text-is("Set credits") >> nth=0');
  if (!(await measureText('Save credits'))) problems.push('Set credits does not open its editor');
  const value = await evaluate(() => document.querySelector('we-form-field we-input')?.value ?? null);
  if (value !== '25.00') problems.push(`credits editor starts at ${value}, want 25.00`);
  await click('we-switch >> nth=0');
  const freed = await evaluate(() => document.body.getAttribute('data-hosting-user-free'));
  if (!freed || !freed.includes('did:tenant')) problems.push('free-access switch does not reach the store');
  return problems;
}
