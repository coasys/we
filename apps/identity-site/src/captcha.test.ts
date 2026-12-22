import { expect, it } from 'vitest';

import { captchaBinding } from './captcha.ts';

// The box itself runs in real browsers: `e2e/captcha.spec.ts`.
it('binds a token to the DID and the nonce as the identity services do', async () => {
  // The test vector of the captcha contract in coasys/identity-services.
  expect(await captchaBinding('did:scid:coasys:1:zQmExample', 'AAAAAAAAAAAAAAAAAAAAAA')).toBe(
    'S00XF2cEEeV9y4EYq6Q8dJaihrj7RliQMFhsX82AamQ',
  );
});
