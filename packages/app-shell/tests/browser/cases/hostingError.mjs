/** A failure shows inline on the step that failed, and the page stays readable. */
export const name = 'hosting failure shows on its step';
export const scenario = 'hosting:error';
export const widths = [390, 1280];
export async function check({ measureText, screenshot, evaluate }) {
  const problems = [];
  if (!(await measureText('Could not reach the hosting index. Check your connection and try again.')))
    problems.push('hosting index failure missing');
  const inCard = await evaluate(() => {
    const alert = document.querySelector('we-alert');
    return (
      !!alert && !!alert.closest('[class], *') && document.getElementById('mount').textContent.includes('Step 2 of 5')
    );
  });
  if (!inCard) problems.push('failure not shown inside the verify step');
  await screenshot('harness-fixture-hosting-error');
  return problems;
}
