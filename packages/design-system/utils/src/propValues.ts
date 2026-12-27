import type { DesignSystemProps } from '@we/design-types';

/**
 * The values each keyword prop of the design system takes: every prop of `DesignSystemProps` whose
 * type is a list of words and nothing else.
 *
 * The validator reads this to refuse a word the prop does not know. Without it, `verticalAlign:
 * 'center'` or `position: 'nope'` validated clean and drew nothing: the browser drops a declaration
 * it cannot parse, and the type only guards code that TypeScript sees, which a template is not.
 *
 * The type below the table keeps it in step with `DesignSystemProps` both ways: a word added to a
 * prop's type and not here, or here and not in the type, fails to compile. (`tone` is checked on
 * its own, with a hint for the retired names, and is left out.)
 */
export const DS_PROP_VALUES = {
  bgFit: ['cover', 'contain'],
  blend: [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ],
  textAlign: ['start', 'end', 'left', 'center', 'right', 'justify'],
  fontWeight: [
    '100',
    '200',
    '300',
    '400',
    '500',
    '600',
    '700',
    '800',
    '900',
    'normal',
    'regular',
    'medium',
    'semibold',
    'bold',
    'light',
    'bolder',
  ],
  textDecoration: ['none', 'underline', 'line-through', 'overline'],
  textTransform: ['none', 'uppercase', 'lowercase', 'capitalize'],
  whiteSpace: ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'],
  overflowWrap: ['normal', 'break-word', 'anywhere'],
  fontStyle: ['normal', 'italic', 'oblique'],
  textOverflow: ['clip', 'ellipsis'],
  userSelect: ['none', 'auto', 'text', 'all'],
  cursor: [
    'none',
    'auto',
    'text',
    'default',
    'context-menu',
    'help',
    'pointer',
    'progress',
    'wait',
    'cell',
    'crosshair',
    'vertical-text',
    'alias',
    'copy',
    'move',
    'no-drop',
    'not-allowed',
    'grab',
    'grabbing',
    'all-scroll',
    'col-resize',
    'row-resize',
    'n-resize',
    'e-resize',
    's-resize',
    'w-resize',
    'ne-resize',
    'nw-resize',
    'se-resize',
    'sw-resize',
    'ew-resize',
    'ns-resize',
    'nesw-resize',
    'nwse-resize',
    'zoom-in',
    'zoom-out',
  ],
  pointerEvents: ['none', 'auto'],
  visibility: ['hidden', 'visible', 'collapse'],
  display: [
    'none',
    'block',
    'inline',
    'inline-block',
    'flex',
    'inline-flex',
    'grid',
    'inline-grid',
    'flow-root',
    'contents',
    'table',
    'table-row',
    'table-cell',
    'list-item',
  ],
  direction: ['row', 'row-reverse', 'column', 'column-reverse'],
  ax: ['center', 'start', 'end', 'between', 'around', 'even', 'stretch', 'baseline'],
  ay: ['center', 'start', 'end', 'between', 'around', 'even', 'stretch', 'baseline'],
  scrollSnapAlign: ['center', 'none', 'start', 'end'],
  verticalAlign: ['baseline', 'top', 'middle', 'bottom', 'text-top', 'text-bottom'],
  overflow: ['overlay', 'clip', 'auto', 'hidden', 'visible', 'scroll'],
  overflowX: ['overlay', 'clip', 'auto', 'hidden', 'visible', 'scroll'],
  overflowY: ['overlay', 'clip', 'auto', 'hidden', 'visible', 'scroll'],
  scrollbarWidth: ['none', 'auto', 'thin'],
  scrollbarGutter: ['auto', 'stable', 'stable both-edges'],
  position: ['sticky', 'static', 'relative', 'absolute', 'fixed'],
} as const satisfies { [K in keyof DesignSystemProps]?: readonly NonNullable<DesignSystemProps[K]>[] };

type Listed = typeof DS_PROP_VALUES;
/** The props of `DesignSystemProps` whose type is words only. */
type KeywordProp = {
  [K in keyof DesignSystemProps]-?: string extends NonNullable<DesignSystemProps[K]>
    ? never
    : NonNullable<DesignSystemProps[K]> extends string
      ? K
      : never;
}[keyof DesignSystemProps];
// Every keyword prop is listed (bar `tone`), and each lists every word its type has.
type Missing = Exclude<KeywordProp, keyof Listed | 'tone'>;
type Unlisted = { [K in keyof Listed]: Exclude<NonNullable<DesignSystemProps[K]>, Listed[K][number]> }[keyof Listed];
const inStep: [Missing, Unlisted] extends [never, never] ? true : { missing: Missing; unlisted: Unlisted } = true;
void inStep;
