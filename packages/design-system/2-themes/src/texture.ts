/**
 * A texture a theme lays over everything it themes: the grain of paper, the tooth of print.
 *
 * Not a surface image. `surfaceImages` paint *under* content, one kind of surface at a time; a
 * texture lies *over* the whole themed area, photographs and type included, which is what makes a
 * page read as printed rather than lit. It never takes the pointer.
 *
 * ## Where its pixels come from
 *
 * A theme comes from other people, so nothing here is fetched: a URL would report who opened the
 * space, from where and when (the reason `sanitiseCss` drops `url()`). A texture is either
 *
 * - **grain**, drawn here from numbers alone: an SVG noise filter this file writes, with nothing a
 *   theme supplies inside it but two clamped numbers; or
 * - **an image the theme carries**, as a `data:` URL of a PNG, WebP or JPEG, as `fontFaces` carries
 *   its fonts. SVG is refused: an SVG is a document, and could carry what an image cannot.
 *
 * ## How it is drawn
 *
 * `applyThemeVars` writes the variables below and marks the themed root `data-we-texture`; one rule
 * in the token stylesheet draws the layer (see `generateTextureCSS` in @we/tokens). So the document root and
 * a scoped template are textured the same way, and a root with no texture carries no layer at all.
 *
 * Asking for more contrast drops the texture: it is a veil over the text, however faint.
 */
import { TEXTURE_ATTRIBUTE, TEXTURE_VARS } from '@we/tokens';

export { TEXTURE_ATTRIBUTE, TEXTURE_VARS };

export interface TextureSetting {
  /** Procedural grain, 0–1: how strong the noise is. Ignored when `image` is given. */
  grain?: number;
  /** How fine the grain is, 0.3–3 (1 is newsprint). */
  grainScale?: number;
  /** A tile the theme carries: a PNG, WebP or JPEG as a base64 `data:` URL, at most 256 KB. */
  image?: string;
  /** The tile's size in px (it repeats). Defaults to 180 for an image, 220 for grain. */
  size?: number;
  /** How it mixes with what is under it. Defaults to `multiply`, the way ink sits in paper. */
  blend?: TextureBlend;
  /** 0–1. Defaults to 0.5. */
  opacity?: number;
}

export const TEXTURE_BLENDS = ['multiply', 'screen', 'overlay', 'soft-light', 'normal'] as const;
export type TextureBlend = (typeof TEXTURE_BLENDS)[number];

export const MAX_TEXTURE_BYTES = 256 * 1024;

const IMAGE_DATA_URL = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Why a texture cannot be used, or null when it can. */
export function textureProblem(texture: TextureSetting): string | null {
  if (texture.image !== undefined) {
    if (!IMAGE_DATA_URL.test(texture.image)) return 'a texture image is a PNG, WebP or JPEG as a base64 data: URL';
    if (texture.image.length * 0.75 > MAX_TEXTURE_BYTES) return 'a texture image is at most 256 KB';
  } else if (!(typeof texture.grain === 'number' && texture.grain > 0)) {
    return 'a texture is grain (a number above 0) or an image';
  }
  if (texture.blend !== undefined && !(TEXTURE_BLENDS as readonly string[]).includes(texture.blend))
    return `blend is one of ${TEXTURE_BLENDS.join(', ')}`;
  return null;
}

/** The grain as an SVG noise tile, from its two numbers. Nothing else goes into the document. */
export function grainTile(grain: number, scale = 1, size = 220): string {
  const frequency = (0.9 * clamp(scale, 0.3, 3)).toFixed(3);
  const amount = clamp(grain, 0, 1);
  // Noise to grey, then its alpha raised to the grain: light grain is sparse specks, strong is dense.
  const slope = (0.35 + 0.9 * amount).toFixed(3);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" stitchTiles="stitch"/>` +
    `<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.8 0 0 0 -0.6"/>` +
    `<feComponentTransfer><feFuncA type="linear" slope="${slope}"/></feComponentTransfer></filter>` +
    `<rect width="100%" height="100%" filter="url(#g)"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

/** The variables a texture writes, or none when it has a problem or there is none. */
export function textureVars(texture: TextureSetting | undefined): Record<string, string> {
  if (!texture || textureProblem(texture)) return {};
  const size = clamp(Math.round(texture.size ?? (texture.image ? 180 : 220)), 16, 1024);
  const src = texture.image ?? grainTile(texture.grain ?? 0, texture.grainScale, size);
  return {
    [TEXTURE_VARS.image]: `url("${src}")`,
    [TEXTURE_VARS.size]: `${size}px`,
    [TEXTURE_VARS.blend]: texture.blend ?? 'multiply',
    [TEXTURE_VARS.opacity]: String(clamp(texture.opacity ?? 0.5, 0, 1)),
  };
}

/** An image a theme may carry: one it holds as a `data:` URL, so it is never fetched. */
const CARRIED_IMAGE = /^url\(\s*["']?data:image\/(png|webp|jpeg|gif|avif|svg\+xml)[;,][^"')]*["']?\s*\)$/i;

/**
 * A comma-separated list of layers, each a CSS gradient or an image the theme carries as a `data:`
 * URL — a photograph behind a design's page, a paper scan under its cards. Any other URL would
 * report who opened the theme, so a list holding one is refused whole.
 */
export function isImageList(value: string): boolean {
  const layers = splitTopLevel(value);
  return (
    layers.length > 0 &&
    layers.every(
      (layer) =>
        /^(repeating-)?(linear|radial|conic)-gradient\(/i.test(layer) ||
        (CARRIED_IMAGE.test(layer) && layer.length * 0.75 <= MAX_TEXTURE_BYTES),
    )
  );
}

/** Split on commas outside parentheses. */
function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts.filter(Boolean);
}
