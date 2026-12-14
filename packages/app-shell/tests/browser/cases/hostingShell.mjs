export const name = 'hosting inside the host shell';
export const scenario = 'hosting:shell';
export const widths = [1280];
export async function check({ measureText, screenshot }) {
  await screenshot('harness-fixture-hosting-shell');
  return (await measureText('Settings')) ? [] : ['host Settings frame missing'];
}
