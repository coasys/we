import {
  boxlessValue,
  designSystemKeys,
  dividersStyle,
  dividersValue,
  ensureDividersSheet,
  filterProps,
  mergeProps,
  stateFlagKeys,
  stateKeys,
  tierKeys,
} from '@we/design-utils';
import { buildLayoutStyles, getBgImageAttrs, type LayoutProps, useStateProps } from '@we/design-utils/solid';
import {
  COMPONENT_SIZES,
  COMPONENT_THEME_STATE_KEYS,
  componentChain,
  type ComponentSizeName,
  componentSizeVar,
  componentThemeVar,
  surfaceRoleVariables,
  type ThemeFamily,
  themeFamily,
} from '@we/tokens';
import { createMemo, type JSX, mergeProps as solidMergeProps, splitProps } from 'solid-js';

/**
 * The one implementation behind Column, Row, Grid and Card.
 *
 * The four layout components differ only in their defaults, their flex
 * direction, any component-own props (Grid's template/columns/minChildWidth,
 * Card's direction), and an optional final style transform (Grid's
 * grid-template-columns, Card's surface-opacity color-mix). Everything else —
 * prop splitting, style building, bg-image attrs, and the hover/active/focus/
 * disabled state wiring — is this shared scaffold, so a state-handling fix
 * lands in all four at once.
 */
/**
 * Defaults every layout component gets, beneath its own.
 *
 * `overflowWrap` is here rather than in each of the four configs because it is not a fact about
 * Column as opposed to Grid — it is the design system's answer to a string with nowhere to break,
 * the same answer the typography primitives give (see `BASE_TYPOGRAPHY_SPECS`). It inherits, so
 * setting it on the box also covers text these components hold directly: a bare string child, a
 * native `<p>` or `<span>` in a template, rendered block content. Without it, only text that
 * happened to be wrapped in `we-text` would break, which is the sort of half-fix that reads as
 * inconsistent styling rather than as a rule.
 */
const LAYOUT_DEFAULTS: Partial<LayoutProps> = { overflowWrap: 'anywhere' };

export interface LayoutComponentConfig<P extends LayoutProps, H = unknown> {
  /**
   * The theme family this component belongs to — the layer-4 counterpart of `COMPONENT_CASCADE`.
   *
   * A primitive says this once and never mentions it again: `we-modal` is registered as a surface
   * and gets radius, padding and gap from the theme without a prop at any call site. Layer-4
   * components had no equivalent, because they build inline styles rather than adopting a generated
   * stylesheet — so the only way for `Card` to say "I am a surface" was to say it three times, once
   * per axis, and the components that did not bother said it as raw `var()` strings instead.
   *
   * Declared here rather than as a prop because it is a fact about the component, not about the
   * call. A `Card` is a surface; no caller should be able to say otherwise. What varies per call —
   * `EditableImage` being an avatar here and a banner there — is what the family *names* are for,
   * and those stay available on `r`, `p` and `gap`.
   *
   * Expands to whichever axes the family carries (see `themeFamily.ts`), beneath `defaults` and the
   * caller's own props, so both still override it.
   */
  family?: ThemeFamily;
  /**
   * The name a theme's `components.<name>` addresses this component by — the layer-4 counterpart of
   * a primitive's tag. Absent for the pure layout components: a Column has no look of its own for a
   * theme to set apart.
   */
  name?: string;
  /**
   * The variant and size of the theme's entries this call reads, from its own props: Card's `variant`
   * and `size`. Both are names the theme gives (`components.card.variants.<name>`, `sizes.<xs…xl>`).
   */
  themedAs?: (props: P) => ThemedAs;
  /** DS-prop defaults merged beneath the caller's props. */
  defaults?: Partial<P>;
  /** Component-own prop names: split off with the DS props but excluded from style building. */
  ownKeys?: readonly (keyof P & string)[];
  /** Flex direction — fixed, or derived from props (Card). Defaults to 'column'. */
  direction?: 'row' | 'column' | ((props: P) => 'row' | 'column');
  /** Optional last-step transform over the computed style (Grid template, Card opacity). */
  finalizeStyle?: (style: JSX.CSSProperties, props: P) => JSX.CSSProperties;
  /** What the component's own props come to inside a breakpoint's bag (Grid's tracks). */
  tierStyle?: (bag: Partial<P>) => Record<string, string | undefined>;
  /**
   * Optional per-component behaviour that needs the element itself.
   *
   * `finalizeStyle` is a pure function of the props, which is enough for everything the layout
   * components did until one of them had to *measure*: `Grid`'s `childAspect` picks its track count
   * from the box it ends up occupying, and no amount of prop inspection can answer that. Runs in the
   * component body, so it may hold signals and register cleanup like any other Solid code.
   */
  hook?: (props: P) => {
    ref?: (el: HTMLElement) => void;
    style?: () => JSX.CSSProperties;
    /** Anything else the hook computed, handed on to {@link wrapChildren}. */
    extra?: H;
  };
  /**
   * A layer of the component's own between the box and its children.
   *
   * `Canvas` needs one and nothing else does: a scaled artboard is two elements, because a
   * transform does not change the box a parent lays out against — so the outer element is what
   * gets measured and takes the DS props, and the inner one is the coordinate space, sized in the
   * author's units and scaled to fit. Squeezing both onto one element is not a matter of taste; it
   * cannot be done.
   *
   * Handed the hook's `extra`, because the layer is usually a function of the same measurement the
   * hook is making and calling the hook a second time would observe a second element — which is to
   * say, none.
   *
   * `children` arrives as an accessor rather than as a value, and must be read inside JSX. Reading
   * it eagerly here would resolve a `$each` once and leave it resolved.
   */
  wrapChildren?: (children: () => JSX.Element, props: P, extra: H | undefined) => JSX.Element;
}

/**
 * A family name on every axis the family carries — `{ r: 'surface', p: 'surface', gap: 'surface' }`.
 *
 * Derived from the table so a family gaining an axis reaches its components with no edit here, and
 * so a family that has no padding (see `themeFamily.ts` for why `control` and `input` do not) cannot
 * accidentally be given one.
 */
const AXIS_PROP = { radius: 'r', padding: 'p', paddingX: 'px', paddingY: 'py', gap: 'gap' } as const;

function familyDefaults(family: ThemeFamily | undefined): Record<string, string> {
  if (!family) return {};
  return Object.fromEntries(
    Object.keys(themeFamily[family]).map((axis) => [AXIS_PROP[axis as keyof typeof AXIS_PROP], family]),
  );
}

/**
 * The theme's component tier, in front of whatever the component's defaults gave each key.
 *
 * Keys the caller set are left alone — a prop on the node is narrower than any theme. The rest read
 * `--we-theme-<name>-<key>` first, exactly as a primitive's do (see `componentChain` in @we/tokens).
 */
const THEMED_STYLE: [props: string[], css: string, key: string][] = [
  [['r', 'rt', 'rb', 'rl', 'rr', 'rtl', 'rtr', 'rbr', 'rbl'], 'border-radius', 'radius'],
  [['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl'], 'padding', 'padding'],
  [['gap'], 'gap', 'gap'],
  [['height'], 'height', 'height'],
  [['bg'], 'background-color', 'fill'],
  // A gradient fill is an image, behind any the element draws; its own bg or image keeps it.
  [['bg', 'bgImage'], 'background-image', 'fillImage'],
  [['backdropFilter'], 'backdrop-filter', 'glass'],
  [['color'], 'color', 'text'],
  [['shadow', 'ring'], 'box-shadow', 'shadow'],
  // One component's words. Unset, each ends invalid, which is `inherit` for all of them.
  [['fontFamily'], 'font-family', 'fontFamily'],
  [['fontSize'], 'font-size', 'fontSize'],
  [['fontWeight'], 'font-weight', 'fontWeight'],
  [['lineHeight'], 'line-height', 'lineHeight'],
  [['letterSpacing'], 'letter-spacing', 'letterSpacing'],
  [['textTransform'], 'text-transform', 'textTransform'],
  [['fontStyle'], 'font-style', 'fontStyle'],
];

const BORDER_PROPS = ['border', 'borderColor', 'borderWidth', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft'];
const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;

/*
  What a theme's state entry (`hover: { fill }`) changes, read through a variable of the element's
  own: the stylesheet below sets it in the state, and the inline style reads it ahead of the resting
  value. Unset, the variable is invalid and the resting value shows.
*/
// Not `icon`: a layout box has no glyph of its own to colour; a component that draws one reads it.
const STATE_STYLE: Record<Exclude<(typeof COMPONENT_THEME_STATE_KEYS)[number], 'icon'>, string> = {
  fill: 'background-color',
  text: 'color',
  border: 'border-color',
  borderWidth: 'border-width',
  shadow: 'box-shadow',
};
const stateVar = (name: string, key: string) =>
  `--we-${name}-state-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/**
 * Which of a theme's entries for the component this one reads: a `variant` a theme names
 * (`components.card.variants.<name>`) and a `size` (`components.card.sizes.<xs…xl>`).
 */
export interface ThemedAs {
  variant?: string;
  size?: ComponentSizeName;
}

/**
 * One key's chain: the variant's, then the size's, then the component's, then `fallback`, the order a
 * primitive reads them in (see `componentChain`). A primitive's sheet aliases its size's variables per
 * `[size]`; a layout component has no sheet of its own to declare them in, and an alias written on
 * the element would reach every card inside it, so the size's variable is named in the chain itself.
 * A variant's own size (`card.variants.today.sizes.sm`) comes first of all: the narrowest statement.
 */
function themedChain(name: string, as: ThemedAs) {
  const variant = as.variant || null;
  const size = as.size && (COMPONENT_SIZES as readonly string[]).includes(as.size) ? as.size : undefined;
  return (key: string, fallback?: string): string => {
    if (!size) return componentChain(name, key, variant, fallback);
    const own = `var(${componentThemeVar(name, key)}${fallback ? `, ${fallback}` : ''})`;
    const sized = `var(${componentSizeVar(name, size, key)}, ${own})`;
    return variant
      ? `var(${componentSizeVar(name, size, key, variant)}, var(${componentThemeVar(name, key, variant)}, ${sized}))`
      : sized;
  };
}

function themeComponent(
  name: string,
  style: JSX.CSSProperties,
  used: Record<string, unknown>,
  as: ThemedAs = {},
): void {
  const record = style as Record<string, string | undefined>;
  const chain = themedChain(name, as);
  for (const [props, css, key] of THEMED_STYLE) {
    if (props.some((prop) => used[prop] !== undefined)) continue;
    record[css] = chain(key, record[css]);
  }
  /*
    The border a theme gives the component — colour, width, style and the sides it draws
    (`borderSides`) — drawn as a primitive draws a border the theme adds to a component that has none
    (`themeAddedBorderSide` in @we/primitives): a colour or a width alone draws it, solid, at the
    theme's hairline in the border role unless the theme says otherwise; `borderStyle` says which
    style. With none of those the style is none, so nothing is drawn. A border the author wrote is
    theirs. A card's `border` alone used to draw nothing, as its width ended at 0.
  */
  if (!BORDER_PROPS.some((prop) => used[prop] !== undefined)) {
    const width = chain('borderWidth', 'var(--we-border-width, 1px)');
    for (const side of SIDES) {
      record[`border-${side.toLowerCase()}-width`] = chain(`border${side}Width`, width);
    }
    record['border-style'] = chain('borderStyle', chain('addedBorderStyle', 'none'));
    /*
      Per side, as the widths are. A component with a state of its own (being current, a hover bag)
      has its border colour moved to the state sheet's variables, and that sheet also declares each
      side's shorthand, which with no side set resets the side's colour to currentColor: a current
      card of a variant drew its selected edge in its words' colour. A side's colour stays inline.
    */
    const color = chain('border', 'var(--we-role-border)');
    for (const side of SIDES) record[`border-${side.toLowerCase()}-color`] = color;
  }
  for (const [key, css] of Object.entries(STATE_STYLE)) {
    // A width and a colour are drawn per side, so a state's reaches each side the theme left drawn.
    const targets =
      key === 'borderWidth'
        ? SIDES.map((side) => `border-${side.toLowerCase()}-width`)
        : key === 'border'
          ? SIDES.map((side) => `border-${side.toLowerCase()}-color`)
          : [css];
    for (const target of targets) {
      const resting = record[target];
      if (resting !== undefined) record[target] = `var(${stateVar(name, key)}, ${resting})`;
    }
  }
  ensureStateSheet(name);
  if (as.variant) ensureStateSheet(name, as.variant);
}

/*
  Where each theme state applies to a layout component: the same five a primitive has. Later rules
  win, so being pressed outranks being hovered, and a disabled component outranks everything.
*/
const STATE_SELECTORS: [state: string, selector: string][] = [
  ['selected', "[aria-selected='true'], [aria-current]:not([aria-current='false'])"],
  ['hover', ':hover'],
  ['focus', ':focus-visible'],
  ['active', ':active'],
  ['disabled', "[aria-disabled='true']"],
];

const stateSheets = new Set<string>();

/**
 * What being current looks like on a component a theme names: its own selected fill and words, the
 * state variables its sheet sets for `aria-current` (see `ensureStateSheet`), then the selected roles.
 */
const currentLook = (name: string): Partial<LayoutProps> => ({
  bg: `var(${stateVar(name, 'fill')}, var(--we-role-selected))`,
  color: `var(${stateVar(name, 'text')}, var(--we-role-on-selected))`,
});

/**
 * One stylesheet per component name, written the first time one is drawn: for each state, the
 * element's state variables set to the theme's values for it. The variables do not inherit, so a
 * hovered card does not light the cards inside it.
 */
function ensureStateSheet(name: string, variant?: string): void {
  const id = variant ? `${name}--${variant}` : name;
  if (stateSheets.has(id) || typeof document === 'undefined') return;
  stateSheets.add(id);
  const keys = Object.keys(STATE_STYLE);
  // A variant's states are read ahead of the component's: its sheet comes later and its selector is narrower.
  const at = variant ? [] : keys.map((key) => `@property ${stateVar(name, key)} { syntax: '*'; inherits: false; }`);
  const on = `[data-we-component='${name}']${variant ? `[data-we-variant='${CSS.escape(variant)}']` : ''}`;
  const rules = STATE_SELECTORS.map(([state, selector]) => {
    const scoped = selector
      .split(', ')
      .map((part) => `${on}${part}`)
      .join(', ');
    const declarations = keys.map(
      (key) => `${stateVar(name, key)}: ${componentChain(name, `${state}-${key}`, variant ?? null)};`,
    );
    return `${scoped} { ${declarations.join(' ')} }`;
  });
  const sheet = document.createElement('style');
  sheet.dataset.weComponentStates = id;
  sheet.textContent = [...at, ...rules].join('\n');
  document.head.append(sheet);
}

/**
 * Whether a box re-points roles inside itself, a tone or an inverted surface, so the theme's colours
 * stated as roles are re-declared on it (`ROLE_SCOPE_ATTR` in @we/tokens; the attribute is written as
 * a literal above, as JSX needs).
 */
const rePointsRoles = (box: LayoutProps) =>
  !!box.tone || Object.keys(surfaceRoleVariables(typeof box.bg === 'string' ? box.bg : undefined)).length > 0;

export function createLayoutComponent<P extends LayoutProps, H = unknown>(
  config: LayoutComponentConfig<P, H>,
): (allProps: P) => JSX.Element {
  const ownKeys = config.ownKeys ?? [];
  const family = familyDefaults(config.family);
  // `dividers` is drawn by a stylesheet (see `dividersSheet`), never as a style of the box; a divider
  // variant the theme names sets the line's look on the box (see `dividersStyle`).
  const keys = [
    ...designSystemKeys.filter((key) => key !== 'direction'),
    'reverse',
    'dividers',
    'children',
    ...ownKeys,
  ];
  const styleKeys = keys.filter(
    (key) => key !== 'children' && key !== 'dividers' && !ownKeys.includes(key as keyof P & string),
  );

  return function LayoutComponent(allProps: P) {
    const [designSystemProps, rest] = splitProps(allProps, keys as (keyof P)[]);
    const direction = () =>
      typeof config.direction === 'function' ? config.direction(designSystemProps) : (config.direction ?? 'column');

    const baseStyle = createMemo(() => {
      const usedProps = filterProps(designSystemProps, styleKeys);
      const merged = mergeProps(usedProps, { ...LAYOUT_DEFAULTS, ...family, ...config.defaults }) as P;
      const style = buildLayoutStyles(merged, direction());
      if (config.name) themeComponent(config.name, style, usedProps, config.themedAs?.(designSystemProps));
      return config.finalizeStyle ? config.finalizeStyle(style, designSystemProps) : style;
    });

    // Both axes of variance route through the same var indirection, so either one is reason enough
    // to use it. Missing the tier half here would leave `mdUpProps` typechecking and doing nothing.
    // Every state bag and flag, from the shared lists, so a state added there reaches this element.
    const hasVariantProps = () =>
      [...stateKeys, ...stateFlagKeys, ...tierKeys].some((key) => (designSystemProps as Record<string, unknown>)[key]);

    /*
      Being current with no look of its own is the chosen one, drawn as the theme draws this
      component (and its variant) when selected, then in the selected roles every list's chosen item
      reads. The state sheet sets the component's state variables under `aria-current`.
    */
    const withCurrentLook = solidMergeProps(designSystemProps, {
      get currentProps() {
        const own = designSystemProps.currentProps;
        if (own && Object.keys(own).length > 0) return own;
        return designSystemProps.current && config.name ? currentLook(config.name) : undefined;
      },
    }) as typeof designSystemProps;
    const stateProps = config.name ? withCurrentLook : designSystemProps;
    const { style, attrs, checkSurface } = useStateProps(baseStyle, stateProps, direction(), (bag) =>
      config.tierStyle ? config.tierStyle(bag as Partial<P>) : {},
    );
    const extras = config.hook?.(designSystemProps);
    const dividers = () => {
      const value = dividersValue(designSystemProps.dividers, direction(), designSystemProps.reverse);
      if (value) ensureDividersSheet();
      return value;
    };

    const drawn = () => (hasVariantProps() ? style() : baseStyle());
    // A `style` of the caller's own replaces the one built here, as `rest` is spread after it.
    const ownStyle = () => (rest as { style?: JSX.CSSProperties }).style;

    const composedRef = (el: HTMLElement) => {
      checkSurface(el);
      extras?.ref?.(el);
      // A caller's own ref still gets the element: `rest` is spread before this, so without
      // forwarding it here the component would silently swallow it.
      const own = (rest as { ref?: unknown }).ref;
      if (typeof own === 'function') (own as (e: HTMLElement) => void)(el);
    };

    return (
      <div
        style={{
          ...drawn(),
          ...(extras?.style?.() ?? {}),
          ...(dividersStyle(designSystemProps.dividers) ?? {}),
        }}
        {...getBgImageAttrs(designSystemProps)}
        {...rest}
        {...(hasVariantProps() ? attrs : {})}
        data-we-component={config.name}
        data-we-variant={config.name ? config.themedAs?.(designSystemProps).variant || undefined : undefined}
        data-we-dividers={dividers()}
        data-we-boxless={boxlessValue(ownStyle() ?? drawn())}
        data-we-role-scope={rePointsRoles(designSystemProps) ? '' : undefined}
        ref={composedRef}
      >
        {config.wrapChildren
          ? config.wrapChildren(() => designSystemProps.children, designSystemProps, extras?.extra)
          : designSystemProps.children}
      </div>
    );
  };
}
