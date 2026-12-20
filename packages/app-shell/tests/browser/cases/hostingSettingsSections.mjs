/**
 * Paid hosting dashboard, the three sections an operator works in: hosted users (online or last
 * seen, free or metered, credits), the price table (default badge, inline edit) and the wallet
 * (balance, history, a transfer to the saved payout address held for the SEND confirmation).
 */
export const name = 'hosting settings: users, prices and wallet sections';
export const scenario = 'hosting:settings';
export const widths = [390, 1280];

/** Marks the card whose own title is `title`, so it can be photographed alone. */
const markCard = (evaluate, title, mark) =>
  evaluate(
    ([t, m]) => {
      document.querySelectorAll(`[data-shot="${m}"]`).forEach((e) => e.removeAttribute('data-shot'));
      const heading = [...document.querySelectorAll('#mount *')].find(
        (e) => e.children.length === 0 && e.textContent.trim() === t,
      );
      let el = heading;
      while (el && el.id !== 'mount') {
        const s = getComputedStyle(el);
        if (parseFloat(s.borderTopLeftRadius) > 8 && s.backgroundColor !== 'rgba(0, 0, 0, 0)') break;
        el = el.parentElement;
      }
      if (!el || el.id === 'mount') return false;
      el.setAttribute('data-shot', m);
      return true;
    },
    [title, mark],
  );

export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [];
  const text = () => evaluate(() => document.getElementById('mount').textContent);
  const overflow = await evaluate(() => {
    const e = document.getElementById('mount');
    return e.scrollWidth > e.clientWidth;
  });
  if (overflow) problems.push('hosting settings overflow their surface');

  // Hosted users: the online metered user first, then the free one by last seen.
  for (const t of [
    '2 users · 1 online · 1 metered',
    '● Online · Metered · 25.00 credits · 3 spaces · paid 1,000.00 HF',
    '○ Last seen 2 days ago · Free access · 1 space',
  ])
    if (!(await measureText(t))) problems.push(`users: ${t} missing`);
  if (!(await markCard(evaluate, 'Hosting dashboard', 'users'))) problems.push('users card not found');
  else await screenshot('settings-users', '[data-shot="users"]');

  // Prices: the operation without a saved rate carries the default badge; Edit opens the row's editor.
  if (!(await measureText('default'))) problems.push('prices: no default badge on the unsaved rate');
  await click('we-button:text-is("Edit") >> nth=2');
  if (!(await measureText('Save rate'))) problems.push('prices: Edit does not open the inline editor');
  if (!(await markCard(evaluate, 'Prices', 'prices'))) problems.push('prices card not found');
  else await screenshot('settings-prices', '[data-shot="prices"]');

  // Wallet, read from Unyt's real shapes: balance, settled in/out, one line per transfer, a row opened.
  await click('text=Show history');
  await click('we-button:text-is("Details") >> nth=0');
  const wallet = await text();
  for (const t of [
    '1,020.00 HF',
    'In: 1,000.00 HF (1) · Out: 0.50 HF (1)',
    'Received · +1,000.00 HF',
    'from tenant@example.org',
    'Incoming proposal · +20.00 HF',
    'from uhCAk…qrst',
    'Sent · -0.50 HF',
    'to uhCAk…0000',
    'Ledger type: Accept',
  ])
    if (!wallet.includes(t)) problems.push(`wallet: ${t} missing`);
  if (/Proposed balance|Fees owed|carry_forward|\{/.test(wallet))
    problems.push('wallet: raw or empty ledger fields shown');
  if (!(await markCard(evaluate, 'Wallet', 'wallet'))) problems.push('wallet card not found');
  else await screenshot('settings-wallet', '[data-shot="wallet"]');

  // Send: save a payout address, send to it, review, type SEND.
  const payout = 'uhCAkExampleOperatorPayoutKeyForTheHostingFixture0000';
  await type('we-form-field:has-text("Payout address") input', payout);
  await click('we-button:text-is("Save payout address")');
  await click('we-button:text-is("Send to payout address")');
  await type('we-form-field:has-text("Amount in") input', '5');
  await click('we-button:text-is("Review transfer")');
  if (!(await text()).includes(`Send 5 HF to ${payout}. This cannot be undone.`))
    problems.push('send: the review does not name the payout address');
  const disabledBefore = await evaluate(
    () => [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Send HF')?.disabled,
  );
  if (disabledBefore !== true) problems.push('send: Send HF is enabled before SEND is typed');
  await type('we-form-field:has-text("Type SEND to confirm") input', 'SEND');
  const disabledAfter = await evaluate(
    () => [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Send HF')?.disabled,
  );
  if (disabledAfter !== false) problems.push('send: Send HF stays disabled after SEND');
  if (!(await markCard(evaluate, 'Send', 'send'))) problems.push('send card not found');
  else await screenshot('settings-send', '[data-shot="send"]');
  return problems;
}
