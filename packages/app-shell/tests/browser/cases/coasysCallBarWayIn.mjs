/**
 * The way into a running call, in the call page's bar: Join, immediately left of Live, then the switches for
 * the side panes in the order the page draws them: Transcript, Interpretation. A call this agent is not in
 * has no media, so no switch between media and canvas either: its canvas is its main view.
 */
export const name = "a running call's bar: Join, left of Live and the pane switches";
export const scenario = 'coasys:call-bar';
export const widths = [900];

/** The name of one control in the bar, as the cases below compare them. */
export const barName = (text) =>
  text.includes('Live')
    ? 'Live'
    : text.startsWith('Interpretation')
      ? 'Interpretation'
      : text === 'Show canvas' || text === 'Show call'
        ? 'View'
        : text === 'Transcript'
          ? 'Transcript'
          : text === 'Mute' || text === 'Unmute'
            ? 'Mute'
            : text === 'Leave the call'
              ? 'Leave'
              : 'other';

/** The bar's controls from the left, by the text or label each has. */
export const barOrder = (evaluate) =>
  evaluate(() =>
    [...document.querySelectorAll('we-button, we-badge')]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => ({
        // An icon button has no text: its name is its `label`, set as a property.
        text: (el.textContent ?? '').trim() || el.getAttribute('label') || el.label || '',
        x: el.getBoundingClientRect().left,
      }))
      .sort((a, b) => a.x - b.x)
      .map((el) => el.text),
  );

/** The bar's way in, named `label`, and what follows it. Shared with the ended case. */
export async function wayIn({ evaluate, screenshot }, shot, label, want) {
  await screenshot?.(shot);
  const order = await barOrder(evaluate);
  const at = order.indexOf(label);
  if (at < 0) return [`no ${label} in the bar (found ${JSON.stringify(order)})`];
  const after = order.slice(at + 1).map(barName);
  return JSON.stringify(after) === JSON.stringify(want)
    ? []
    : [`after ${order[at]}: ${JSON.stringify(order.slice(at + 1))}, wanted ${JSON.stringify(want)}`];
}

export const check = (api) => wayIn(api, 'coasys-call-bar-live', 'Join', ['Live', 'Transcript', 'Interpretation']);
