/**
 * A half-filled form guarded by `leaveGuard` is not lost to a navigation without asking.
 *
 * A form's draft lives in its node's local state, which dies when its route does, so following a link
 * away from it used to drop the typing silently. While the guard's `when` is true the router holds the
 * navigation — a link and Back alike — and the host's own prompt asks: Stay keeps the route and the
 * typed text, Leave goes. An empty form is not asked about. The probe is the router and prompt the
 * app mounts (see `leaveGuardProbe`); not swept across widths, since a modal is sized to the window.
 */
export const name = 'leaving a half-filled form asks first, and Stay keeps the typing';
export const scenario = 'blank';
export const widths = [900];

const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

export async function check({ call, count, click, type, prop }) {
  const problems = [];
  const asking = async () => (await count('text=Leave this page?')) > 0;
  const go = async (to) => {
    await call('leaveGuardNavigate', to);
    await settle();
  };

  await call('leaveGuardProbe');
  try {
    await go('/leave/form');
    if ((await call('leaveGuardPath')) !== '/leave/form') problems.push('the probe never reached the form');

    // Nothing typed: nothing to lose, so nothing is asked.
    await go('/leave/elsewhere');
    if (await asking()) problems.push('an empty form asked before leaving');
    if ((await call('leaveGuardPath')) !== '/leave/elsewhere') problems.push('leaving an empty form did not go');
    await go('/leave/form');

    await type('input[data-leave]', 'half a thought');

    // A link away: held, and asked about in the guard's words.
    await go('/leave/elsewhere');
    if (!(await asking())) problems.push('a navigation away from a half-filled form did not ask');
    if (!(await count('text=Your note is not saved.'))) problems.push('the prompt does not say what the guard said');
    if ((await call('leaveGuardPath')) !== '/leave/form') problems.push('the navigation went ahead before an answer');
    // With no prompt there is nothing to answer, and the rest would only time out on its buttons.
    if (problems.length) return problems;

    await click('we-button:has-text("Stay")');
    await settle();
    if (await asking()) problems.push('Stay left the prompt up');
    if ((await call('leaveGuardPath')) !== '/leave/form') problems.push('Stay did not keep the route');
    if ((await prop('input[data-leave]', 'value')) !== 'half a thought') problems.push('Stay lost the typed text');

    // Back: the router undoes it and asks the same question.
    await call('leaveGuardBack');
    await settle();
    if (!(await asking())) return [...problems, 'Back from a half-filled form did not ask'];
    await click('we-button:has-text("Stay")');
    await settle();
    if ((await call('leaveGuardPath')) !== '/leave/form') problems.push('Stay after Back did not keep the route');
    if ((await prop('input[data-leave]', 'value')) !== 'half a thought')
      problems.push('Stay after Back lost the typed text');

    // Leave goes where the navigation was going.
    await go('/leave/elsewhere');
    if (!(await asking())) return [...problems, 'a second navigation away did not ask'];
    await click('we-button:has-text("Leave")');
    await settle();
    if ((await call('leaveGuardPath')) !== '/leave/elsewhere') problems.push('Leave did not go');
    if (!(await count('text=Elsewhere page'))) problems.push('Leave did not draw the page it went to');
    if (await asking()) problems.push('the prompt stayed up after Leave');
  } finally {
    await call('editorProbeDispose');
  }
  return problems;
}
