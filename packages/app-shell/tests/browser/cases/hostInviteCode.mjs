/**
 * The invite card, an operator with no verified public address: the code alone, and the line that
 * says where to fix it. No link and no Copy link button.
 */
export const name = 'invite card without a verified address shows the code and where to fix it';
export const scenario = 'hosts:invite-code';
export const widths = [390, 1280];

export async function check({ evaluate, screenshot }) {
  await screenshot('invite-card-code', '#invite-card');
  const found = await evaluate(() => {
    const card = document.getElementById('invite-card');
    return {
      text: card.textContent,
      buttons: [...card.querySelectorAll('we-button')].map((b) => b.textContent.trim()),
    };
  });
  const problems = [];
  if (!found.text.includes('Invite code')) problems.push('the invite code is not shown');
  if (!found.text.includes('To get an invite link, check your public address in Hosting.'))
    problems.push('the line about the address is missing');
  if (found.text.includes('/invite#')) problems.push('a link is shown');
  if (found.buttons.includes('Copy link')) problems.push('Copy link is offered with no link');
  return problems;
}
