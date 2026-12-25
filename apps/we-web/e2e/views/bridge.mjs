/**
 * The phone's native bridge as a page script, for the states that need the page to run as the Android app
 * does (`window.Capacitor` with the `DeviceKey` plugin): the first run's three doors, and a phone whose key
 * the executor does not know. Passed to `context.addInitScript(phoneBridge, options)`, so it must name
 * nothing outside itself.
 *
 * - `identity` — whether the phone holds an identity. With none it answers the way a phone does on its first
 *   run; with one, `status` names it.
 * - `host` — the executor the phone signs in to (`we-phone/key-host`): a real executor's address for a sign-in
 *   that is tried, or an address nothing answers at for a page that is not to reach one.
 * - `forged` — with an identity and a host, `signSession` answers with a statement whose signature the
 *   executor can only refuse. This is the web build's nearest thing to "the wrong password": a phone the
 *   executor does not know.
 */
export function phoneBridge({ identity, host, forged }) {
  localStorage.setItem('we-phone/key-host', host);
  const refuse = (code) => Promise.reject(Object.assign(new Error(code), { code }));
  const keys = {
    deviceKey: 'z6MkviewsPhoneDeviceKeyFixedForTheWorld',
    sealKey: 'z6MkviewsPhoneSealKeyFixedForTheWorld',
  };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (name) => name === 'DeviceKey',
    nativePromise(plugin, method, options) {
      if (plugin !== 'DeviceKey') return refuse('UNIMPLEMENTED');
      if (method === 'devices') return Promise.resolve({ devices: [] });
      if (method === 'requests') return Promise.resolve({ requests: [] });
      if (method === 'masterWaiting') return Promise.resolve({ waiting: false });
      if (method === 'pendingIdentity') return Promise.resolve({ did: null });
      if (method === 'status') {
        return Promise.resolve({
          keys: identity ? keys : null,
          identity: identity
            ? { did: 'did:scid:coasys:1:views', scid: 'views', masterIndex: null, keyId: 'phone-key' }
            : null,
          pending: null,
          protection: 'tee',
        });
      }
      if (method === 'identityStatus' && identity) {
        return Promise.resolve({
          did: 'did:scid:coasys:1:views',
          masterIndex: null,
          keyId: 'phone-key',
          revoked: null,
        });
      }
      if (method === 'signSession' && identity && forged) {
        return Promise.resolve({
          statement: {
            v: 1,
            purpose: options.purpose,
            scid: 'views',
            key: keys.deviceKey,
            executor: options.executor,
            audience: new URL(options.url).origin,
            challenge: options.challenge,
            client: { kind: 'native' },
            issuedAt: Date.now(),
          },
          sig: 'z'.repeat(86),
        });
      }
      return refuse('NoIdentity');
    },
  };
}
