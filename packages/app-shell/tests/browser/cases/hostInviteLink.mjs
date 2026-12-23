/**
 * The invite card, an operator with a verified public address: the whole link to send, a Copy link
 * button, the code under it, and the days the invite lasts. All of it inside the card at 390 and 1280.
 */
export const name = 'invite card shows the link, Copy link and the code, inside the card';
export const scenario = 'hosts:invite-link';
export const widths = [390, 1280];

export async function check({ evaluate, screenshot }) {
  await screenshot('invite-card', '#invite-card');
  const problems = [];
  const found = await evaluate(() => {
    const card = document.getElementById('invite-card');
    const text = card.textContent;
    const buttons = [...card.querySelectorAll('we-button')].map((b) => b.textContent.trim());
    const inputs = [...card.querySelectorAll('we-input')];
    const box = card.getBoundingClientRect();
    const over = [...card.querySelectorAll('*')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > box.right + 0.5;
    });
    return { text, buttons, days: inputs.some((i) => i.getAttribute('type') === 'number'), over: over.length };
  });
  if (!found.text.includes('https://dev.coasys.id/invite#host=https://host.example.org&secret=')) {
    problems.push('the invite link is not shown');
  }
  if (found.text.includes('Invite code')) problems.push('the bare code is shown beside the link that holds it');
  if (!found.text.includes("Copy it now. It isn't shown again.")) problems.push('no line that the link shows once');
  if (!found.buttons.includes('Copy link')) problems.push(`no Copy link button, have ${JSON.stringify(found.buttons)}`);
  if (found.text.includes('Check your public address'))
    problems.push('says to check the address while there is a link');
  if (!found.days) problems.push('no days field');
  if (found.over) problems.push(`${found.over} elements run past the card's right edge`);
  return problems;
}
