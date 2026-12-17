import { describe, expect, it } from 'vitest';

import { withDisplay } from './display';
import { grainTile, TEXTURE_ATTRIBUTE, TEXTURE_VARS, textureProblem, textureVars } from './texture';
import { applyThemeVars, clearThemeVars } from './themeStyles';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('a theme’s texture', () => {
  it('is grain drawn from numbers, or an image the theme carries', () => {
    expect(textureProblem({ grain: 0.4 })).toBeNull();
    expect(textureProblem({ image: PNG })).toBeNull();
    expect(textureProblem({})).toMatch(/grain .* or an image/);
    expect(textureProblem({ grain: 0 })).not.toBeNull();
  });

  it('never fetches, and never carries a document', () => {
    expect(textureProblem({ image: 'https://example.com/grain.png' })).not.toBeNull();
    expect(textureProblem({ image: 'data:image/svg+xml;base64,PHN2Zz4=' })).not.toBeNull();
    expect(textureVars({ image: 'https://example.com/grain.png' })).toEqual({});
  });

  it('refuses an image too large to sync to everybody', () => {
    const big = `data:image/png;base64,${'A'.repeat(400 * 1024)}`;
    expect(textureProblem({ image: big })).toMatch(/256 KB/);
  });

  it('writes the layer’s variables, multiplied in at half strength unless it says otherwise', () => {
    const vars = textureVars({ image: PNG, size: 180 });
    expect(vars[TEXTURE_VARS.image]).toBe(`url("${PNG}")`);
    expect(vars[TEXTURE_VARS.size]).toBe('180px');
    expect(vars[TEXTURE_VARS.blend]).toBe('multiply');
    expect(vars[TEXTURE_VARS.opacity]).toBe('0.5');
    expect(textureVars({ grain: 1, blend: 'overlay', opacity: 3 })[TEXTURE_VARS.opacity]).toBe('1');
  });

  it('draws grain as an SVG noise tile holding nothing but its numbers', () => {
    const svg = atob(grainTile(0.5, 1, 200).split(',')[1]);
    expect(svg).toContain('feTurbulence');
    expect(svg).not.toMatch(/href|script|<image|url\((?!#g\))/);
  });

  it('marks the root it is applied to, and unmarks it when the theme goes or has none', () => {
    const root = document.createElement('div');
    document.body.append(root);
    applyThemeVars(root, { texture: { grain: 0.5 } });
    expect(root.hasAttribute(TEXTURE_ATTRIBUTE)).toBe(true);
    expect(root.style.getPropertyValue(TEXTURE_VARS.image)).toMatch(/^url\("data:image\/svg\+xml;base64,/);
    applyThemeVars(root, {});
    expect(root.hasAttribute(TEXTURE_ATTRIBUTE)).toBe(false);
    expect(root.style.getPropertyValue(TEXTURE_VARS.image)).toBe('');
    applyThemeVars(root, { texture: { grain: 0.5 } });
    clearThemeVars(root);
    expect(root.hasAttribute(TEXTURE_ATTRIBUTE)).toBe(false);
    root.remove();
  });

  it('is taken away for somebody who asked for more contrast', () => {
    const seen = withDisplay({ texture: { grain: 0.5 } }, {
      side: 'light',
      contrast: 'more',
      textSize: 1,
      density: 'normal',
      motion: 'full',
    } as never);
    expect(seen.texture).toBeUndefined();
  });
});
