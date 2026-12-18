/**
 * The `SignerPort` over the agent's own key: `agent.signMessage`.
 *
 * The executor signs a message as the agent the session acts as (the user's agent for a user session),
 * with the agent's Ed25519 `did:key`. It signs the SHA-256 of the message's UTF-8 bytes, not the bytes
 * themselves (`sign_string_hex` in the executor), so every signature this port returns is marked
 * `digest: 'sha-256'` and a checker hashes before verifying. The signature comes back hex; the key as
 * the DID document's verification method (`did:key:z…#z…`), whose DID is the key.
 *
 * What WE signs is always text (`we-authorship:v1:<hash>`), so the bytes are decoded as UTF-8 and
 * refused if they are not: re-encoding a decoded string that held invalid bytes would sign something
 * else.
 */
import { publicKeyFromDidKey, type SignerPort } from '@we/backend-shared';

/** The slice of the SDK client this port uses, so a test can stand one in. */
export interface SignerClientLike {
  agent: {
    signMessage(message: string): Promise<{ signature: string; publicKey: string }>;
  };
}

function fromHex(text: string): Uint8Array | null {
  if (typeof text !== 'string' || text.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(text)) return null;
  return Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

export function createAd4mSignerPort(client: SignerClientLike): SignerPort {
  return {
    async sign(bytes) {
      const message = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const { signature, publicKey } = await client.agent.signMessage(message);
      // The verification method names its DID before the fragment.
      const key = publicKey.split('#')[0] ?? '';
      if (!publicKeyFromDidKey(key)) throw new Error(`signer: the agent's key is not an Ed25519 did:key (${key})`);
      const sig = fromHex(signature);
      if (!sig || sig.length !== 64) throw new Error('signer: the agent answered something that is not a signature');
      return { key, signature: sig, digest: 'sha-256' };
    },
  };
}
