/**
 * The layer a theme's texture is drawn in: the attribute that marks a root as carrying one, and the
 * variables the layer reads. The theme writes them (`texture.ts` in @we/themes); the rule that draws
 * the layer is generated from these names (`generateTextureCSS`), so neither side spells them twice.
 *
 * The layer is a pseudo-element over the whole of the themed root, out of the way of the pointer, and
 * it holds still while the root's content scrolls under it: the grain is the page's, not the
 * paragraph's. `isolation` keeps the blend to the root, so a textured template does not darken the
 * app around it.
 */
export const TEXTURE_ATTRIBUTE = 'data-we-texture';

export const TEXTURE_VARS = {
  image: '--we-texture-image',
  size: '--we-texture-size',
  blend: '--we-texture-blend',
  opacity: '--we-texture-opacity',
} as const;
