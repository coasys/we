/**
 * One bar, three uses that are not Arkhive's: a chat composer with voice notes (no camera on the
 * button, so a tap does nothing but a hold speaks), a field-notes logger that only takes photos (no
 * field, no button, the paperclip opens the camera), and a comment box that forbids media (a field
 * and nothing else until something is typed).
 */
export const name = 'Capture bar: a chat composer, a photo logger and a comment box from one component';
export const scenario = 'capture:uses';
export const widths = [390];

export async function check({ evaluate, screenshot }) {
  await screenshot('capture-bar-uses');
  const m = await evaluate(() => {
    const read = (sel) => {
      const bar = document.querySelector(`${sel} .we-capture-bar`);
      return {
        clip: Boolean(bar.querySelector('.we-capture-bar__clip')),
        field: bar.querySelector('textarea')?.placeholder ?? null,
        hint: bar.querySelector('.we-capture-bar__hint')?.textContent ?? null,
        button: bar.querySelector('.we-capture-bar__go')?.getAttribute('aria-label') ?? null,
        accept: bar.querySelector('input[multiple]').accept,
      };
    };
    return { chat: read('.use-chat'), field: read('.use-field'), comment: read('.use-comment') };
  });
  const problems = [];
  const expect = (what, got, want) =>
    got !== want && problems.push(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  expect('chat button', m.chat.button, 'Hold to speak');
  expect('chat field', m.chat.field, 'Message');
  expect('chat paperclip accepts', m.chat.accept, '');
  expect('photo logger field', m.field.field, null);
  expect('photo logger button', m.field.button, null);
  expect('photo logger hint', m.field.hint, 'Attach a photo or a file');
  expect('photo logger accepts', m.field.accept, 'image/*');
  expect('comment paperclip', m.comment.clip, false);
  expect('comment button', m.comment.button, null);
  expect('comment field', m.comment.field, 'Add a comment');
  return problems;
}
