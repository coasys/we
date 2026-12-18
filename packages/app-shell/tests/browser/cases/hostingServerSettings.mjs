/** Actual config store and supervisor restart, with credential-free reachability transports. */
export const name = 'hosting TLS and optional SMTP save in-app, restart and verify automatically';
export const scenario = 'hosting:server-settings';
export const widths = [390, 1280];
export async function check({ click, type, evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => {
    window.__hostingProbeCount = 0;
    window.fetch = async () => {
      window.__hostingProbeCount++;
      return { ok: true, json: async () => ({ name: 'AD4M Executor', ws: '/api/v1/ws' }) };
    };
    window.WebSocket = class {
      constructor() {
        setTimeout(() => this.onopen?.(), 0);
      }
      send(raw) {
        const request = JSON.parse(raw);
        setTimeout(() => this.onmessage?.({ data: JSON.stringify({ id: request.id, error: 'unauthenticated' }) }), 0);
      }
      close() {}
    };
  });
  await type('we-input[type="url"] input', 'https://host.example:12001');
  await click('we-button:text-is("Choose certificate file")');
  await click('we-button:text-is("Choose private key file")');
  await screenshot('hosting-reachable-tls');
  await click('we-button:text-is("Email for hosted users (optional)")');
  await evaluate(() => {
    const checkbox = [...document.querySelectorAll('we-checkbox')].find((c) => c.label === 'Send verification emails');
    (checkbox.shadowRoot?.querySelector('input') ?? checkbox).click();
  });
  await type('we-input[placeholder="smtp.example.com"] input', 'smtp.example.com');
  await type('we-input[placeholder="host@example.com"] input', 'host@example.com');
  // The host-only SMTP field is not read back into the template or this fixture.
  await evaluate(() => {
    const labels = [...document.querySelectorAll('we-form-field')];
    const user = labels.find((f) => f.label === 'SMTP username')?.querySelector('we-input');
    user.value = 'mailer';
    user.dispatchEvent(new CustomEvent('input', { detail: 'mailer', bubbles: true }));
  });
  await type('we-input[placeholder="SMTP password"] input', 'fixture-mail-secret');
  await click('we-button:text-is("Save connection settings")');
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const config = await evaluate(() => JSON.parse(document.body.getAttribute('data-hosting-config-write') ?? 'null'));
  if (!config?.multi_user_config?.tls_config?.enabled) problems.push('TLS config was not saved');
  if (config?.multi_user_config?.tls_config?.cert_file_path !== '/fixture/fullchain.pem')
    problems.push('native certificate picker path missing');
  if (config?.multi_user_config?.tls_config?.key_file_path !== '/fixture/privkey.pem')
    problems.push('native private-key picker path missing');
  if (config?.multi_user_config?.tls_config?.tls_port !== 12001) problems.push('default TLS port missing');
  if (config?.multi_user_config?.smtp_config?.password_file !== '/fixture/host/smtp-password')
    problems.push('SMTP secret-file reference missing');
  if (JSON.stringify(config).includes('fixture-mail-secret')) problems.push('SMTP password leaked into config');
  await screenshot('hosting-reachable-saved');
  await click('we-button:text-is("Restart the node now")');
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  const state = await evaluate(() => ({
    restarted: document.body.getAttribute('data-hosting-node-restarted'),
    probes: window.__hostingProbeCount,
    text: document.getElementById('mount').textContent,
    overflow: document.getElementById('mount').scrollWidth > document.getElementById('mount').clientWidth,
  }));
  if (state.restarted !== 'true' || state.probes < 1)
    problems.push('restart did not automatically recheck reachability');
  if (!state.text.includes('Verified HTTPS and WSS')) problems.push('automatic verification did not succeed');
  if (/ad4m-executor|--tls-cert|--tls-key|--tls-port/.test(state.text))
    problems.push('executor CLI flags leaked into user copy');
  if (state.overflow) problems.push('server config overflows its surface');
  await screenshot('hosting-reachable-verified');
  return problems;
}
