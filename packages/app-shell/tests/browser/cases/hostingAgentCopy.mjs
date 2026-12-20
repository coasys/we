/** Copy uses the real prompt generator and store; only the browser clipboard transport is captured. */
export const name = 'hosting setup prompt copies current safe facts and confirms Copied';
export const scenario = 'hosting:server-settings';
export const widths = [1280];
export async function check({ evaluate, type, click, screenshot }) {
  const problems = [];
  await evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.__hostingAgentPrompt = text;
        },
      },
    });
  });
  await type('we-input[type="url"] input', 'https://host.example:12001');
  await click('we-button:text-is("Copy setup instructions for your AI agent")');
  const copied = await evaluate(() => ({
    text: window.__hostingAgentPrompt,
    label: [...document.querySelectorAll('we-button')].some((button) => button.textContent.trim() === 'Copied'),
  }));
  if (!copied.label) problems.push('copy did not confirm Copied');
  if (!copied.text?.includes('https://host.example:12001') || !copied.text?.includes('TLS port: 12001'))
    problems.push('clipboard prompt did not contain current URL and port');
  if (!copied.text?.includes('What this is:') || !copied.text?.includes('/api/v1/ws'))
    problems.push('clipboard prompt lacks setup context');
  if (!copied.text?.includes('Never share the private key'))
    problems.push('clipboard prompt lacks safety instructions');
  await screenshot('hosting-agent-copy');
  return problems;
}
