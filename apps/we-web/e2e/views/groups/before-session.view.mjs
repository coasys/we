/**
 * Group 1, before a session: what a person meets before they are signed in.
 *
 * - The first run on a phone: three doors, none of them a sign-in (Create, Link, Restore).
 * - A phone the executor does not know, on a real executor: the sign-in is tried and refused, and the page
 *   says so in one plain sentence.
 *
 * The web build has no password sign-in, so "the wrong password" is the phone's key being refused by the
 * executor (see `bridge.mjs`). Each state is `isolated`: its own browser context, so the bridge it installs
 * and what the page stores reach no other state.
 */
import { phoneBridge } from '../bridge.mjs';

/** An address nothing answers at: the first run reaches no executor. */
const NO_EXECUTOR = 'http://127.0.0.1:9';

export default {
  group: 'before-session',
  needs: [],
  views: [
    {
      view: 'first-run',
      component: 'BaseApp first-run: three doors',
      states: [
        {
          state: 'three-doors',
          as: 'dee',
          isolated: true,
          open: async ({ page }) => {
            await page.context().addInitScript(phoneBridge, { identity: false, host: NO_EXECUTOR, forged: false });
            return '/';
          },
          ready: (page) => page.getByText('Set up Coasys'),
          checks: async ({ page, expect }) => {
            for (const door of ['Create new identity', 'Link to another device', 'Restore with recovery phrase']) {
              const control = page.locator('we-button').filter({ hasText: door }).first();
              await control.waitFor({ timeout: 30_000 });
              expect.equal(await control.evaluate((el) => el.disabled === true), false, `"${door}" can be pressed`);
            }
            expect.equal(await page.getByText('Skip for now').count(), 0, 'the first run offers no skip');
          },
          masks: [],
        },
      ],
    },
    {
      view: 'sign-in-refused',
      component: 'BaseApp connection choice: key login refused',
      states: [
        {
          state: 'unknown-phone',
          as: 'dee',
          isolated: true,
          open: async ({ page, world }) => {
            await page.context().addInitScript(phoneBridge, { identity: true, host: world.executor.url, forged: true });
            await page.goto(`${world.app.url}/`);
            // The phone lists its host and signs in when the person picks it.
            await page.getByRole('button', { name: /Signs in automatically/ }).click();
          },
          ready: (page) =>
            page.getByText(/doesn’t know this phone|didn’t accept|was removed from your identity|clock may be off/),
          checks: async ({ page, expect }) => {
            const body = await page.locator('body').innerText();
            expect.equal(
              /RPC error|at e\.onmessage/.test(body),
              false,
              "the executor's own words are not shown to the person",
            );
            expect.equal(
              await page.getByText('Set up Coasys').count(),
              0,
              'a phone with an identity is not asked to set one up',
            );
            const alert = (
              await page
                .getByText(/accept this phone/)
                .last()
                .innerText()
            ).replace(/\s+/g, ' ');
            expect.match(
              alert,
              /didn.t accept this phone.s sign.in\. Try again, or choose another host\./,
              `the refusal is one plain sentence, got: ${alert}`,
            );
            expect.ok(await page.getByRole('button', { name: 'Try again' }).isVisible(), 'the person can try again');
          },
          masks: ['host-address'],
        },
      ],
    },
  ],
};
