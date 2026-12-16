/**
 * The assistant's top: the space's picture, name and description, a pencil for an admin, and none of
 * it running into the people and the call — over a new space and in the panel.
 */
export const name = "the assistant's top: picture, name, description and pencil";
export const scenario = 'assistant:top';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  const frames = await evaluate(() =>
    [...document.querySelectorAll('we-avatar')].map((avatar) => {
      const box = (el) => el.getBoundingClientRect().toJSON();
      // Up to the frame the header is drawn in: the first ancestor holding the people too.
      let frame = avatar.parentElement;
      while (frame && !(frame.textContent ?? '').includes('here')) frame = frame.parentElement;
      const texts = [...frame.querySelectorAll('we-text')]
        .filter((t) => !(t.textContent ?? '').includes('here'))
        .map((t) => ({ text: t.textContent.trim(), ...box(t) }));
      const pencil = [...frame.querySelectorAll('we-button')].find((b) => b.label === 'Edit the space');
      const people = [...frame.querySelectorAll('we-text, span')].find(
        (t) => (t.textContent ?? '').trim() === '0 here',
      );
      return {
        avatar: box(avatar),
        texts,
        pencil: pencil ? box(pencil) : null,
        rightStart: people ? box(people).left : Infinity,
        width: box(frame).width,
      };
    }),
  );
  if (frames.length !== 2) problems.push(`${frames.length} headers, not 2`);
  for (const f of frames) {
    const [nameText, description] = f.texts;
    if (!nameText || nameText.text !== 'Riverside Book Club') problems.push(`${f.width}px: name is ${nameText?.text}`);
    if (!description) problems.push(`${f.width}px: no description`);
    else {
      if (description.height > 24)
        problems.push(`${f.width}px: description takes ${description.height}px, not one line`);
      if (description.left < f.avatar.right) problems.push(`${f.width}px: description is not beside the picture`);
    }
    if (!f.pencil) problems.push(`${f.width}px: no pencil for an admin`);
    else {
      // Right after the words, and clear of the people and the call.
      const wordsEnd = Math.max(...f.texts.map((t) => t.right));
      if (f.pencil.left < wordsEnd) problems.push(`${f.width}px: the pencil overlaps the words`);
      if (f.pencil.left - wordsEnd > 24)
        problems.push(`${f.width}px: the pencil is ${f.pencil.left - wordsEnd}px from the words`);
      if (f.pencil.right > f.rightStart) problems.push(`${f.width}px: the pencil runs into the people and the call`);
    }
  }
  await screenshot('assistant-top');
  return problems;
}
