/**
 * The chain of the example log on `/how-it-works`: SHA-256 from the browser over each line and the
 * fingerprint of the line before. It shows the idea with real hashes; it is not the format of a key
 * log, whose lines are signed and checked by `@coasys/identity-wasm`.
 */
export interface ChainLine {
  text: string;
  /** The fingerprint of the line before, as this line states it; `null` for the first. */
  before: string | null;
}

export async function fingerprint({ text, before }: ChainLine): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify({ line: text, before }));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A chain over `texts` in which every line fits. */
export async function makeChain(texts: string[]): Promise<ChainLine[]> {
  const chain: ChainLine[] = [];
  for (const text of texts) {
    const previous = chain.at(-1);
    chain.push({ text, before: previous ? await fingerprint(previous) : null });
  }
  return chain;
}

export interface CheckedChain {
  /** The fingerprint of each line as it is now. */
  fingerprints: string[];
  /** The first line that does not name the fingerprint of the line before it, or -1. */
  brokenAt: number;
}

/** Works out every fingerprint again and compares it with what the next line states. */
export async function checkChain(chain: ChainLine[]): Promise<CheckedChain> {
  const fingerprints = await Promise.all(chain.map(fingerprint));
  return {
    fingerprints,
    brokenAt: chain.findIndex(({ before }, i) => before !== (i ? fingerprints[i - 1] : null)),
  };
}
