/** Hosting wizard, step "verify" as a repeat email check: a host that verified before is asked again to join. */
export const name = 'hosting verify step, repeat email check';
export const scenario = 'hosting:verify-repeat';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot }) {
  const problems = [];
  const text = await evaluate(() => document.getElementById('mount').textContent);
  if (!text.includes('Check your email again')) problems.push('repeat title missing');
  if (text.includes('Verify your email')) problems.push('first-time title shown on a repeat check');
  if (
    !(await measureText(
      'To join, confirm your email again. Send a 6-digit code to operator@example.org, then enter it here.',
    ))
  )
    problems.push('repeat explanation missing');
  const label = await evaluate(() => [...document.querySelectorAll('we-form-field')].map((f) => f.label));
  if (!label.includes('Email verification code')) problems.push(`code field missing: ${JSON.stringify(label)}`);
  const buttons = await evaluate(() => [...document.querySelectorAll('we-button')].map((b) => b.textContent.trim()));
  if (!buttons.includes('Send code')) problems.push(`send button missing: ${JSON.stringify(buttons)}`);
  await screenshot('harness-fixture-hosting-verify-repeat');
  return problems;
}
