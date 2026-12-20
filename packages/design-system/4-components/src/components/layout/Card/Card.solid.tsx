export type * from './Card.types';
import { componentChain, SURFACE_BACKDROP, SURFACE_BACKDROP_VALUE, SURFACE_BACKDROP_VAR } from '@we/tokens';

import { createLayoutComponent } from '../createLayoutComponent';
import type { CardProps } from './Card.types';

const render = createLayoutComponent<CardProps>({
  /*
    A Card is a surface — said once, the way `we-modal` says it in COMPONENT_CASCADE, rather than
    once per axis. This was three raw `var()` chains, then three family names, and both were the
    same statement repeated because layer 4 had no way to make it.
  */
  family: 'surface',
  name: 'card',
  defaults: {
    // Not a family axis: shadow has no group, so a theme reaches it through this one variable.
    shadow: 'var(--we-theme-shadow, none)',
  },
  ownKeys: ['direction', 'variant', 'size'],
  // eslint-disable-next-line solid/reactivity -- read inside the layout factory's memo and JSX, not here
  themedAs: (props) => ({ variant: props.variant, size: props.size }),
  // eslint-disable-next-line solid/reactivity -- a callback the layout factory calls with the props, not a component
  direction: (props) => props.direction ?? 'column',
  finalizeStyle: (style, props) => {
    // Apply surface opacity to background only (not element content) when bg is set
    // and the caller hasn't explicitly set opacity.
    if (props.opacity === undefined) {
      // On the colour alone: the image a surface wears (a theme's surface image, a gradient bg) is
      // its own layer and must not go through color-mix, which takes colours only. This read
      // `background`, which nothing writes any more, so the theme's surface opacity never reached a
      // card at all.
      const styleRecord = style as Record<string, unknown>;
      const bgColor = styleRecord['background-color'] as string | undefined;
      if (bgColor) {
        styleRecord['background-color'] =
          `color-mix(in srgb, ${bgColor} calc(var(--we-theme-surface-opacity, 1) * 100%), transparent)`;
        // The theme's glass for cards, else its surface blur, else no filter at all (blur(0px) still
        // makes a layer and greys the card's text); a node's own backdropFilter is kept.
        if (props.backdropFilter === undefined) {
          styleRecord[SURFACE_BACKDROP_VAR] = SURFACE_BACKDROP_VALUE;
          styleRecord['backdrop-filter'] = componentChain('card', 'glass', props.variant || null, SURFACE_BACKDROP);
        }
      }
    }
    return style;
  },
});

/** @superclass DesignSystemElement */
export function Card(allProps: CardProps) {
  return render(allProps);
}
