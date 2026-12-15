/**
 * A session opened on a view is scoped to that view.
 *
 * The page and the app are other templates, and going across to one drops the view's draft, so the
 * editor bar offers neither while a view is edited. It still names the view, and Done leaves it; after
 * that the page and the app are offered again.
 */
export const name = 'editing a view offers no way across to the page or the app';
export const scenario = 'security:self-firing-events';
export const widths = [320];

export async function check({ call, count, recorded }) {
  const problems = [];
  await call('ownerCardProbe', 'targets-view');
  try {
    const switchHas = (words) => count(`[data-we-edit-target-switch] we-button:has-text("${words}")`);
    if (!(await switchHas('Channel view'))) problems.push('the editor bar does not name the view being edited');
    if (await switchHas('Page')) problems.push('the editor bar offers the page while a view is edited');
    if (await switchHas('App')) problems.push('the editor bar offers the app while a view is edited');
    if (!(await call('pressButton', 'Done'))) problems.push('editing a view offers no Done');
    if (!(await recorded('__probeLeft')).length) problems.push('Done does not leave the view');
    if (!(await switchHas('Page')) || !(await switchHas('App')))
      problems.push('the page and the app are not offered again once the view is left');
  } finally {
    await call('editorProbeDispose');
  }
  return problems;
}
