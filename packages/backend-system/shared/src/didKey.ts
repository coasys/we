/**
 * `did:key` for an Ed25519 public key: the multicodec prefix `0xed 0x01` and the 32-byte key, in
 * multibase base58btc (`z…`). See https://w3c-ccg.github.io/did-method-key/.
 *
 * Here, below every package that names a key, so a backend minting one and a host checking a
 * signature by one encode it the same way.
 */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ED25519_PUB = [0xed, 0x01];

function base58(bytes: Uint8Array): string {
  const digits: number[] = [];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let zeros = '';
  for (const byte of bytes) {
    if (byte !== 0) break;
    zeros += '1';
  }
  return (
    zeros +
    digits
      .reverse()
      .map((digit) => B58[digit])
      .join('')
  );
}

function unbase58(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const char of text) {
    const value = B58.indexOf(char);
    if (value < 0) return null;
    let carry = value;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const char of text) {
    if (char !== '1') break;
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

/** An Ed25519 public key (32 bytes) as a `did:key`. */
export function didKeyFromPublicKey(publicKey: Uint8Array): string {
  return `did:key:z${base58(new Uint8Array([...ED25519_PUB, ...publicKey]))}`;
}

/** The Ed25519 public key a `did:key` names, or `null` for anything else. */
export function publicKeyFromDidKey(did: string): Uint8Array | null {
  if (typeof did !== 'string' || !did.startsWith('did:key:z')) return null;
  const bytes = unbase58(did.slice('did:key:z'.length));
  if (!bytes || bytes.length !== 34 || bytes[0] !== ED25519_PUB[0] || bytes[1] !== ED25519_PUB[1]) return null;
  return bytes.slice(2);
}
