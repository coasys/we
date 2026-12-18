export const name = 'hosting hidden without local operator port';
export const scenario = 'hosting:hidden';
export const widths = [1000];
export async function check({ evaluate }) {
  return (await evaluate(() => document.getElementById('mount').textContent.trim()))
    ? ['hosting content leaked without local operator access']
    : [];
}
