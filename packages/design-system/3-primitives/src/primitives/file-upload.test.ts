/**
 * What a file control reports: the token the host answered for each file picked, the host's refusal
 * said under the control, and the file itself where no host answers or `raw` asks for it.
 */
import './file-upload';

import { answerFileHolds, type FileToken } from '@we/design-utils';
import { afterEach, describe, expect, it } from 'vitest';

type UploadEl = HTMLElement & { raw: boolean; updateComplete: Promise<unknown> };

const removals: (() => void)[] = [];

afterEach(() => {
  for (const remove of removals.splice(0)) remove();
  document.body.replaceChildren();
});

async function upload(raw = false): Promise<{ el: UploadEl; changes: unknown[] }> {
  const el = document.createElement('we-file-upload') as UploadEl;
  el.raw = raw;
  document.body.appendChild(el);
  await el.updateComplete;
  const changes: unknown[] = [];
  el.addEventListener('change', (event) => changes.push((event as CustomEvent).detail));
  return { el, changes };
}

/** Pick `files` through the control's own input, and wait for what it reports. */
async function pick(el: UploadEl, ...files: File[]): Promise<void> {
  const input = el.shadowRoot!.querySelector<HTMLInputElement>('[part="native"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const photo = new File(['x'], 'heron.jpg', { type: 'image/jpeg' });

describe('we-file-upload', () => {
  it('reports the token the host holds the file under', async () => {
    const held: File[] = [];
    removals.push(
      answerFileHolds(document, (file) => {
        held.push(file);
        return Promise.resolve<FileToken>({ fileToken: 't1', name: file.name, type: file.type, size: file.size });
      }),
    );
    const { el, changes } = await upload();
    await pick(el, photo);
    expect(held).toEqual([photo]);
    expect(changes).toEqual([{ fileToken: 't1', name: 'heron.jpg', type: 'image/jpeg', size: 1 }]);
  });

  it('says a refusal under the control, and reports nothing for the refused file', async () => {
    removals.push(answerFileHolds(document, () => Promise.reject(new Error('heron.jpg is too large.'))));
    const { el, changes } = await upload();
    await pick(el, photo);
    expect(changes).toEqual([]);
    expect(el.shadowRoot!.querySelector('[part="error"]')?.textContent).toBe('heron.jpg is too large.');
  });

  it('reports the file itself where no host answers, or where it is raw', async () => {
    const alone = await upload();
    await pick(alone.el, photo);
    expect(alone.changes).toEqual([photo]);

    removals.push(answerFileHolds(document, () => Promise.reject(new Error('never asked'))));
    const raw = await upload(true);
    await pick(raw.el, photo);
    expect(raw.changes).toEqual([photo]);
  });

  it('with forget, reports each pick alone and lists nothing', async () => {
    removals.push(answerFileHolds(document, () => Promise.reject(new Error('never asked'))));
    const { el, changes } = await upload(true);
    (el as UploadEl & { forget: boolean; multiple: boolean }).forget = true;
    (el as UploadEl & { multiple: boolean }).multiple = true;
    const fern = new File(['y'], 'fern.jpg', { type: 'image/jpeg' });
    await pick(el, photo);
    await pick(el, fern);
    expect(changes).toEqual([[photo], [fern]]);
    expect(el.shadowRoot!.querySelector('[part="file-list"]')).toBeNull();
  });
});
