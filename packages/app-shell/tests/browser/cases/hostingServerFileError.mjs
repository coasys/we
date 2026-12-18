/** A host that can check files refuses a save naming a missing certificate or an unreadable key. */
export const name = 'hosting TLS save names each unusable file under its field and writes nothing';
export const scenario = 'hosting:server-settings-file-error';
export const widths = [390, 1280];
export async function check({ click, evaluate, screenshot }) {
  const problems = [];
  await click('we-button:text-is("Choose certificate file")');
  await click('we-button:text-is("Choose private key file")');
  await click('we-button:text-is("Save connection settings")');
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const state = await evaluate(() => ({
    written: document.body.getAttribute('data-hosting-config-write'),
    text: document.getElementById('mount').textContent,
    overflow: document.getElementById('mount').scrollWidth > document.getElementById('mount').clientWidth,
  }));
  if (state.written) problems.push('a config was written despite unusable files');
  if (!state.text.includes('Certificate file not found: /srv/tls/fullchian.pem'))
    problems.push('missing certificate not named');
  if (!state.text.includes('EIO: i/o error, read')) problems.push('key read failure not named');
  if (state.overflow) problems.push('file errors overflow the surface');
  await screenshot('hosting-file-error');
  return problems;
}
