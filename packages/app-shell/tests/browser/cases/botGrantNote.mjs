/**
 * A bot's page says who else can change its grant.
 *
 * Pausing a bot, or taking spaces or actions away, does not go through the identity window: any app
 * with permission to change the identity can do it (WE asks for that on every connection), as the
 * backend that runs the bot allows. A page that said nothing would let the person believe the grant
 * is theirs alone to change. Widening, resuming and removing need the person's own sign-in.
 */
export const name = "a bot's page says which apps can change its grant";
export const scenario = 'bots:detail';
export const widths = [900];

export async function check({ count, screenshot }) {
  const problems = [];
  await screenshot('bots-detail');
  if (!(await count('text=Permissions'))) problems.push('the grant editor was not drawn');
  if (!(await count("text=Any app you've allowed to manage your identity can pause this bot")))
    problems.push('it does not say which apps can change the grant');
  if (!(await count('text=without asking you'))) problems.push('it does not say the person is not asked again');
  if (!(await count('text=needs your own sign-in'))) problems.push('it does not say what an app cannot do');
  return problems;
}
