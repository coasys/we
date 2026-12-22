/**
 * The practice list of the landing page: what a visitor does with the drawn devices, as signed lines. The
 * signatures are real (WebCrypto, a key pair made in this page and gone with it), so a forged line fails
 * for the real reason. It is not a key log: it has another format, no identity in it, and nothing here
 * reads or writes the vault, the store or any storage. Key logs come from `@coasys/identity-wasm` only.
 */
export type DeviceKind = 'phone' | 'laptop' | 'server';

export interface Change {
  act: 'add' | 'cut' | 'words';
  /** The device a line is about; none for the 12 words. */
  kind?: DeviceKind;
}

export interface PracticeLine extends Change {
  n: number;
  /** The SHA-256 of the line before, in hex; empty for the first. */
  before: string;
  /** In hex. */
  signature: string;
}

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };

const bytes = (text: string) => new TextEncoder().encode(text);
const hex = (data: ArrayBuffer) => [...new Uint8Array(data)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const content = ({ n, act, kind, before }: PracticeLine) => JSON.stringify({ practice: true, n, act, kind, before });
const newKeys = () => crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify']);

export class PracticeList {
  private readonly keys = newKeys();
  private readonly lines: PracticeLine[] = [];
  private last: Promise<unknown> = this.keys;

  /** Signs a change and puts it at the end, after every change before it. */
  add(change: Change): Promise<PracticeLine> {
    const line = this.last.then(async () => {
      const signed = await this.sign(change, await this.keys);
      this.lines.push(signed);
      return signed;
    });
    this.last = line;
    return line;
  }

  /** What somebody with another key would put at the end. It is not in the list. */
  async forge(change: Change): Promise<PracticeLine> {
    await this.last;
    return this.sign(change, await newKeys());
  }

  /** Whether the owner of this list signed the line, as it is now. */
  async signedByYou(line: PracticeLine): Promise<boolean> {
    const { publicKey } = await this.keys;
    return crypto.subtle.verify(ALGORITHM, publicKey, unhex(line.signature), bytes(content(line)));
  }

  all(): Promise<PracticeLine[]> {
    return this.last.then(() => [...this.lines]);
  }

  /** The copy a visitor can save. Its first words say that it is no identity. */
  async file(): Promise<string> {
    const { publicKey } = await this.keys;
    const { crv, x, y } = await crypto.subtle.exportKey('jwk', publicKey);
    const note = 'A practice list from coasys.id. It is not an identity and cannot become one.';
    return JSON.stringify({ practice: true, note, key: { crv, x, y }, lines: await this.all() }, null, 2);
  }

  private async sign(change: Change, { privateKey }: CryptoKeyPair): Promise<PracticeLine> {
    const previous = this.lines.at(-1);
    const before = previous
      ? hex(await crypto.subtle.digest('SHA-256', bytes(content(previous) + previous.signature)))
      : '';
    const line: PracticeLine = { n: this.lines.length + 1, ...change, before, signature: '' };
    return { ...line, signature: hex(await crypto.subtle.sign(ALGORITHM, privateKey, bytes(content(line)))) };
  }
}
