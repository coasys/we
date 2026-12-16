/**
 * Each kind of callout is drawn in its own colour family, so none is left without a fill or border.
 */
import { render } from 'solid-js/web';
import { describe, expect, it } from 'vitest';

import { CalloutDisplay } from '../src/components/CalloutBlock/CalloutDisplay';

describe('CalloutDisplay', () => {
  it.each([
    ['info', 'accent'],
    ['warning', 'warning'],
    ['error', 'danger'],
    ['success', 'success'],
  ])('draws the %s callout from the %s family', (variant, family) => {
    const host = document.createElement('div');
    const dispose = render(() => <CalloutDisplay text="Read this" variant={variant} icon={undefined} />, host);
    const drawn = host.innerHTML;
    expect(drawn).toContain(`--we-color-${family}-100`);
    expect(drawn).toContain(`--we-color-${family}-300`);
    dispose();
  });
});
