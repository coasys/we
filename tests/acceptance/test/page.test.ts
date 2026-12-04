// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';

import { withHelpers } from '../src/drivers/page.ts';

/** Runs a body in the page with the helpers in scope, as the harness build's `eval` does. */
const run = (body: string): unknown => new Function(withHelpers(body))();

describe('pressing a control', () => {
  beforeEach(() => {
    // This DOM lays nothing out, and the helpers only act on what takes up room.
    Element.prototype.getBoundingClientRect = () => ({ width: 10, height: 10 }) as DOMRect;
  });

  it('answers with the words the control had, when the press empties it', () => {
    document.body.innerHTML = '<button type="button">Continue</button>';
    const button = document.querySelector('button')!;
    let presses = 0;
    button.addEventListener('click', () => {
      presses += 1;
      button.textContent = '';
    });
    // An empty answer reads as no press to the caller, which then presses again.
    expect(run("return h.press('Continue');")).toBe('Continue');
    expect(presses).toBe(1);
  });
});
