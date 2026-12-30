/**
 * A sign-in that failed for a reason that is not the password: the whole reason is readable under the
 * field, wrapped there so that it does not push the field off centre, and nothing says the password is
 * wrong. The account being unlocked stays named above it.
 */
export const name = 'a sign-in that failed for another reason than the password';
export const scenario = 'signIn:failed';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  const seen = await evaluate(() => {
    const deep = (root, sel) => {
      const found = [...root.querySelectorAll(sel)];
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
      return found;
    };
    const error = deep(document, "[part='error']").find((el) => (el.textContent ?? '').trim());
    const box = error?.getBoundingClientRect();
    const field = deep(document, 'we-form-field')[0]?.getBoundingClientRect();
    const name = deep(document, 'we-text')
      .find((t) => (t.textContent ?? '').trim() === 'Ada Lovelace')
      ?.getBoundingClientRect();
    const button = deep(document, 'we-button').find((b) => /Login|Unlock/.test(b.textContent ?? ''));
    return {
      error: error?.textContent?.trim() ?? '',
      box: box && { width: Math.round(box.width), clipped: error.scrollWidth > error.clientWidth + 1 },
      off: Math.round(Math.abs((field?.left + field?.right) / 2 - (name?.left + name?.right) / 2)),
      under: !!(box && button && box.top >= button.getBoundingClientRect().bottom - 1),
      named: !!name,
    };
  });
  if (!seen.error.includes('WebSocket connection closed')) problems.push(`the reason is not shown: "${seen.error}"`);
  if (seen.error.includes('Incorrect password')) problems.push('it says the password is incorrect');
  if (!seen.box || seen.box.width > 320 || seen.box.clipped)
    problems.push(`the reason does not wrap under the field: ${JSON.stringify(seen.box)}`);
  if (!(seen.off <= 2)) problems.push(`the field is ${seen.off}px off the account's centre`);
  if (!seen.under) problems.push('the reason is not under the field');
  if (!seen.named) problems.push('the account being unlocked is not named');
  await screenshot('sign-in-failed');
  return problems;
}
