/**
 * Project management's Owner filter lists the space's people once each, by name — never a bot, never
 * a repeated name for one person who has many items.
 *
 * What the real space showed: every distinct owner string ("Josh, Hex", "Data, Nico", "all") was its
 * own choice, and the bots were in them. Here the work is owned by member DIDs, one person on many
 * items, a shared item, and Hex (a bot) on some; the filter offers Alice, Bob and Carol once each.
 */
export const name = 'the Owner filter lists each human member once and no bot';
export const scenario = 'pm:board';
export const widths = [1100];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 400)));
  const chips = await evaluate(() => {
    const label = [...document.querySelectorAll('#mount we-text')].find(
      (t) => (t.textContent ?? '').trim() === 'Owner',
    );
    if (!label) return null;
    // The row's children in document order: the buttons between the "Owner" label and the next label.
    const row = label.parentElement.parentElement;
    const nodes = [...row.querySelectorAll('we-text, we-button')];
    const out = [];
    for (const el of nodes.slice(nodes.indexOf(label) + 1)) {
      if (el.tagName === 'WE-TEXT') break;
      out.push((el.textContent ?? '').trim());
    }
    return out;
  });
  if (!chips) return ['no Owner filter on the board'];
  if (JSON.stringify(chips) !== JSON.stringify(['Alice', 'Bob', 'Carol']))
    problems.push(`the Owner filter offers ${JSON.stringify(chips)}, not Alice, Bob and Carol once each`);
  const page = await evaluate(() => document.getElementById('mount')?.textContent ?? '');
  if (/Hex/.test(page)) problems.push('a bot, Hex, is drawn on the board');
  if (/did:/.test(page)) problems.push('a DID is drawn on the board');
  await screenshot('pm-owner-filter');
  return problems;
}
