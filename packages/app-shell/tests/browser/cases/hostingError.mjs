/** Network failures keep the real Settings page available rather than a blank panel. */
export const name = 'hosting index failure remains readable';
export const scenario = 'hosting:error';
export const widths = [390, 1280];
export async function check({ measureText, screenshot }) {
  const visible = await measureText('Could not reach the hosting index. Check your connection and try again.');
  await screenshot('hosting-error');
  return visible ? [] : ['hosting index failure missing'];
}
