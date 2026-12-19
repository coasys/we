import { readFile } from 'node:fs/promises';

import { pixelDiff } from './pixelDiff.mjs';

/**
 * A render against a same-sized target, pixel by pixel, in a page of an open browser (any page: it
 * only borrows the canvas). `pixelDiff`'s source is passed in, so the counting that is unit-tested is
 * the counting that runs. Returns `{ error }` for images of different sizes, else the count, its
 * share, the bounding box and `image`, the render as base64 PNG with each differing pixel magenta.
 */
export async function diffImages(page, renderPath, targetPath) {
  const [render, target] = await Promise.all([toDataUri(renderPath), toDataUri(targetPath)]);
  return page.evaluate(
    async ([renderUri, targetUri, source]) => {
      const diff = new Function(`return (${source})`)();
      const read = async (uri) => {
        const bitmap = await createImageBitmap(await (await fetch(uri)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        return {
          canvas,
          ctx,
          width: bitmap.width,
          height: bitmap.height,
          data: ctx.getImageData(0, 0, bitmap.width, bitmap.height),
        };
      };
      const [r, t] = await Promise.all([read(renderUri), read(targetUri)]);
      if (r.width !== t.width || r.height !== t.height)
        return {
          error: `target is ${t.width}×${t.height}, render ${r.width}×${r.height}: capture it at the same viewport and scale`,
        };
      const { count, share, box, mask } = diff(r.data.data, t.data.data, r.width);
      const marked = r.data;
      for (let p = 0; p < mask.length; p += 1) if (mask[p]) marked.data.set([255, 0, 255, 255], p * 4);
      r.ctx.putImageData(marked, 0, 0);
      const bytes = new Uint8Array(await (await r.canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { count, share, box, image: btoa(binary) };
    },
    [render, target, pixelDiff.toString()],
  );
}

async function toDataUri(path) {
  return `data:image/png;base64,${(await readFile(path)).toString('base64')}`;
}
