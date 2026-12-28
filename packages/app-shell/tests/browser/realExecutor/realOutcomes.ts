/**
 * Runs the social flows against REAL executors and writes what they answered, so the screenshots of
 * screens 1 to 4 can show the executor's own words.
 *
 * Five executors (one per person), one identity store on a temporary file and one link server start
 * from the ad4m spike worktree's test helpers. The script then makes real relationship credentials,
 * sets a real admission rule, and asks to join: one person is admitted, one is refused. Every call
 * goes through `relationshipMembers`, the same code the app's `IdentityPort` uses.
 *
 * It needs the ad4m worktree's built binaries (`ad4m-executor`, `identity-store`, `holder`) in
 * `CARGO_TARGET_DIR` and its `prepare-test-local` output. It does not write inside the ad4m worktree
 * beyond that output folder's agents.
 *
 *   AD4M_SPIKE_DIR=<ad4m worktree> CARGO_TARGET_DIR=<its target dir> OUT=<file.json> \
 *     <ad4m worktree>/tests/js/node_modules/.bin/tsx realOutcomes.ts
 *
 * The names in the output are test names (Ana to Eve). The DIDs the executors made are replaced by
 * those names before anything is written.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { createNotConnectedCredentialRecord } from '../../../../backend-system/ad4m/src/credentialRecord.notConnected.ts';
import { relationshipMembers } from '../../../../backend-system/ad4m/src/relationshipMembers.ts';

const root = process.env.AD4M_SPIKE_DIR;
const out = process.env.OUT;
if (!root || !out) throw new Error('AD4M_SPIKE_DIR and OUT must be set');
const js = path.join(root, 'tests', 'js');
const run = path.join(process.env.WE_REAL_RUN_DIR ?? '/tmp/we-social-real');
const load = (file: string) => import(pathToFileURL(path.join(js, file)).href);

const sdk = await import(pathToFileURL(createRequire(path.join(js, 'package.json')).resolve('@coasys/ad4m')).href);
const { Ad4mClient, Perspective, PerspectiveState } = sdk;
const { baseUrl, pollUntil, quitExecutor, startExecutor } = await load('utils/utils.ts');
const { getFreePorts, registerPorts, deregisterPorts } = await load('helpers/ports.js');
const { Holder, IdentityStore } = await load('helpers/identity.ts');
const { startLinkServer } = await load('utils/linkServer.ts');
const { publishLinkLanguage, serverLinkLang } = await load('utils/linkLangConfig.ts');

const POLL = { timeoutMs: 90_000, intervalMs: 100 };
const NAMES = ['Ana', 'Ben', 'Cy', 'Dee', 'Eve'] as const;

fs.mkdirSync(run, { recursive: true });
// The seed sits beside the prepared languages, as the ad4m suites place theirs: the executor finds the
// languages the seed names from there.
const seedPath = path.join(js, 'tst-tmp', 'weSocialSpikeSeed.json');
// `prepare-test-local` wrote the seed the suites copy (the local language hashes) to `tst-tmp`; the one in the
// repository names the published languages instead. A suite that ran before left its copy there.
const prepared = path.join(js, 'tst-tmp', 'spaceAdmissionBootstrapSeed.json');
if (!fs.existsSync(prepared)) throw new Error('run prepare-test-local and the space-admission suite once first');
const seed = JSON.parse(fs.readFileSync(prepared, 'utf8'));
seed.agentLanguage = fs.readFileSync(path.join(js, 'scripts', 'centralized-agent-language-hash'), 'utf8').trim();
fs.writeFileSync(seedPath, JSON.stringify(seed));
const linkLanguageHash = fs.readFileSync(path.join(js, 'scripts', 'server-link-language-hash'), 'utf8').trim();

/** The SDK client, as this script uses it (the SDK is loaded at run time from the ad4m checkout). */
type Client = InstanceType<typeof import('@coasys/ad4m').Ad4mClient>;
/** The ad4m test helpers this script loads at run time (`tests/js/helpers/identity.ts`, `utils/linkServer.ts`). */
interface HolderHandle {
  send(command: Record<string, unknown>): Promise<Record<string, unknown>>;
  stop(): Promise<void>;
}
interface StoreHandle {
  port: number;
  executorEnv(): Record<string, string>;
  stop(): Promise<void>;
}
interface LinkServerHandle {
  url: string;
  kill(): Promise<void>;
}

interface Person {
  name: string;
  ports: number[];
  process: unknown;
  client: Client;
  members: ReturnType<typeof relationshipMembers>;
  did: string;
  uuid: string;
}

const holders: HolderHandle[] = [];
const people: Person[] = [];
/** Set in `main` before the first person starts; the cleanup checks it. */
let store!: StoreHandle;
let linkServer: LinkServerHandle | null = null;

async function startPerson(name: string): Promise<Person> {
  const ports = await getFreePorts(3);
  registerPorts(ports);
  const dataPath = path.join(run, 'agents', name);
  fs.mkdirSync(path.dirname(dataPath), { recursive: true });
  const proc = await startExecutor(
    dataPath,
    seedPath,
    ports[0],
    ports[1],
    ports[2],
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    undefined,
    false,
    true,
    store.executorEnv(),
    [],
  );
  const client = new Ad4mClient(baseUrl(ports[0]));
  await client.agent.generate('passphrase');
  const holder = new Holder();
  holders.push(holder);
  await holder.send({ cmd: 'connect', url: baseUrl(ports[0]), token: '' });
  const created = await holder.send({ cmd: 'create' });
  const person = {
    name,
    ports,
    process: proc,
    client,
    // The record is the in-memory one: WE has no path to the private record (credentialRecord.notConnected.ts).
    members: relationshipMembers(client, createNotConnectedCredentialRecord()),
    did: created.did as string,
    uuid: '',
  };
  people.push(person);
  return person;
}

/** The text with every DID the executors made replaced by its test name. */
const scrub = (value: unknown): unknown =>
  JSON.parse(
    people.reduce((text, p) => text.split(p.did).join(`did:test:${p.name.toLowerCase()}`), JSON.stringify(value)),
  );

const result: Record<string, unknown> = { names: NAMES };

try {
  const [storePort] = await getFreePorts(1);
  registerPorts([storePort]);
  store = await IdentityStore.start(path.join(run, 'store'), storePort);
  const started: Person[] = [];
  for (const name of NAMES) started.push(await startPerson(name));
  const [pa, pb, pc, pd, pe] = started;

  /** The people's own flow: the offerer shows a code, the other scans it, both keep the credential. */
  async function vouch(offerer: Person, proposer: Person, context: string) {
    const offer = await offerer.members.credentialOffer();
    const proposed = await proposer.members.credentialPropose(offer.code, context);
    if (!proposed.ok) throw new Error(`propose refused: ${proposed.message}`);
    const received = await offerer.members.credentialReceive(proposed.reply!);
    if (!received.ok || !received.made) throw new Error('receive failed');
    const closing = await proposer.members.credentialReceive(received.reply!);
    if (!closing.ok || !closing.made) throw new Error('closing receive failed');
    return { offer, received };
  }

  // 1. A refused step the executor words: Eve proposes against her own code.
  const own = await pe.members.credentialOffer();
  result.refusedOwnCode = await pe.members.credentialPropose(own.code, 'friend');

  // 2. A real credential, with its offer's expiry, and the people's list and check.
  const first = await vouch(pa, pb, 'friend');
  result.offerExpiresInSeconds = first.offer.expires - Math.floor(Date.now() / 1000);
  result.credential = { context: first.received.credential.context, other: 'did:test:ben' };
  result.peopleOfAna = scrub(await pa.members.credentials());
  const held = await pa.members.credentials();
  result.checkOfAna = await pa.members.credentialCheck(held[0].id);

  // 3. A neighbourhood with the open rule, then three vouches.
  const server: LinkServerHandle = await startLinkServer();
  linkServer = server;
  const linkLanguage = serverLinkLang(linkLanguageHash, server.url);
  const mine = await pa.client.perspective.add('social-admission');
  pa.uuid = mine.uuid;
  const language = await publishLinkLanguage(pa.client, linkLanguage, 'Admission neighbourhood');
  const url = await pa.client.neighbourhood.publishFromPerspective(pa.uuid, language.address, new Perspective());
  const attached = async (p: Person) => {
    const state = (await p.client.perspective.byUUID(p.uuid))?.state;
    return state === PerspectiveState.LinkLanguageInstalledButNotSynced || state === PerspectiveState.Synced;
  };
  await pollUntil(() => attached(pa), { ...POLL, label: 'link language for Ana' });
  result.ruleOpenSet = await pa.members.setAdmissionRule(pa.uuid, { kind: 'open' });
  const context = `space:${pa.uuid}:member`;

  const join = async (p: Person) => {
    p.uuid = (await p.client.neighbourhood.joinFromUrl(url)).uuid;
    await pollUntil(() => attached(p), { ...POLL, label: `link language for ${p.name}` });
    await pollUntil(async () => (await p.members.admissionRule(p.uuid)) !== null, {
      ...POLL,
      label: `rule reached ${p.name}`,
    });
  };
  for (const p of [pb, pc]) {
    await join(p);
    result[`openJoin${p.name}`] = await p.members.requestAdmission(p.uuid);
  }
  await pollUntil(async () => (await pa.members.admittedMembers(pa.uuid)).length === 2, {
    ...POLL,
    label: 'two admitted',
  });

  result.ruleSet = await pa.members.setAdmissionRule(pa.uuid, { kind: 'vouches', minCount: 3, context });
  await pollUntil(async () => (await pb.members.admissionRule(pb.uuid))?.kind === 'vouches', {
    ...POLL,
    label: 'vouches rule at Ben',
  });
  result.ruleSeenByMember = await pb.members.admissionRule(pb.uuid);
  for (const p of [pb, pc]) {
    await pollUntil(async () => (await p.members.admittedMembers(p.uuid)).length === 2, {
      ...POLL,
      label: `${p.name} holds the admitted list`,
    });
  }

  for (const voucher of [pa, pb, pc]) await vouch(voucher, pd, context);
  await join(pd);
  result.admitted = await pd.members.requestAdmission(pd.uuid);
  await pollUntil(async () => (await pa.members.admittedMembers(pa.uuid)).length === 3, {
    ...POLL,
    label: 'Dee admitted at Ana',
  });
  result.admittedAtAna = (await pa.members.admittedMembers(pa.uuid)).length;

  await vouch(pa, pe, context);
  await vouch(pb, pe, context);
  await vouch(pc, pe, 'someone-elses-space');
  await join(pe);
  result.refused = await pe.members.requestAdmission(pe.uuid);
  result.theRuleAsEveReadsIt = await pe.members.admissionRule(pe.uuid);
  result.vouchesHeldByEve = (await pe.members.credentials()).length;
} finally {
  for (const h of holders) await h.stop().catch(() => undefined);
  for (const p of people) {
    await quitExecutor(p.process, p.ports[0]).catch(() => undefined);
    deregisterPorts(p.ports);
  }
  if (store) {
    await store.stop();
    deregisterPorts([store.port]);
  }
  await linkServer?.kill();
}

fs.writeFileSync(out, JSON.stringify(scrub(result), null, 2));
console.log(`wrote ${out}`);
process.exit(0);
