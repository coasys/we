/** Real renderer + real connectivity state; deterministic HTTPS/WSS transport fixtures, not a live host. */
export const name = 'hosting reachability invalidates changed URLs and gates paid dashboard';
export const scenario = 'hosting:reachability';
export const widths = [390, 1280];
export async function check({ evaluate, click, type, screenshot }) {
  const problems = [];
  const free =
    (await evaluate(() => document.getElementById('mount').textContent)).includes(
      'free hosting needs no index account.',
    ) && !(await evaluate(() => document.getElementById('mount').textContent)).includes('✓ Account');
  const shot = (label) => screenshot(`${label}-${free ? 'free' : 'paid'}`);
  const disabled = () =>
    evaluate(
      () =>
        [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Continue to dashboard')
          ?.disabled,
    );
  const listingDisabled = () =>
    evaluate(
      () =>
        [...document.querySelectorAll('we-button')].find(
          (b) => b.textContent.trim() === 'Save verified URL to index profile',
        )?.disabled,
    );
  const verifyState = () =>
    evaluate(() => {
      const b = [...document.querySelectorAll('we-button')].find(
        (x) => x.textContent.trim() === 'Verify HTTPS and WSS',
      );
      return { disabled: b?.disabled, loading: b?.loading };
    });
  const text = () => evaluate(() => document.getElementById('mount').textContent);
  const alertTone = () => evaluate(() => document.querySelector('we-alert')?.tone ?? '');
  const settle = () => evaluate(async () => new Promise((r) => setTimeout(r, 60)));
  if (!(await disabled())) problems.push('continue enabled without verification');
  if (!(await listingDisabled())) problems.push('listing enabled without verified URL');
  const look = await evaluate(() => ({
    font: getComputedStyle(document.querySelector('we-text')).fontFamily,
    overflow: document.getElementById('mount').scrollWidth > document.getElementById('mount').clientWidth,
  }));
  if (!look.font.includes('Bricolage') || look.overflow) problems.push(`theme/overflow: ${JSON.stringify(look)}`);
  await shot('harness-fixture-hosting-reachability');
  // Replace only credential-free transports; the actual verifier and store run unchanged.
  await evaluate(() => {
    window.__probeCalls = [];
    window.fetch = async (url, options) => {
      window.__probeCalls.push({ url, credentials: options.credentials });
      return { ok: true, json: async () => ({ name: 'AD4M Executor', ws: '/api/v1/ws' }) };
    };
    window.WebSocket = class {
      constructor(url) {
        window.__probeCalls.push({ wss: url });
        setTimeout(() => this.onopen?.(), 0);
      }
      send(raw) {
        const request = JSON.parse(raw);
        window.__probeCalls.push(request);
        window.__replyProbe = () =>
          this.onmessage?.({ data: JSON.stringify({ id: request.id, error: 'unauthenticated' }) });
        if (!window.__holdProbe) setTimeout(window.__replyProbe, 0);
      }
      close() {}
    };
  });
  await type('we-input[type="url"] input', 'https://host.example');
  if (!(await text()).includes('URL changed. Verify HTTPS and WSS again.'))
    problems.push('input did not invalidate status');
  await click('we-button:text-is("Verify HTTPS and WSS")');
  await settle();
  if (await disabled()) problems.push('successful HTTPS + correlated WSS reply did not enable continue');
  if (!(await listingDisabled())) problems.push('listing enabled without a public host name');
  // A verified public URL locks the check until the address changes, and reads as a success status.
  const verifiedState = await verifyState();
  if (!verifiedState.disabled) problems.push('verify stayed enabled after a successful check');
  if ((await alertTone()) !== 'success') problems.push(`verified result is not a success status: ${await alertTone()}`);
  await type('we-input[placeholder="Host name"] input', 'Test community host');
  if (!free && (await listingDisabled())) problems.push('verified named listing stayed disabled');
  await shot('harness-fixture-hosting-reachability-verified');
  await type('we-input[type="url"] input', 'https://changed.example');
  if (!(await disabled())) problems.push('changed URL retained verified continue');
  if ((await text()).includes('Verified HTTPS and WSS from this browser:'))
    problems.push('stale verified status remains');
  if ((await verifyState()).disabled) problems.push('verify stayed disabled after the URL changed');
  await evaluate(() => {
    window.__holdProbe = true;
  });
  await click('we-button:text-is("Verify HTTPS and WSS")');
  // While the transport is pending, the real schema must keep both editing and continue locked.
  const pending = await evaluate(() => {
    const b = [...document.querySelectorAll('we-button')].find((x) => x.textContent.trim() === 'Verify HTTPS and WSS');
    return {
      input: document.querySelector('we-input').disabled,
      verify: b?.disabled,
      loading: b?.loading,
    };
  });
  if (!(await disabled()) || !pending.input || !pending.verify || !pending.loading)
    problems.push(`pending verification controls not locked: ${JSON.stringify(pending)}`);
  await evaluate(() => {
    window.__replyProbe();
  });
  await settle();
  await type('we-input[type="url"] input', 'https://newer.example');
  if (!(await disabled())) problems.push('changed URL reused stale successful probe');
  if (!(await text()).includes('URL changed. Verify HTTPS and WSS again.'))
    problems.push('changed URL retained stale success status');
  await shot('harness-fixture-hosting-reachability-stale');
  await evaluate(() => {
    window.__holdProbe = false;
  });
  await click('we-button:text-is("Verify HTTPS and WSS")');
  await settle();
  const calls = await evaluate(() => window.__probeCalls);
  if (calls.some((c) => c.url && c.credentials !== 'omit') || calls.some((c) => c.type && c.type !== 'runtime.info'))
    problems.push('probe used credentials or privileged RPC');
  // A private-network address verifies for local testing but is marked and cannot be listed.
  await type('we-input[type="url"] input', 'https://host.lan:12001');
  await click('we-button:text-is("Verify HTTPS and WSS")');
  await settle();
  const privateLook = await evaluate(() => ({
    private: document.getElementById('mount').textContent.includes('private network'),
    outside: document.getElementById('mount').textContent.includes('People outside'),
    tone: document.querySelector('we-alert')?.tone ?? '',
  }));
  if (!privateLook.private || !privateLook.outside)
    problems.push(`private result not explained: ${JSON.stringify(privateLook)}`);
  if (privateLook.tone !== 'success') problems.push(`private result is not a success status: ${privateLook.tone}`);
  if (!(await listingDisabled())) problems.push('private address could be saved to the index listing');
  if (await disabled()) problems.push('private verification did not enable continue');
  await shot('harness-fixture-hosting-reachability-private');
  // A failed check reads as a failure status and re-arms the button.
  await evaluate(() => {
    window.fetch = async () => {
      throw new Error('Failed to fetch');
    };
  });
  await type('we-input[type="url"] input', 'https://fail.example');
  await click('we-button:text-is("Verify HTTPS and WSS")');
  await settle();
  const failureLook = await evaluate(() => ({
    text: document.getElementById('mount').textContent,
    tone: document.querySelector('we-alert')?.tone ?? '',
    verifyDisabled: [...document.querySelectorAll('we-button')].find(
      (b) => b.textContent.trim() === 'Verify HTTPS and WSS',
    )?.disabled,
  }));
  if (failureLook.tone !== 'danger' || !failureLook.text.includes('HTTPS check failed'))
    problems.push(`failed check is not a failure status: ${JSON.stringify(failureLook)}`);
  if (failureLook.verifyDisabled) problems.push('verify stayed disabled after a failed check');
  if (!(await disabled())) problems.push('failed check kept continue enabled');
  await shot('harness-fixture-hosting-reachability-failure');
  // Restore the transport and finish on a public address for the dashboard gate.
  await evaluate(() => {
    window.fetch = async (url, options) => {
      window.__probeCalls.push({ url, credentials: options.credentials });
      return { ok: true, json: async () => ({ name: 'AD4M Executor', ws: '/api/v1/ws' }) };
    };
  });
  await type('we-input[type="url"] input', 'https://final.example');
  await click('we-button:text-is("Verify HTTPS and WSS")');
  await settle();
  if (free && !(await listingDisabled())) problems.push('free host without index account can save listing');
  await click('we-button:text-is("Continue to dashboard")');
  const final = await text();
  if (!/Hosting dashboard|Free hosting is ready/.test(final))
    problems.push('verified continue did not reach dashboard');
  await shot('harness-fixture-hosting-reachability-dashboard');
  return problems;
}
