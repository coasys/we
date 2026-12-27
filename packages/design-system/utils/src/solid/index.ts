import type { DesignSystemProps } from '@we/design-types';
import type { Accessor } from 'solid-js';
import { JSX } from 'solid-js';

import {
  buildLayoutStyles as buildLayoutStylesNeutral,
  buildStateFragmentStyles,
  buildTierFragmentStyles,
  CSS_PROP_TO_VAR_SUFFIX,
  type CSSStyleObject,
  CURRENT_ATTR,
  CURRENT_LOOK,
  type Dividers,
  getBgImageAttrs as getBgImageAttrsNeutral,
  GROUP_HOVER_ATTR,
  HOVER_GROUP_ATTR,
  TIER_PROP_KEYS,
  tierBagOf,
  tierKeys,
  toInteractiveVars,
  warnIfUnsurfaced,
  watchHoverGroups,
  withBorderSides,
  withBoxSidesFilled,
  withRestingShadow,
} from '../index';

// Re-export neutral pieces consumed unchanged elsewhere (e.g. app-framework's dsInterop
// stylesheet reads INTERACTIVE_SPECS). Keeps `@we/design-utils/solid` a stable surface even
// though the definitions now live in the framework-neutral core.
export { INTERACTIVE_SPECS, TIER_PROP_KEYS, tierKeys, tierRulesCSS } from '../index';
export type { CSSStyleObject } from '../index';

export type MaybeAccessor<T> = T | Accessor<T>;

/**
 * A set of props to spread onto a `we-*` element, each delivered as a property.
 *
 * Solid assigns a computed prop on a custom element as a LOWERCASED property, and a spread is
 * computed by nature: `{...{ textTransform: 'uppercase' }}` sets `el.texttransform`, which the
 * element never reads, and the value is dropped without a trace. Only keys whose name is already
 * lowercase — `variant`, `color` — survived, which is how the shared label styles lost their
 * capitals and tracking in every hand-written panel. A `prop:` key is assigned as written, so
 * `{...weProps(SECTION_LABEL_PROPS)}` delivers every key. `check:we-props` refuses any other spread.
 */
export function weProps<T extends Record<string, unknown>>(props: T): { [K in keyof T as `prop:${K & string}`]: T[K] } {
  return Object.fromEntries(Object.entries(props).map(([key, value]) => [`prop:${key}`, value])) as never;
}

export function toValue<T>(v: MaybeAccessor<T>): T {
  return typeof v === 'function' ? (v as Accessor<T>)() : v;
}

export type LayoutProps = Omit<DesignSystemProps, 'direction'> & {
  reverse?: boolean;
  /**
   * A rule between every two children, in the theme's divider (`components.divider`): `true`, the
   * line's style, `'dashed'`, `'dotted'`, `'double'`, or a divider variant the theme names
   * (`'strong'`, drawn with `components.divider.variants.strong`). See `dividersSheet`.
   */
  dividers?: Dividers;
  styles?: JSX.CSSProperties;
} & Omit<JSX.HTMLAttributes<HTMLDivElement>, 'style'>;

// Solid binding over the neutral style builder. The computation lives in @we/design-utils's
// core (framework-agnostic, kebab-case output); this wrapper only re-types the result as
// Solid's JSX.CSSProperties so consuming .solid.tsx components keep their exact prior types.
// A React/Vue binding is the same one-liner over the same core function.
export function buildLayoutStyles(props: LayoutProps, direction: 'row' | 'column'): JSX.CSSProperties {
  return buildLayoutStylesNeutral(props, direction);
}

export function getBgImageAttrs(
  props: Pick<LayoutProps, 'bgImage' | 'bgImageOpacity'>,
): Record<string, string | undefined> {
  return getBgImageAttrsNeutral(props);
}

// ────────────────────────────────────────────
// State props (hover, active, focus) — Solid accessor binding
//
// The pure fragment/var computation lives in the neutral core (buildStateFragmentStyles,
// toInteractiveVars); this hook is the genuinely Solid-shaped part — it takes a reactive
// baseStyle accessor and returns a reactive `style` thunk plus the gating attribute.
// ────────────────────────────────────────────

export interface StatePropsResult {
  style: () => JSX.CSSProperties;
  attrs: JSX.HTMLAttributes<HTMLDivElement>;
  /** Attach to the element, so an unsurfaced responsive prop can say so in development. */
  checkSurface: (el: Element) => void;
}

/**
 * Variant props — the states, and now the breakpoint tiers.
 *
 * Both are the same mechanism: a partial prop bag that applies under a condition the *stylesheet*
 * can test, so the values move out of the inline style into `--we-ds-*` custom properties and a
 * rule picks the winner. That is why tiers cost almost nothing to add here — `@container` is
 * another condition alongside `:hover`, and the plumbing was already built.
 *
 * The two axes stay independent: a tier sets base values at that width, a state applies at every
 * width. See `DesignSystemProps.mdUpProps` for why they do not cross.
 */
export function useStateProps(
  baseStyle: Accessor<JSX.CSSProperties>,
  props: LayoutProps,
  direction: 'row' | 'column',
  /** What a breakpoint's own props add beyond the design system's, such as a grid's tracks. */
  ownTierStyle?: (bag: Record<string, unknown>) => CSSStyleObject,
): StatePropsResult {
  const bagOf = (key: string) => {
    const bag = (props as Record<string, unknown>)[key] as Partial<DesignSystemProps> | undefined;
    return bag && Object.keys(bag).length > 0 ? bag : undefined;
  };

  /*
    Each state's bag, by the prefix its variables are written under. Being current with no bag of its
    own takes the theme's look for a chosen item (see `CURRENT_LOOK`), so `current` alone is enough.
  */
  const STATES = [
    ['groupHover-', 'groupHoverProps'],
    ['hover-', 'hoverProps'],
    ['current-', 'currentProps'],
    ['focus-', 'focusProps'],
    ['active-', 'activeProps'],
    ['disabled-', 'disabledProps'],
  ] as const;
  const stateBag = (key: (typeof STATES)[number][1]) =>
    bagOf(key) ?? (key === 'currentProps' && props.current ? CURRENT_LOOK : undefined);
  const hasState = () => STATES.some(([, key]) => stateBag(key) !== undefined);
  const hasTier = () => tierKeys.some((key) => bagOf(key) !== undefined);
  const hasAny = () => hasState() || hasTier();

  const attrs: JSX.HTMLAttributes<HTMLDivElement> = {};
  // Two gates, because the stylesheet has two sets of rules and an element with only one kind of
  // variant should not pay for the other. Both share the base declarations — see dsInterop.
  Object.defineProperty(attrs, 'data-we-interactive', {
    get: () => (hasState() ? '' : undefined),
    enumerable: true,
  });
  Object.defineProperty(attrs, 'data-we-responsive', {
    get: () => (hasTier() ? '' : undefined),
    enumerable: true,
  });
  // The flags the group and current states match on, the same names the Lit primitives write.
  const flag = (name: string, on: () => unknown) =>
    Object.defineProperty(attrs, name, { get: () => (on() ? '' : undefined), enumerable: true });
  flag(HOVER_GROUP_ATTR, () => props.hoverGroup);
  flag(GROUP_HOVER_ATTR, () => bagOf('groupHoverProps'));
  flag(CURRENT_ATTR, () => props.current);
  Object.defineProperty(attrs, 'aria-current', {
    get: () => (props.current ? 'true' : undefined),
    enumerable: true,
  });
  if ((props.hoverGroup || props.groupHoverProps) && typeof document !== 'undefined') watchHoverGroups(document);

  const style = () => {
    const base = baseStyle() as unknown as CSSStyleObject;
    if (!hasAny()) return base as unknown as JSX.CSSProperties;

    // Move every interactive-surface property from a direct inline declaration to a
    // --we-ds-* custom property, so the stylesheet's state rules (which fall back through
    // --we-ds-{state}-x -> --we-ds-x -> a safe CSS default) can apply them without JS
    // re-deriving the merged style on every pointer/focus event.
    const withoutInteractiveProps: CSSStyleObject = { ...base };
    for (const cssProp of CSS_PROP_TO_VAR_SUFFIX.keys())
      delete (withoutInteractiveProps as Record<string, unknown>)[cssProp];

    const baseVars = toInteractiveVars('', withBorderSides(base));
    // Which state wins where several are true is the stylesheet's order (dsInterop), not this one's.
    const stateVars: CSSStyleObject = {};
    for (const [prefix, key] of STATES) {
      const bag = stateBag(key);
      if (!bag) continue;
      Object.assign(
        stateVars,
        toInteractiveVars(
          prefix,
          withBorderSides(
            buildStateFragmentStyles(withRestingShadow(withBoxSidesFilled(bag, [props]), props), direction),
            base,
          ),
        ),
      );
    }

    /*
      Tier values, as `--we-ds-{tier}-*`.

      Order does not matter here the way it does for the states: these are values, not competing
      declarations, and which one *wins* is decided by the stylesheet's own ascending rules and the
      fallback chain each of them carries. Written unconditionally per tier that has a bag, so an
      element declaring only `lgUpProps` emits only that.
    */
    const tierVars: CSSStyleObject = {};
    // Which way the box runs, tier by tier: one that turns it has turned it for those above.
    let runs = direction;
    for (const tier of Object.keys(TIER_PROP_KEYS) as (keyof typeof TIER_PROP_KEYS)[]) {
      const bag = tierBagOf(props, tier);
      if (!bag) continue;
      const tiered = buildTierFragmentStyles(bag, props, runs);
      runs = tiered.direction;
      const own = ownTierStyle?.(bag);
      Object.assign(tierVars, toInteractiveVars(`${tier}-`, withBorderSides({ ...tiered.style, ...own }, base)));
    }

    return {
      ...withoutInteractiveProps,
      ...baseVars,
      ...stateVars,
      ...tierVars,
    } as unknown as JSX.CSSProperties;
  };

  return { style, attrs, checkSurface: (el: Element) => hasTier() && warnIfUnsurfaced(el, 'This element') };
}
