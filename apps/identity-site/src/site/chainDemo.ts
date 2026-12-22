import { node } from '../look/parts';
import { paintStrand, readLines } from '../look/strand';
import { checkChain, makeChain } from './chain';
import { lessMotion } from './logDemo';

const short = (hash: string) => `${hash.slice(0, 4)}…${hash.slice(-4)}`;

/** The line a visitor can change, and what they change it to. */
const CHANGED = 1;
const FORGED = '1 · Adds a stranger’s laptop';

/** The breakable chain of `/how-it-works`: `button` changes line 1 and back, and the browser checks the chain again. */
export async function startChainDemo(
  button: HTMLButtonElement,
  list: HTMLElement,
  verdict: HTMLElement,
): Promise<void> {
  const lines = readLines(list);
  const items = [...list.querySelectorAll<HTMLElement>(':scope > li')];
  const texts = items.map((item) => item.querySelector('strong')?.textContent ?? '');
  const honest = await makeChain(texts);
  let forged = false;
  let brokenAt = -1;

  const draw = async () => {
    const chain = honest.map((line, i) => (forged && i === CHANGED ? { ...line, text: FORGED } : line));
    const checked = await checkChain(chain);
    brokenAt = checked.brokenAt;
    items.forEach((item, i) => {
      const { text, before } = chain[i];
      const line = node('div', '', 'line');
      line.append(
        node('strong', text),
        node('span', short(checked.fingerprints[i]) + (before ? `, before: ${short(before)}` : '')),
      );
      item.replaceChildren(line);
      item.classList.toggle('bad', i === brokenAt - 1);
    });
    paintStrand(list, lines, { brokenAt });
    verdict.classList.toggle('bad', brokenAt >= 0);
    verdict.replaceChildren(
      ...(brokenAt < 0
        ? [node('b', 'Every line fits.'), ' Each one names the fingerprint of the line before it.']
        : [
            node('b', 'The chain is broken.'),
            ` Line ${brokenAt - 1} now has another fingerprint, but line ${brokenAt} still names the old one, ` +
              `${short(chain[brokenAt].before ?? '')}. In a real log the signature on line ${brokenAt - 1} no longer ` +
              'fits either. Every reader refuses such a log.',
          ]),
    );
    button.textContent = forged ? 'Put it back' : 'Change line 1';
  };

  button.addEventListener('click', () => {
    forged = !forged;
    void draw().then(() => verdict.scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' }));
  });
  addEventListener('resize', () => paintStrand(list, lines, { brokenAt }));
  await draw();
}
