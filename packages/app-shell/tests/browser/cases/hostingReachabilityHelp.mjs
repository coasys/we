/** The setup help is folded away by default, and every operator safety fact is there once opened. */
export const name = 'hosting setup help is folded and complete';
export const scenario = 'hosting:server-settings';
export const widths = [390, 1280];

const DISCLOSURES = [
  'Custody on a host',
  'No certificate? Use a tunnel',
  'What the check proves',
  'Email for hosted users (optional)',
  'How listing works',
];

/** One fact per entry: a phrase that must be on the page once the disclosures are open. */
const FACTS = {
  'trusted HTTPS': [
    'trusted HTTPS certificate',
    'default secure port is 12001',
    'Keep the private key on this computer',
  ],
  'tunnel alternative': [
    'Cloudflare Tunnel',
    'without certificate files or router port forwarding',
    'WebSocket connections',
    'changes when the tunnel restarts',
    'Never expose administrator, custody or Holochain admin ports',
  ],
  'check limits': [
    'from this computer only',
    'does not prove people can reach the host from every network',
    'does not show who runs it',
    'a phone with Wi-Fi off',
    'If you change the address, check it again.',
  ],
  'optional SMTP': [
    'send verification codes to hosted users',
    'separate from verifying your own hosting-index account',
  ],
  listing: [
    'Joining the ledger does not publish this host.',
    'Listing does not prove the host is reachable',
    'the connectivity check does not create a listing',
    'Your host’s prices control billing.',
    'stay as they are',
  ],
  custody: [
    'Managed users and tenants must never use custody on this host.',
    'Older versions of Coasys refuse this.',
    'Newer versions of Coasys let you, the host owner,',
    'Don’t turn off your own identity protection',
  ],
};

export async function check({ evaluate, click, screenshot }) {
  const problems = [];
  const text = () => evaluate(() => document.getElementById('mount').textContent);
  const before = await text();
  for (const folded of ['without certificate files or router port forwarding', 'Managed users and tenants'])
    if (before.includes(folded)) problems.push(`help text is open by default: ${folded}`);
  for (const label of DISCLOSURES) await click(`we-button:text-is("${label}")`);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const after = await text();
  for (const [fact, phrases] of Object.entries(FACTS))
    for (const phrase of phrases) if (!after.includes(phrase)) problems.push(`missing (${fact}): ${phrase}`);
  if (/ad4m-executor|--tls-cert|--tls-key|--tls-port/.test(after))
    problems.push('executor CLI instructions remain in user copy');
  const overflow = await evaluate(() => {
    const mount = document.getElementById('mount');
    return mount.scrollWidth > mount.clientWidth;
  });
  if (overflow) problems.push('open help overflows the page');
  await screenshot('harness-fixture-hosting-help');
  return problems;
}
