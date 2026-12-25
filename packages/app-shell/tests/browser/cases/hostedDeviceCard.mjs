/**
 * The Add a hosted device card: one field, "Address or invite link", and the line that says to paste
 * the invite link from the host's operator. Whole inside its box at 390 and 1280.
 */
export const name = 'hosted device card asks for an address or invite link';
export const scenario = 'devices:hosted-device';
export const widths = [390, 1280];

export async function check({ evaluate, screenshot }) {
  await screenshot('hosted-device-card', '#hosted-card');
  const found = await evaluate(() => {
    const card = document.getElementById('hosted-card');
    const box = card.getBoundingClientRect();
    const over = [...card.querySelectorAll('*')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > box.right + 0.5;
    });
    return {
      text: card.textContent,
      labels: [...card.querySelectorAll('we-input')].map((i) => i.label ?? i.getAttribute('label')),
      over: over.length,
    };
  });
  const problems = [];
  if (!found.text.includes('Paste the invite link from its operator.'))
    problems.push('the card line is not the invite line');
  if (found.text.includes("Enter the host's address")) problems.push('the old card line is still there');
  if (!found.labels.includes('Address or invite link')) problems.push(`field labels ${JSON.stringify(found.labels)}`);
  if (found.over) problems.push(`${found.over} elements run past the card's right edge`);
  return problems;
}
