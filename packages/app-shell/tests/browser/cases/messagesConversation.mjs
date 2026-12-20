/**
 * Messages: where there is room the list and the conversation open sit side by side; where there is
 * not, the conversation takes the screen with a way back. The person's own lines hang from the right
 * and everybody else's from the left, requests wait apart as one row that opens the newest, and
 * Enter in the composer sends what was written.
 *
 * `WE_BROWSER_SHOTS` photographs each width.
 */
export const name = 'Messages opens a conversation beside the list where it fits, own lines on the right, Enter sends';
export const scenario = 'messages:open';
export const widths = [1280, 420];

/** Where the left edge of the text's own box is, or null where it is not drawn. */
const leftOf = (text) =>
  [...document.querySelectorAll('*')]
    .filter((e) => e.children.length === 0 && e.textContent.trim() === text)
    .map((e) => e.getBoundingClientRect())
    .find((r) => r.width > 0)?.left ?? null;

export async function check({ count, evaluate, type, key, click, screenshot }, width) {
  const problems = [];
  const wide = width >= 760;
  await screenshot?.('messages');

  const listed = await count('text=See you Saturday');
  if (wide && !listed) problems.push('wide, the list is not beside the conversation');
  if (!wide && listed) problems.push('narrow, the list is drawn beside the conversation');
  if (!wide && !(await count('role=button[name="Back"]'))) problems.push('narrow, no way back to the list');
  if (wide && !(await count('text=you don’t share a space with'))) problems.push('the request is not kept apart');

  const theirs = await evaluate(leftOf, 'Are you coming on Saturday?');
  const mine = await evaluate(leftOf, 'Yes, at ten');
  if (theirs === null || mine === null) problems.push('a line is not drawn');
  else if (!(mine > theirs + 40)) problems.push(`own line at ${mine}px does not hang right of theirs at ${theirs}px`);
  if (!(await count('text=Edited'))) problems.push('an edited line does not say so');
  if (!(await count('we-button:has-text("🎉 1")'))) problems.push('the reaction is not under its line');

  await type('input[placeholder="Message Ade"]', 'On my way');
  await key('Enter');
  const sent = await evaluate(() => document.body.getAttribute('data-sent'));
  if (sent !== JSON.stringify(['On my way'])) problems.push(`Enter sent ${sent}`);

  if (wide) {
    await click('we-button:has-text("Requests")');
    if ((await evaluate(() => document.body.getAttribute('data-opened'))) !== JSON.stringify(['k3']))
      problems.push('the requests row did not open the newest request');
  }
  return problems;
}
