/**
 * The empty tile and its hover overlay.
 *
 * The overlay is translucent, so the tile's own placeholder glyph showed through it and sat behind the
 * upload icon as a second, fainter mark. The fix is a class the stylesheet hides while the overlay is
 * up, so the tests pin both halves: the empty tile carries the class, a filled one has no placeholder,
 * and the stylesheet hides that class on hover, focus and drag.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { EditableImage } from './EditableImage.solid';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

function mount(src?: string) {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <EditableImage src={src} uploadLabel="Add image" placeholderIcon="user" />, host);
  return host;
}

describe('EditableImage', () => {
  it('marks the empty tile’s own glyph so the overlay can hide it', () => {
    const root = mount();
    const placeholder = root.querySelector('.editable-image__placeholder');
    expect(placeholder).not.toBeNull();
    expect(placeholder!.querySelector('we-icon')).not.toBeNull();
  });

  it('has no placeholder once there is an image', () => {
    const root = mount('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    expect(root.querySelector('.editable-image__placeholder')).toBeNull();
  });

  it('hides the placeholder wherever the overlay shows', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/media/EditableImage/EditableImage.scss'), 'utf8');
    for (const state of [':hover', ':focus-visible']) {
      expect(css).toContain(`.editable-image${state} .editable-image__placeholder`);
    }
    expect(css).toContain('.editable-image--dragging .editable-image__placeholder');
    expect(css).toMatch(/\.editable-image--dragging \.editable-image__placeholder\s*\{\s*opacity: 0;/);
  });
});
