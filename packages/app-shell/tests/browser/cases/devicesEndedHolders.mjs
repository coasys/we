/**
 * Settings → Devices with an unlinked and a revoked device that may still hold the master key.
 *
 * The sentence about each one's copy is a warning and wraps under the name. A badge never wraps, so
 * an unlinked device's sentence, which the row put in a badge, ran past the card on a narrow window.
 */
export const name = "An ended device's master-key warning wraps inside the card, unlinked or revoked";
export const scenario = 'settings:devices-ended-holders';
export const widths = [360, 420, 1024];

const WARNINGS = {
  unlinked: "May still have your master key. Replace your master key if you don't have this device any more.",
  revoked: 'May still have your master key. Replace your master key to lock this device out.',
};

export async function check({ count, measureText }, width) {
  const problems = [];
  for (const [ended, text] of Object.entries(WARNINGS)) {
    if (await count(`we-badge:has-text("${text}")`)) problems.push(`the ${ended} device's warning is a badge`);
    const line = await measureText(text, 'we-text');
    if (!line) {
      problems.push(`the ${ended} device's warning is not drawn as a line`);
      continue;
    }
    if (line.x + line.w > width + 0.5)
      problems.push(`the ${ended} device's warning ends at ${line.x + line.w}px, past ${width}px`);
    if (line.scrollW > line.w + 1)
      problems.push(`the ${ended} device's warning overflows its box (${line.scrollW} > ${line.w})`);
  }
  if (!(await count('we-badge:has-text("Has master key")')))
    problems.push("the active device's short label is not a badge");
  return problems;
}
