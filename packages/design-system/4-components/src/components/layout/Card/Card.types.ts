import type { LayoutProps } from '@we/design-utils/solid';
import type { ComponentSizeName } from '@we/tokens';

export type CardProps = LayoutProps & {
  direction?: 'row' | 'column';
  /**
   * A kind of card the theme names: `components.card.variants.<name>` (`'feature'`, `'stat'`), its
   * fill, border, radius, padding, shadow, type and states ahead of the card's own. A name the theme
   * does not give draws the plain card.
   */
  variant?: string;
  /** A size of card: `components.card.sizes.<xs…xl>`, ahead of the card's own keys and behind a variant's. */
  size?: ComponentSizeName;
};
