import { hostModePage } from '../hostModeCase.mjs';

export const name = 'host mode: the dashboard shows users, online, balance and what needs attention';
export const scenario = 'host-mode:dashboard';
export const widths = [390, 1280];
export async function check(api) {
  const problems = await hostModePage(api, {
    label: 'host-mode-dashboard',
    expected: [
      'Host mode',
      '12.50',
      'out-of-credits@example.org is out of credits.',
      'No rate saved for',
      '2026-12-14 19:05',
    ],
    absent: ['T18:05:00'],
  });
  await api.click('we-button:text-is("Stop hosting")');
  const confirm = await api.evaluate(() => ({
    text: document.getElementById('mount').textContent,
    stopped: document.body.getAttribute('data-hosting-enabled'),
  }));
  if (!confirm.text.includes('Stop hosting on this computer?')) problems.push('Stop hosting did not ask first');
  if (confirm.stopped) problems.push('Stop hosting turned hosting off without the confirm');
  await api.screenshot('host-mode-stop-confirm');
  return problems;
}
