/**
 * A space's picture, set from its header: a file chosen, the crop saved, and both steps run.
 *
 * The header's control prepares the picture through the host (`spaceSettings.prepareSpaceImage`) and
 * then writes it with the space's operation (`ops.core.setSpaceImage`), on the gesture the Save press
 * gave it. Either step refused leaves the picture as it was and says nothing, so the case asks for
 * each by name.
 */
export const name = 'a space picture chosen in its header is prepared and written';
export const scenario = 'space:picture';
export const widths = [720];

// A 1×1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

export async function check({ upload, click, recorded, note }) {
  const problems = [];
  await upload('input[type="file"]', { name: 'me.png', mimeType: 'image/png', base64: PNG });
  await click('we-modal we-button:has-text("Save")');
  await new Promise((resolve) => setTimeout(resolve, 800));
  const steps = await recorded('__spacePicture');
  const prepared = steps.find((s) => s.step === 'prepare');
  const ran = steps.find((s) => s.step === 'run');
  if (!prepared) problems.push('saving the crop never asked the host to prepare the picture');
  else if (prepared.detail.field !== 'avatar' || !prepared.detail.isFile)
    problems.push(`the host was asked for ${JSON.stringify(prepared.detail)}`);
  if (!ran) problems.push('the prepared picture was never written: ops.core.setSpaceImage did not run');
  else if (ran.detail.name !== 'core.setSpaceImage' || ran.detail.space !== 'space-1' || !ran.detail.image)
    problems.push(`the operation ran as ${JSON.stringify(ran.detail)}`);
  note(`steps: ${steps.map((s) => s.step).join(', ') || 'none'}`);
  return problems;
}
