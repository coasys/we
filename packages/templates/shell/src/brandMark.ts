import type { SchemaNode } from '@we/schema-shared';
import { BRAND_NAME } from '@we/template-kit';

/**
 * The app's mark: WE's own, drawn through the theme's gradient — or, while an app in use brings its own
 * brand (`appearance.brand`), that app's, drawn as it is.
 *
 * One fragment for every place the shell shows its mark, so a whitelabelled app changes them all and
 * none of them is left saying WE. The gradient is WE's mark's alone: a brand's mark carries its own
 * colours, and masking it with the theme's would repaint it.
 *
 * `wordmark` prefers the brand's wordmark where it has one, for the places with room for the name.
 */
export function brandMark(options: {
  width: string;
  height: string;
  gradient: string;
  wordmark?: boolean;
}): SchemaNode {
  const own = options.wordmark
    ? 'appearance.brand.wordmark ? appearance.brand.wordmark : appearance.brand.mark'
    : 'appearance.brand.mark';
  return {
    type: 'we-image',
    props: {
      src: { $: `appearance.brand.active && (${own}) ? ${own} : '/we-text.svg'` },
      alt: { $: BRAND_NAME },
      width: options.width,
      height: options.height,
      gradient: { $: `appearance.brand.active && (${own}) ? '' : '${options.gradient}'` },
    },
  };
}
