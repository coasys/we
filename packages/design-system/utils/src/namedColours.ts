/**
 * The colours a theme names for itself, and how a value spells one.
 *
 * A theme declares a colour by name beside its roles (`roles: { gutter: '#4d576a', wash: 'accent-50' }`)
 * and a template writes the name wherever it writes a role (`bg: 'wash'`, `color: 'gutter'`, a
 * border's colour, a gradient's stop, a ring). The theme writes it as `--we-role-<name>`, the same
 * variable a built-in role is, so a theme's own colour is read, re-pointed and scoped exactly as the
 * built-in ones are.
 *
 * A template is drawn under a theme it does not know, so a name that is not a built-in role is read as
 * one of the theme's when it has the shape of one: lower-case words joined by dashes, each starting
 * with a letter. A word CSS already reads as a colour (`navy`, `white`) or as a keyword keeps that
 * meaning, and a ramp position (`teal-400`) keeps its own, so neither can be taken as a name.
 */
import { RAMP_FAMILIES, role } from '@we/tokens';

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The built-in roles, kebab-cased. The same set as `ROLE_NAMES`; built here so this module stands alone. */
const BUILT_IN = new Set(Object.keys(role).map(kebab));

/** The colours CSS names (CSS Color 4), each of which keeps its meaning wherever a colour is read. */
export const CSS_NAMED_COLOURS: ReadonlySet<string> = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
    'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid ' +
    'darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
    'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow ' +
    'lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
    'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
    'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen ' +
    'mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace ' +
    'olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred ' +
    'papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue ' +
    'saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey ' +
    'snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow ' +
    'yellowgreen'
  ).split(' '),
);

/**
 * Words that mean something in a colour, a gradient or a shadow without being a colour: keywords,
 * the shapes and places a gradient names, colour spaces, hue methods, a relative colour's channels.
 * A word here is never read as a theme's colour.
 */
export const CSS_COLOUR_KEYWORDS: ReadonlySet<string> = new Set([
  ...['transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'revert', 'none', 'auto', 'inset'],
  ...['to', 'at', 'in', 'from', 'circle', 'ellipse', 'closest-side', 'closest-corner', 'farthest-side'],
  ...['farthest-corner', 'left', 'right', 'top', 'bottom', 'center', 'contain', 'cover'],
  ...['shorter', 'longer', 'increasing', 'decreasing', 'hue', 'srgb', 'srgb-linear', 'lab', 'oklab'],
  ...['xyz', 'xyz-d50', 'xyz-d65', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'hsl', 'hwb', 'lch'],
  ...['oklch', 'rgb', 'alpha', 'pi', 'infinity', 'nan'],
]);

/** A ramp position, `teal-400`, `neutral-0`: a family that has a ramp and a step. */
const RAMP_POSITION = new RegExp(`^(${RAMP_FAMILIES.join('|')})-\\d{1,4}$`);

/** The shape a theme's own colour name has, in a template's spelling: `text-strong`, `gutter`. */
const NAME_SHAPE = /^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$/;

/** Whether a word is CSS's own: a colour it names, or a keyword. */
export const isCssColourWord = (word: string): boolean =>
  CSS_NAMED_COLOURS.has(word.toLowerCase()) || CSS_COLOUR_KEYWORDS.has(word.toLowerCase());

/** Whether a word is a ramp position, `accent-50`. */
export const isRampPosition = (word: string): boolean => RAMP_POSITION.test(word);

/** Whether a word is a built-in role, in either spelling. */
export const isBuiltInRole = (word: string): boolean => BUILT_IN.has(kebab(word));

/**
 * Whether a word could be a theme's own colour: shaped like a name, and not a built-in role, a CSS
 * colour or keyword, a ramp position or one of a theme's gradients (`gradient-<name>`).
 */
export function isNamedColourShape(word: string): boolean {
  return (
    NAME_SHAPE.test(word) &&
    !BUILT_IN.has(word) &&
    !isCssColourWord(word) &&
    !isRampPosition(word) &&
    !word.startsWith('gradient-')
  );
}

/**
 * Why a theme may not name a colour this, or undefined when it may. The name is written in a theme
 * in either spelling (`textStrong` or `text-strong`); a template writes the dashed one.
 */
export function namedColourProblem(name: string): string | undefined {
  const dashed = kebab(name);
  if (isRampPosition(dashed)) return 'is a ramp position, so a template could not name it';
  if (!NAME_SHAPE.test(dashed))
    return 'is not a name: lower-case words joined by dashes (or camelCase), each starting with a letter';
  if (isCssColourWord(dashed)) return 'is a colour or keyword CSS already has, so a template could not name it';
  if (dashed.startsWith('gradient-')) return "starts with gradient-, which names the theme's gradients";
  return undefined;
}

/**
 * The colours named in a gradient, a shadow or a ring, as the theme's: a ramp position
 * (`teal-400`), a role (`accent-soft`) or a name a theme declares (`wash`), each a whole word. A
 * keyword (`circle`, `at`, `inset`), a length and a word CSS reads as a colour are left alone, so a
 * value written in plain CSS comes out exactly as it went in. A palette hue's bare name (`teal`) is
 * CSS's; its step is the theme's.
 */
export function colourWords(value: string): string {
  return value
    .replace(
      new RegExp(`(?<![\\w-])(${RAMP_FAMILIES.join('|')})-(\\d{1,4})(?![\\w-])`, 'g'),
      (word) => `var(--we-color-${word})`,
    )
    .replace(/(?<![\w#.-])[a-z][a-z0-9-]*[a-z0-9](?![\w-]|\s*\()/g, (word) =>
      (BUILT_IN.has(word) && !isCssColourWord(word)) || isNamedColourShape(word) ? `var(--we-role-${word})` : word,
    );
}

/**
 * The colours named in a gradient, a shadow or a ring a theme writes, as `colourWords` reads them,
 * with a role or a theme's own colour in either spelling: `'0 0 12px markGlow'` is
 * `'0 0 12px mark-glow'`. A theme declares its colours in camelCase beside the built-in roles, and
 * names them so in a component's `fill`; inside a string only the dashed spelling drew, and the
 * camelCase one was left as a word CSS does not know, which drew nothing. A word CSS has, in any case
 * (`currentColor`, `AliceBlue`), keeps its meaning. A template still writes the dashed spelling.
 */
export function themeColourWords(value: string): string {
  return colourWords(
    value.replace(/(?<![\w#.-])[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+(?![\w-]|\s*\()/g, (word) =>
      isCssColourWord(word) ? word : kebab(word),
    ),
  );
}

/**
 * A colour a theme writes for one of its roles, as CSS: a role by name, either spelling, or one of the
 * theme's own (`'text-muted'`, `'wash'`), a ramp position (`'accent-50'`), or anything CSS reads as a
 * colour, passed through as written (`'#2e2848'`, `'oklch(…)'`, `'var(--we-role-page)'`, `'navy'`).
 * Before named colours a pin was CSS only, so a bare role name or a ramp position drew nothing; every
 * value that drew before draws the same.
 */
export function roleValueCss(value: string, named: ReadonlySet<string> = new Set()): string {
  const v = value.trim();
  if (isRampPosition(v)) return `var(--we-color-${v})`;
  const dashed = kebab(v);
  if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(v) && !isCssColourWord(v) && (BUILT_IN.has(dashed) || named.has(dashed)))
    return `var(--we-role-${dashed})`;
  return v;
}
