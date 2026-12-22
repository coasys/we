import { node } from '../look/parts';
import { checkChain, makeChain } from './chain';
import { icon } from './draw';
import { lessMotion, nudge } from './motion';

const short = (hash: string) => `${hash.slice(0, 4)}…${hash.slice(-4)}`;

/** The line a visitor can change, counted from 0, and what they change it to. */
const CHANGED = 1;
const FORGED = 'A stranger’s laptop joins';

/** The breakable list of `/how-it-works`: `button` changes line 2 and back, and the browser checks every line again. */
export async function startChainDemo(
  button: HTMLButtonElement,
  list: HTMLElement,
  verdict: HTMLElement,
): Promise<void> {
  const items = [...list.children];
  const honest = await makeChain(items.map((item) => item.querySelector('strong')?.textContent ?? ''));
  const marks = items.map((item) => {
    const mark = node('span', '', 'fits');
    item.append(mark);
    return mark;
  });
  let forged = false;

  const draw = async () => {
    const chain = honest.map((line, i) => (forged && i === CHANGED ? { ...line, text: FORGED } : line));
    const { fingerprints, brokenAt } = await checkChain(chain);
    items.forEach((item, i) => {
      const { text, before } = chain[i];
      const fits = brokenAt < 0 || i < brokenAt;
      item
        .querySelector('.line')
        ?.replaceChildren(
          node('strong', text),
          node('span', short(fingerprints[i]) + (before ? ` after ${short(before)}` : '')),
        );
      item.classList.toggle('forged', !fits || (forged && i === CHANGED));
      marks[i].replaceChildren(icon(fits ? 'ok' : 'no', 'ok'));
    });
    verdict.textContent =
      brokenAt < 0
        ? 'Every line fits.'
        : `Line ${brokenAt + 1} still names the old fingerprint. Every reader refuses this list.`;
    verdict.classList.toggle('bad', brokenAt >= 0);
    button.textContent = forged ? 'Put it back' : 'Change line 2';
  };

  button.addEventListener('click', () => {
    forged = !forged;
    void draw().then(() => {
      if (forged) {
        const shake = [0, -8, 7, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }));
        nudge(items[CHANGED + 1], shake, { duration: 420 });
      }
      verdict.scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
    });
  });
  await draw();
}
