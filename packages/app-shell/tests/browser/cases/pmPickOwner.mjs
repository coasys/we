/**
 * Picking who has a work item, from the item's page, puts that member's name on its card and keeps
 * bots out of the choice.
 *
 * The menu lists the space's human members once each — the viewer as "(you)", Hex (a bot) not at
 * all. Ticking Bob writes his DID to the item; the item's page and its card on the board then say
 * "Bob", never a DID, and the board's Owner filter finds the item under Bob and not under Carol.
 */
export const name = 'picking an owner on a work item shows the name on its card';
export const scenario = 'pm:item';
export const widths = [1100];

const wait = (evaluate, ms = 400) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** The names on the board's card for the item (its avatars' initials hold the whole name). */
const cardNames = (evaluate) =>
  evaluate(() => {
    const titles = [...document.querySelectorAll('#mount we-text')].filter(
      (t) => (t.textContent ?? '').trim() === 'Draft the launch note',
    );
    // The first is the item page's own heading; the last is the board's card, if it is drawn.
    if (titles.length < 3) return null;
    // The card is the nearest ancestor of the title that also holds the item's due date, which the
    // footer with the faces carries.
    let up = titles[titles.length - 1];
    while (up.parentElement && !(up.textContent ?? '').includes('12-15')) up = up.parentElement;
    return [...up.querySelectorAll('we-avatar')].map((f) => f.initials ?? f.getAttribute('initials'));
  });

export async function check({ evaluate, click, keyboard, screenshot }) {
  const problems = [];
  await wait(evaluate);
  await click('[aria-label="Who has it"]');
  await wait(evaluate);
  const offered = await evaluate(() =>
    [...document.querySelectorAll('we-menu-item')].map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  if (JSON.stringify(offered) !== JSON.stringify(['Alice (you)', 'Bob', 'Carol']))
    problems.push(`the owner menu offers ${JSON.stringify(offered)}, not Alice (you), Bob and Carol once each`);
  await screenshot('pm-owner-picker');

  const before = await cardNames(evaluate);
  if (!before || before.length) problems.push(`the card had ${JSON.stringify(before)} before the pick, not nobody`);

  await click('we-menu-item:has-text("Bob")');
  await wait(evaluate);
  const ticked = await evaluate(() =>
    [...document.querySelectorAll('we-menu-item')]
      .filter((el) => el.querySelector('we-icon[name="check"]'))
      .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
  );
  if (JSON.stringify(ticked) !== JSON.stringify(['Bob']))
    problems.push(`ticked after the pick: ${JSON.stringify(ticked)}`);
  const after = await cardNames(evaluate);
  if (JSON.stringify(after) !== JSON.stringify(['Bob']))
    problems.push(`the card shows ${JSON.stringify(after)}, not Bob`);
  const page = await evaluate(() => document.getElementById('mount')?.textContent ?? '');
  if (/did:/.test(page)) problems.push('a DID is drawn after the pick');
  if (/Hex/.test(page)) problems.push('a bot, Hex, is drawn');
  await screenshot('pm-owner-picked');

  // The Owner filter on the board: Carol hides the item, Bob shows it.
  await keyboard.press('Escape');
  await wait(evaluate);
  const filter = async (who) => {
    await click(`we-button:text-is("${who}")`);
    await wait(evaluate);
    return cardNames(evaluate);
  };
  if ((await filter('Carol')) !== null) problems.push('the item is still on the board under Owner: Carol');
  await filter('Bob');
  const underBob = await cardNames(evaluate);
  if (JSON.stringify(underBob) !== JSON.stringify(['Bob']))
    problems.push(`under Owner: Bob the card shows ${JSON.stringify(underBob)}`);
  await screenshot('pm-owner-filtered');
  return problems;
}
