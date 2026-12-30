/**
 * What `audit:literals` reports on one node: the look values a template wrote out where a component,
 * a name, a step or the theme belongs. See literal-audit.ts for the rule and the ratchet.
 */
import { shadow } from '@we/tokens';

/** Margins: spacing, the same scale as padding and gap. */
const MARGIN_PROPS = ['m', 'mt', 'mr', 'mb', 'ml', 'mx', 'my'];

/** Props whose value is always look: room, corners, type. */
export const LOOK_PROPS = new Set([
  'p',
  'px',
  'py',
  'pt',
  'pr',
  'pb',
  'pl',
  'padding',
  'gap',
  'rowGap',
  'columnGap',
  'r',
  'rt',
  'rb',
  'rl',
  'rr',
  'rtl',
  'rtr',
  'rbl',
  'rbr',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'iconSize',
  ...MARGIN_PROPS,
]);

/**
 * Components whose size is a prop. A theme sizes them per size (`components.<name>.sizes`), so a
 * fixed height or width on one is a length the theme cannot move.
 */
const SIZED = new Set([
  'we-button',
  'we-badge',
  'we-tag',
  'we-input',
  'we-select',
  'we-avatar',
  'we-icon-tile',
  // A table row's height is the theme's (components.table-row.height), as a button's is.
  'we-table-row',
  'we-icon',
  'we-tab',
  'we-switch',
  'we-checkbox',
  'we-radio',
]);
const SIZED_PROPS = new Set(['height', 'minHeight', 'maxHeight', 'width', 'minWidth', 'size']);

/** Fields whose width is the layout's: how wide a search box or a picker runs is where it sits. */
const WIDTH_IS_LAYOUT = new Set(['we-input', 'we-select']);
const isSizedLook = (type: string, key: string) =>
  SIZED.has(type) && SIZED_PROPS.has(key) && !(WIDTH_IS_LAYOUT.has(type) && /^(min|max)?[wW]idth$/.test(key));

/**
 * A length a theme cannot reach: a number with an absolute or font-relative unit, outside any
 * variable. `1px` is allowed on its own, as a hairline is a stroke rather than a size.
 */
function literalIn(value: unknown): string | null {
  if (typeof value === 'number') return value === 0 ? null : String(value);
  if (typeof value !== 'string') return null;
  const outsideVars = value.replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, '');
  const hit = outsideVars.match(/-?\d*\.?\d+(px|rem|em|pt)\b/g)?.filter((m) => m !== '1px');
  return hit && hit.length > 0 ? value : null;
}

/** The weight scale's steps and names, which a theme restates (`scales.fontWeight`). */
const WEIGHT_STEPS = new Set([
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
  'regular',
  'medium',
  'semibold',
  'bold',
]);
/** The faces a template may name: the theme's body, display and code faces. */
const THEME_FACES = new Set(['base', 'heading', 'mono', 'inherit']);
/** A shadow named from the theme's scale (its steps and its sides, `top` a shadow cast upward), or `glow` or `none`. */
const SHADOW_STEPS: ReadonlySet<string> = new Set([...Object.keys(shadow), 'glow', 'none']);
/** A duration written out: `200ms`, `0.3s`. A theme's motion settings cannot move it. */
const DURATION = /(^|[\s,])-?\d*\.?\d+m?s\b/;

/** The focus colour, by either of its names. */
const FOCUS_COLOUR = /--we-(ring-color|role-focus)\b/;

const readsVar = (value: string): boolean => /^\s*var\(/.test(value);

/**
 * Props that hold a colour, alone or in a shorthand (`border: '1px solid #ddd'`, `ring: '0 0 0 2px #fff'`).
 * A colour is a role, a palette position or a colour the theme names: written out, no theme reaches it.
 */
const COLOUR_PROPS = new Set([
  'bg',
  'color',
  'ring',
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'borderColor',
]);
/** A colour written out: hex, or one of CSS's colour functions. */
const LITERAL_COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

/** The value, where it writes a colour out (outside any variable), or null. */
function colourIn(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const outsideVars = value.replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, '');
  return LITERAL_COLOUR.test(outsideVars) ? value : null;
}

/**
 * A look value written out, by prop, beyond lengths: a weight, a face, an opacity, a border's width,
 * a shadow, a duration. Null where the value is the theme's to set.
 */
function otherLookIn(key: string, value: unknown): string | null {
  // An expression is computed, not written: what it yields is the expression's business.
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (value === '' || (typeof value === 'string' && readsVar(value))) return null;
  switch (key) {
    case 'fontWeight':
      return typeof value === 'string' && WEIGHT_STEPS.has(value) ? null : String(value);
    case 'fontFamily':
      return typeof value === 'string' && THEME_FACES.has(value) ? null : String(value);
    case 'opacity':
      return typeof value === 'number' && value !== 0 && value !== 1 ? String(value) : null;
    case 'border':
    case 'borderTop':
    case 'borderRight':
    case 'borderBottom':
    case 'borderLeft':
    case 'borderWidth':
      return literalIn(value);
    case 'shadow':
      return typeof value === 'string' && !SHADOW_STEPS.has(value.trim()) && value.trim() !== '' ? value : null;
    case 'transition':
      return typeof value === 'string' && DURATION.test(value.replace(/var\([^)]*\)/g, '')) ? value : null;
    default:
      return null;
  }
}

/** Raw CSS properties that are look, in either spelling: what `styles` may not pin. */
const CSS_LOOK =
  /^(padding|margin|gap|row-?gap|column-?gap|border-?(top-|bottom-)?(left-|right-)?radius|font-?size|line-?height|letter-?spacing|font-?weight|font-?family|box-?shadow|opacity|border(-?(top|right|bottom|left))?(-?width)?|outline(-?width)?|transition(-?duration)?|animation(-?duration)?)$/i;

/** A look value in raw CSS, or null. */
function cssLookIn(property: string, value: unknown): string | null {
  if (property.startsWith('--') || !CSS_LOOK.test(property)) return null;
  const v = String(value);
  if (readsVar(v)) return null;
  const name = property.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()).toLowerCase();
  if (name === 'fontweight') return WEIGHT_STEPS.has(v) || v === 'inherit' ? null : v;
  if (name === 'fontfamily') return v === 'inherit' ? null : v;
  if (name === 'opacity') return v === '0' || v === '1' ? null : v;
  if (name === 'boxshadow') return v === 'none' ? null : v;
  if (name.startsWith('transition') || name.startsWith('animation'))
    return DURATION.test(v.replace(/var\([^)]*\)/g, '')) ? v : null;
  return literalIn(value);
}

/**
 * Props that hold more props, for a state or a width: `hoverProps`, `mdUpProps`, `selectedProps`.
 * A value in one is the same value, written for one condition.
 */
const NESTED_PROPS = /^[a-z][A-Za-z]*Props$/;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Each look value written out on a node of `type`, as `prop=value` (`hoverProps.gap=10px`). */
export function lookLiterals(type: string, props: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (NESTED_PROPS.test(key) && isRecord(value) && !('$' in value)) {
      out.push(...lookLiterals(type, value, `${prefix}${key}.`));
      continue;
    }
    if (key === 'styles' && isRecord(value)) {
      for (const [property, css] of Object.entries(value)) {
        // An expression is computed, not written, in `styles` as on a prop: it was reported as `[object Object]`.
        if (isRecord(css) && '$' in css) continue;
        const literal = cssLookIn(property, css);
        if (literal) out.push(`${prefix}styles.${property}=${literal}`);
      }
      continue;
    }
    /*
      The focus colour, outside a focus state, is decoration wearing the meaning of focus: three space
      avatars wore it as a permanent ring, which a theme's focus colour then restyled at rest and
      which a reader could not tell apart from focus. In `focusProps` it is what it says.
    */
    if (typeof value === 'string' && FOCUS_COLOUR.test(value) && !prefix.startsWith('focus')) {
      out.push(`${prefix}${key}=${value}`);
      continue;
    }
    /*
      A shape's marks: each mark's fill and stroke are colours, as a node's are. A list built by an
      expression is the expression's business.
    */
    if (type === 'we-shape' && key === 'marks' && Array.isArray(value)) {
      value.forEach((mark, i) => {
        if (!isRecord(mark)) return;
        for (const paint of ['fill', 'stroke']) {
          const colour = colourIn(mark[paint]);
          if (colour) out.push(`${prefix}marks.${i}.${paint}=${colour}`);
        }
      });
      continue;
    }
    const look = LOOK_PROPS.has(key) || isSizedLook(type, key);
    const literal =
      (look ? literalIn(value) : otherLookIn(key, value)) ?? (COLOUR_PROPS.has(key) ? colourIn(value) : null);
    if (literal) out.push(`${prefix}${key}=${literal}`);
  }
  return out;
}
