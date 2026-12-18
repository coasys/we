/**
 * A colour previewed on a card placed twice, then committed, never flashes back to the old colour.
 *
 * The preview runs the whole path a template's does: `ops.core.editRecord` with `{ preview }`, the
 * host's `invokeOperation` running the speculation alone, and the bag's own preview layer laid over
 * the template's read. The commit is `ops.core.placeCard` naming both previews in `replacesPreview`,
 * with its real run held: its prediction must take the previews' place in one change, so every frame
 * from the press to the write landing shows the new colour — the drawn placement edited, the
 * duplicate gone.
 */
export const name = 'a previewed colour committed with no flash-back';
export const scenario = 'blank';
export const widths = [420];

const text = () => document.getElementById('colours')?.textContent ?? '';

export async function check({ click, evaluate }) {
  const problems = [];
  const read = () => evaluate(text);
  const settle = () => evaluate(() => new Promise((r) => setTimeout(r, 150)));

  await evaluate(() => window.__harness.operationsProbe('preview'));
  await settle();
  if ((await read()) !== 'colours blue,blue') return [`the card did not draw as stored: "${await read()}"`];

  await click('#preview');
  await settle();
  if ((await read()) !== 'colours red,red')
    problems.push(`the preview was not drawn on both placements: "${await read()}"`);

  /*
    Every text the line shows from here on, however briefly. An observer is told after the changes
    of a turn, so it reads what each change replaced (`oldValue`, and the text of a node taken out)
    as well as what is there when it is told — a value drawn and replaced in one turn still shows up.
  */
  await evaluate(() => {
    const seen = (window.__previewFrames = []);
    const target = document.getElementById('colours');
    window.__previewWatch = new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue != null) seen.push(record.oldValue);
        for (const node of record.removedNodes) seen.push(node.textContent ?? '');
      }
      seen.push(target.textContent);
    });
    window.__previewWatch.observe(target, {
      subtree: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
    });
  });
  await click('#commit');
  await settle();
  await evaluate(() => window.__harness.operationsLand());
  await settle();
  const frames = await evaluate(() => {
    window.__previewWatch.disconnect();
    return window.__previewFrames;
  });
  const old = frames.filter((frame) => frame.includes('blue'));
  if (old.length)
    problems.push(`the old colour came back between the preview and the write: ${JSON.stringify(frames)}`);
  if ((await read()) !== 'colours red') problems.push(`the written card is not drawn once, in red: "${await read()}"`);
  return problems;
}
