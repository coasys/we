/**
 * Tenants of a multi-user executor, made the only way a host has: by a key from the person's own
 * identity. A host has no email and password sign-up (`user.create` and `user.login` are gone), so a
 * test that needs people on one executor mints them here. Ported from ad4m's `TenantFactory`
 * (`tests/js/helpers/tenants.ts`).
 *
 * A tenant is a person's identity. `mintTenant` starts the person's own executor (one agent, no
 * Holochain, shared language stores), makes the identity on it with the test holder, joins the host
 * with the offer the identity-store gives it (`host.join`), signs a login to the host with the
 * person's device key (`agent.loginWithKey`) and stops the person's executor again. What comes
 * back is a client of the host with the tenant's session token; a session lasts an hour, long
 * enough for a suite.
 *
 * The host must have been started by `startExecutor` with `tenants` (the default for a multi-user
 * executor): that is what points it at the identity-store these tenants join through.
 */
import { Ad4mClient } from '@coasys/ad4m';

import { startExecutor } from './executor.mjs';
import { Holder } from './identity-tools.mjs';
import { until, within } from './waits.mjs';

const PASSPHRASE = 'passphrase';

/** What a tenant's app may do: everything, as the person's own app on the host would ask. */
const APP = {
  appName: 'tenant',
  appDesc: 'a tenant of the host',
  appDomain: 'coasys.org',
  capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
};

/** Hosts whose sign-ups are open already; `host.setPolicy` is `No one` until the operator changes it. */
const opened = new WeakSet();

/** A login to the host that `person`'s device key signs: the tenant's token. */
async function login(host, person) {
  const challenge = await host.admin.agent.sessionChallenge();
  const proof = await person.agent.signSessionStatement({
    v: 1,
    purpose: 'login',
    executor: challenge.executor,
    audience: host.url,
    challenge: challenge.challenge,
    client: { kind: 'native' },
    issuedAt: Math.floor(Date.now() / 1000),
  });
  return (await host.admin.agent.loginWithKey(proof, APP)).token;
}

/**
 * A new tenant of `host`, `label` for the failure messages and the identity's name. Several may be
 * minted at once. Resolves with `{ label, did, didScid, token, client }`: `did` is the tenant's
 * managed agent on the host, `didScid` the person's identity.
 */
export async function mintTenant(host, label) {
  const store = host.identityStore;
  if (!store) throw new Error('This executor has no identity-store: start it with startExecutor({ multiUser: true }).');
  if (!opened.has(host)) {
    await host.admin.host.setPolicy({ signup: 'anyone' });
    opened.add(host);
  }
  let person = null;
  let holder = null;
  // Closed in `finally`: only the signed-in client below joins `tenantClients`, which `stop()` closes.
  let joiner = null;
  try {
    // Its own agent, no Holochain, and the language stores the host's own executor shares.
    person = await startExecutor({
      multiUser: false,
      holochain: false,
      tenants: false,
      passphrase: PASSPHRASE,
      env: store.executorEnv(),
    });
    holder = new Holder();
    // `startExecutor` always sets an admin credential, so a call without it is not the operator.
    await holder.send({ cmd: 'connect', url: person.url, token: person.adminCredential });
    const didScid = (await holder.send({ cmd: 'create' })).did;
    const offer = await holder.send({ cmd: 'open', did: didScid, store: store.url });
    joiner = new Ad4mClient(host.url);
    const joined = await within(joiner.host.join(didScid, offer.offerString), 60_000, 'host.join');
    await holder.send({ cmd: 'waitClaim' });
    await holder.send({ cmd: 'confirm', name: label, kind: 'server', keepMaster: false });
    await until(
      async () => (await host.admin.host.joinStatus(joined.joinHandle)).state,
      (state) => state === 'active',
      { timeout: 60_000, interval: 200, what: `${label} joins the host` },
    );

    const token = await within(login(host, person.admin), 60_000, 'loginWithKey');
    const client = new Ad4mClient(host.url, token);
    host.tenantClients.push(client);
    const { did } = await within(client.agent.status(), 60_000, 'agent.status');
    return { label, did, didScid, token, client };
  } finally {
    joiner?.close?.();
    await holder?.stop();
    await person?.stop();
  }
}
