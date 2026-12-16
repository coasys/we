/** The setup help is folded away by default, and every operator safety fact is there once opened. */
export const name = 'hosting setup help is folded and complete';
export const scenario = 'hosting:reachability';
export const widths = [390, 1280];

const DISCLOSURES = [
  'Custody on a host',
  'How to make this host reachable',
  'What the check proves',
  'Email for hosted users',
  'How listing works',
];

/** One fact per entry: a phrase that must be on the page once the disclosures are open. */
const FACTS = {
  '1 public HTTPS, WSS at /api/v1/ws, local is not enough': [
    'The address must be public HTTPS',
    '/api/v1/ws',
    'A local address is not enough for people outside your network.',
  ],
  '2 direct TLS': [
    'trusted certificate, for example from Let’s Encrypt',
    'normally 12001',
    'Forward only that port',
    'Keep the private key on this host.',
  ],
  '3 reverse proxy or tunnel': [
    'trusted TLS at your public host name',
    'HTTP and WebSocket upgrades',
    'works behind NAT',
    'Keep the executor’s unencrypted listener private.',
  ],
  '4 temporary tunnel': [
    'cloudflared tunnel --url http://127.0.0.1:12000',
    'https://…trycloudflare.com',
    'changes each time the tunnel restarts',
  ],
  '5 direct TLS command line': [
    '--tls-cert-file /path/fullchain.pem --tls-key-file /path/privkey.pem --tls-port 12001',
    'Renewing the certificate is your job.',
  ],
  '6 what the check proves': [
    'from this computer only',
    'does not prove people can reach the host from every network',
    'does not show who runs it',
    'a phone with Wi-Fi off',
    'If you change the address, check it again.',
  ],
  '7 email': ['must verify its email before a paid HoloFuel invitation', 'separate and optional', 'SMTP'],
  '8 listing': [
    'Joining HoloFuel does not publish this host.',
    'Listing does not prove the host is reachable',
    'the connectivity check does not create a listing',
  ],
  '9 custody': [
    'Managed users and tenants must never use custody on this host.',
    'Older builds refuse this.',
    'Don’t turn off your own identity protection',
  ],
  '10 prices': ['Your executor’s prices control billing.', 'stay as they are'],
};

export async function check({ evaluate, click, screenshot }) {
  const problems = [];
  const text = () => evaluate(() => document.getElementById('mount').textContent);
  const before = await text();
  for (const folded of ['cloudflared tunnel --url', 'Forward only that port', 'Managed users and tenants'])
    if (before.includes(folded)) problems.push(`help text is open by default: ${folded}`);
  for (const label of DISCLOSURES) await click(`we-button:text-is("${label}")`);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  const after = await text();
  for (const [fact, phrases] of Object.entries(FACTS))
    for (const phrase of phrases) if (!after.includes(phrase)) problems.push(`missing (${fact}): ${phrase}`);
  const overflow = await evaluate(() => {
    const mount = document.getElementById('mount');
    return mount.scrollWidth > mount.clientWidth;
  });
  if (overflow) problems.push('open help overflows the page');
  await screenshot('harness-fixture-hosting-help');
  return problems;
}
