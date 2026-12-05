// @vitest-environment jsdom
/**
 * `document.focusInto`, the intent a lane taking focus back goes through: the selected row before
 * the first control, and an answer of false while nothing inside can take it, so the store looks
 * again rather than giving up.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createBrowserPlatform } from '../src/shared/platform/browser';

const page = createBrowserPlatform().document;

// jsdom lays nothing out, so everything would read as undrawn.
beforeAll(() => {
  HTMLElement.prototype.checkVisibility = () => true;
});
afterEach(() => void (document.body.innerHTML = ''));

function lane(html: string): HTMLElement {
  document.body.innerHTML = `<div><section>${html}</section></div>`;
  return document.querySelector('section')!;
}

describe('focusInto', () => {
  it('lands on the selected row, ahead of the first control', () => {
    const el = lane('<button>Add</button><button aria-selected="true">Chosen</button>');
    expect(page.focusInto(el)).toBe(true);
    expect(document.activeElement?.textContent).toBe('Chosen');
  });

  it('lands on the first control where nothing is selected', () => {
    const el = lane('<p>Rows</p><button>Add</button><button>More</button>');
    expect(page.focusInto(el)).toBe(true);
    expect(document.activeElement?.textContent).toBe('Add');
  });

  it('answers false while the lane is held inert, and takes it once let go', () => {
    const el = lane('<button>Add</button>');
    el.parentElement!.setAttribute('inert', '');
    expect(page.focusInto(el)).toBe(false);
    expect(document.activeElement).toBe(document.body);

    el.parentElement!.removeAttribute('inert');
    expect(page.focusInto(el)).toBe(true);
    expect(document.activeElement?.textContent).toBe('Add');
  });

  it('answers false where nothing inside takes focus yet', () => {
    expect(page.focusInto(lane('<p>Still loading</p>'))).toBe(false);
  });
});
