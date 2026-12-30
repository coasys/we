/**
 * What the Coasys first-run cases read off the page, and what they require of the guest row: shared
 * by `coasysFirstRunBase`, `coasysFirstRunSession` and `coasysFirstRunSessionError`.
 */
export async function readFirstRun(evaluate) {
  return evaluate(() => {
    const deep = (root, sel) => {
      const found = [...root.querySelectorAll(sel)];
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
      return found;
    };
    const text = (el) => (el.textContent ?? '').trim();
    return {
      buttons: deep(document, 'we-button').map(text),
      alerts: deep(document, 'we-alert').map(text),
      headings: deep(document, 'we-text').map(text),
    };
  });
}

/** The guest row is "Continue as guest" with its new line, no old title, under "Set up Coasys". */
export function guestRowProblems(seen) {
  const problems = [];
  if (!seen.headings.includes('Set up Coasys')) problems.push('no "Set up Coasys" heading');
  if (!seen.buttons.some((t) => t.startsWith('Continue as guest')))
    problems.push(`no "Continue as guest" row — the buttons say ${JSON.stringify(seen.buttons)}`);
  if (!seen.buttons.some((t) => t.includes('No identity yet. Set one up later in Settings.')))
    problems.push('the guest row does not say "No identity yet. Set one up later in Settings."');
  if (seen.buttons.some((t) => /Skip for now|Start now/.test(t)))
    problems.push('an old guest row title is still drawn');
  return problems;
}
