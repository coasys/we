/**
 * The page in words, as `look_at_page` gives it to the assistant: what draws, in reading order, and
 * the faults a person would see at once. Each fault is planted, and a sound page has none.
 */
export const name = 'the assistant reads the page as it is drawn';
export const scenario = 'security:self-firing-events';
export const widths = [1000];

const SOUND = `
  <div style="padding:32px;display:flex;flex-direction:column;gap:200px">
    <div style="font-size:28px">Our street</div>
    <div style="display:flex;gap:12px"><span>Ladder</span><we-button text="Borrow"></we-button></div>
    <we-input placeholder="Find something"></we-input>
  </div>`;

export async function check({ call }) {
  const problems = [];
  const expect = (said, what) => said || problems.push(what);

  const sound = await call('pageLookProbe', SOUND);
  expect(sound.problems.length === 0, `a sound page is faulted: ${sound.problems.join(' ')}`);
  expect(sound.outline.includes('# "Our street"'), 'large type is not marked');
  expect(/"Ladder" \| \[button "Borrow"\]/.test(sound.outline), `a row is not one line: ${sound.outline}`);
  expect(sound.outline.includes('[field "Find something"]'), 'a field is not named');
  expect(sound.restored, 'the page is left narrowed');

  // A button's words are judged by the button's own colours, not by the page's round it.
  const dark = await call(
    'pageLookProbe',
    '<div style="background:#111;color:#111;padding:300px 40px"><we-button variant="outline" bg="#ffffff" color="#222222">Read me</we-button></div>',
  );
  expect(!dark.problems.some((p) => /Read me/.test(p)), `a clear button is called faint: ${dark.problems.join(' ')}`);

  const planted = [
    [
      '<p style="padding:300px 40px"><we-button variant="outline" bg="#ffffff" color="#eeeeee">Pale words</we-button></p>',
      /Hard to read.*Pale words/,
    ],
    [
      '<p style="padding:300px 40px">Words<we-button label="Borrow"></we-button></p>',
      /nothing in it: one called "Borrow"/,
    ],
    ['<p style="padding:300px 40px;color:#eee">Faint words</p>', /Hard to read.*Faint words/],
    ['<p style="padding:300px 0">At the edge</p>', /left edge.*At the edge/],
    ['<p style="padding:40px">One line</p>', /top \d+% of the page/],
    ['<div></div>', /The page is empty/],
    [
      '<div style="padding:300px 40px"><div style="width:600px;text-align:right">Too wide for a phone</div></div>',
      /On a phone: Wider than the page.*Too wide/,
    ],
  ];
  for (const [html, fault] of planted) {
    const read = await call('pageLookProbe', html);
    expect(
      read.problems.some((p) => fault.test(p)),
      `${fault} was not said of ${html}: ${JSON.stringify(read.problems)}`,
    );
  }
  return problems;
}
