/**
 * Authorship: whether a host reads a piece of work as signed, backend-attested or unverified.
 *
 * Every case is a work and what the host was told about it (`attested`: made here, vouched for by
 * the backend), with the level, hash and key a host must answer. The works are signed as they are
 * recorded, with fixed Ed25519 seeds — Ed25519 signatures are deterministic, so the same seed signs
 * the same bytes the same way and the recording is stable. A second implementation reads `work` as
 * it stands in the file and checks it; it never needs the seeds.
 *
 * `problem` is recorded as present or not, never its wording: the sentence is the host's own.
 */
import { checkAuthorship, type Signer, signerFromSeed, signWork } from '@we/schema-shared';

type Work = Record<string, unknown>;
type Signed = Work & { authorship: Record<string, unknown> };

interface AuthorshipCase {
  id: string;
  note: string;
  attested?: boolean;
  /** `seed` picks the key; `digest` signs as a key that signs only the SHA-256 of what it is given. */
  make: (sign: (work: Work, seed?: number, digest?: boolean) => Promise<Signed>) => Promise<Work>;
}

const BUNDLE: Work = {
  format: 'we-bundle',
  formatVersion: 1,
  id: 'field-guide',
  version: '1.0.0',
  name: 'Field guide',
  templates: [{ id: 'home', schemaVersion: 2, meta: { name: 'Home' }, type: 'Column', children: ['Hello'] }],
};

const seed = (n: number) => new Uint8Array(32).map((_, i) => (i * 7 + n) & 0xff);

export const AUTHORSHIP_CASES: AuthorshipCase[] = [
  {
    id: 'authorship.signed',
    note: 'Signed by its key, unchanged since: signed, by that key.',
    make: (sign) => sign(BUNDLE),
  },
  {
    id: 'authorship.signed.key-order',
    note: 'The same content with its keys in another order hashes the same, so the signature still checks.',
    make: async (sign) => {
      const signed = await sign(BUNDLE);
      const reordered = Object.fromEntries(Object.entries(signed).reverse());
      return reordered;
    },
  },
  {
    id: 'authorship.signed.other-author',
    note: 'Another key signing the same content: signed, by that other key.',
    make: (sign) => sign(BUNDLE, 2),
  },
  {
    id: 'authorship.signed.digest',
    note: "Signed by a key that signs only digests, marked digest 'sha-256': signed, by that key.",
    make: (sign) => sign(BUNDLE, 1, true),
  },
  {
    id: 'authorship.digest.unmarked',
    note: 'A signature over the digest, presented without the mark: it does not check over the bytes, so unverified.',
    make: async (sign) => {
      const { digest: _digest, ...authorship } = (await sign(BUNDLE, 1, true)).authorship;
      return { ...BUNDLE, authorship };
    },
  },
  {
    id: 'authorship.unknown-digest',
    note: 'Signed over a digest this format does not name: unverified, never guessed at.',
    make: async (sign) => {
      const signed = await sign(BUNDLE, 1, true);
      return { ...signed, authorship: { ...signed.authorship, digest: 'sha-512' } };
    },
  },
  {
    id: 'authorship.changed',
    note: 'Changed after it was signed: the hash no longer matches, so unverified.',
    make: async (sign) => ({ ...(await sign(BUNDLE)), version: '1.0.1' }),
  },
  {
    id: 'authorship.wrong-key',
    note: 'A signature presented under a key that did not make it: unverified.',
    make: async (sign) => {
      const signed = await sign(BUNDLE);
      const other = await sign(BUNDLE, 2);
      return { ...signed, authorship: { ...signed.authorship, key: other.authorship.key } };
    },
  },
  {
    id: 'authorship.bad-signature',
    note: 'A signature that is not 64 bytes: unverified.',
    make: async (sign) => {
      const signed = await sign(BUNDLE);
      return { ...signed, authorship: { ...signed.authorship, signature: 'AAAA' } };
    },
  },
  {
    id: 'authorship.unknown-key-kind',
    note: 'A key this format does not read (not an Ed25519 did:key): unverified.',
    make: async (sign) => {
      const signed = await sign(BUNDLE);
      return { ...signed, authorship: { ...signed.authorship, key: 'did:web:example.org' } };
    },
  },
  {
    id: 'authorship.unknown-version',
    note: 'An authorship in a format this build does not read: unverified, never guessed at.',
    make: async (sign) => {
      const signed = await sign(BUNDLE);
      return { ...signed, authorship: { ...signed.authorship, v: 2 } };
    },
  },
  {
    id: 'authorship.unsigned',
    note: 'No authorship at all, from outside: unverified, with no problem to report.',
    make: () => Promise.resolve(BUNDLE),
  },
  {
    id: 'authorship.attested',
    note: 'Unsigned, made here and vouched for by the backend: backend-attested.',
    attested: true,
    make: () => Promise.resolve(BUNDLE),
  },
  {
    id: 'authorship.attested.signed',
    note: 'Signed and made here: the signature decides, so signed.',
    attested: true,
    make: (sign) => sign(BUNDLE),
  },
  {
    id: 'authorship.attested.broken',
    note: "A host's word never lifts a signature that fails: unverified.",
    attested: true,
    make: async (sign) => ({ ...(await sign(BUNDLE)), name: 'Field guide (changed)' }),
  },
];

export async function recordAuthorship() {
  const signers = new Map<number, Awaited<ReturnType<typeof signerFromSeed>>>();
  const sign = async (work: Work, n = 1, digest = false) => {
    if (!signers.has(n)) signers.set(n, await signerFromSeed(seed(n)));
    const signer = signers.get(n)!;
    const digestSigner: Signer = {
      async sign(bytes) {
        const hashed = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
        return { ...(await signer.sign(hashed)), digest: 'sha-256' };
      },
    };
    return (await signWork(work, digest ? digestSigner : signer)) as unknown as Signed;
  };
  const cases = [];
  for (const c of AUTHORSHIP_CASES) {
    const work = await c.make(sign);
    const check = await checkAuthorship(work, { attested: c.attested });
    cases.push({
      id: c.id,
      note: c.note,
      work,
      ...(c.attested ? { attested: true } : {}),
      expect: {
        level: check.level,
        hash: check.hash,
        ...(check.key ? { key: check.key } : {}),
        problem: Boolean(check.problem),
      },
    });
  }
  return { version: 1, cases };
}
