/**
 * The small pieces Everyday's blocks are made of. Each is a function returning template nodes, so a
 * block reads as the design does.
 *
 * The one ornament is the patch: a square of two palette tones and a curve, worked out from a
 * record's id. It gives a record with no picture a face of its own, the same one everywhere it is
 * drawn, and laid side by side the patches make the quilt on the welcome page.
 */
import type { SchemaNode } from '@we/schema-shared';

export type Expr = { $: string };
export const $ = (expression: string): Expr => ({ $: expression });
type Props = Record<string, unknown>;

// --------------------------------------------------------------------------------- reading

export const ME = 'last(identity.ownDids)';
const profile = (did: string) => `find(identity.profiles, { did: ${did} })`;
/** A member's name; somebody whose profile has not arrived is still somebody. */
export const nameOf = (did: string) => `(${profile(did)}.name ?? 'A member')`;
export const firstNameOf = (did: string) => `first(split(${nameOf(did)}, ' '))`;

// --------------------------------------------------------------------------------- nodes

export const row = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'Row', props, children }) as SchemaNode;
export const col = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'Column', props, children }) as SchemaNode;
export const grid = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'Grid', props, children }) as SchemaNode;
export const t = (props: Props, ...children: unknown[]): SchemaNode =>
  ({ type: 'we-text', props, children }) as SchemaNode;
export const icon = (name: string | Expr, props: Props = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});
export const when = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: $(condition), then, ...(otherwise ? { else: otherwise } : {}) },
});
export const each = (items: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: $(items), as },
  children,
});
export const set = (local: string, value: unknown) => ({ $setLocal: local, value });

// --------------------------------------------------------------------------------- type

/** Words in the display face. */
export const display = (fontSize: string, props: Props, ...children: unknown[]): SchemaNode =>
  t({ variant: 'heading-md', fontSize, ...props }, ...children);
export const small = (props: Props, ...children: unknown[]): SchemaNode =>
  t({ fontSize: '14px', color: 'text-muted', ...props }, ...children);
export const strong = (...children: unknown[]): SchemaNode =>
  t({ fontSize: '16px', fontWeight: 'semibold' }, ...children);

/** A date said in the reader's own words: `options` are what `we-timestamp` takes. */
export const date = (value: string, props: Props): SchemaNode => ({
  type: 'we-timestamp',
  props: { value: $(value), ...props },
});
/** A number with its thousands marked. */
export const number = (value: string): SchemaNode => ({
  type: 'we-number',
  props: { value: $(value), locale: 'en-GB' },
});
/** A date set in the display face: the words are the date's, the type is the heading's around it. */
export const displayDate = (value: string, options: Props, fontSize: string, props: Props = {}): SchemaNode =>
  display(
    fontSize,
    props,
    date(value, {
      ...options,
      color: 'inherit',
      fontSize: 'inherit',
      fontWeight: 'inherit',
      lineHeight: 'inherit',
      letterSpacing: 'inherit',
    }),
  );
export const DAY_MONTH = { day: 'numeric', month: 'short', locale: 'en-GB' };
export const TIME = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

// --------------------------------------------------------------------------------- people

export const avatar = (did: string, size = '32px', props: Props = {}): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: $(`${profile(did)}.avatar`),
    hash: $(did),
    width: size,
    height: size,
    flex: '0 0 auto',
    ...props,
  },
});

/** Several people, overlapping, ringed in the colour they stand on. */
export const faces = (dids: string, size = 'sm', edge = 'page', max = 4): SchemaNode => ({
  type: 'AvatarStack',
  props: {
    avatars: $(`${dids}.map(d, { image: ${profile('d')}.avatar, hash: d })`),
    size,
    max,
    edge,
  },
});

// --------------------------------------------------------------------------------- marks

/** A short word on a tint. `tone` is an expression giving a palette name, or '' for none. */
export const tag = (tone: string, ...children: unknown[]): SchemaNode =>
  ({
    type: 'we-tag',
    props: {
      flex: '0 0 auto',
      height: '24px',
      px: '9px',
      fontSize: '13px',
      fontWeight: 'semibold',
      whiteSpace: 'nowrap',
      bg: $(`(${tone}) ? (${tone}) + '-soft' : 'surface-sunken'`),
      color: $(`(${tone}) ? (${tone}) + '-text' : 'text-muted'`),
    },
    children,
  }) as unknown as SchemaNode;

export const TONES = `['blue', 'orange', 'pink', 'teal']`;
/** A palette tone kept by whatever it is worked out from. */
export const toneOf = (key: string) => `${TONES}[hash(${key}, 4)]`;
const CURVES = `['0 100% 0 0', '0 0 100% 0', '100% 0 0 0', '0 0 0 100%', '50%', '100% 0 100% 0', '0 100% 0 100%', '50% 50% 0 0']`;

/** A record's own square of the quilt: two tones and a curve, from `key`. */
export const patch = (key: string, props: Props = {}): SchemaNode =>
  col(
    { overflow: 'hidden', flex: '0 0 auto', bg: $(`${toneOf(key)} + '-soft'`), ...props },
    col({
      width: '100%',
      height: '100%',
      bg: $(`${TONES}[(hash(${key}, 4) + 1 + hash('tone ' + ${key}, 3)) % 4]`),
      r: $(`${CURVES}[hash('curve ' + ${key}, 8)]`),
    }),
  );

/** How far along something is, of `of`. */
export const meter = (value: string, of: string, label: string | Expr): SchemaNode => ({
  type: 'we-progress-bar',
  props: { value: $(value), max: $(`max(${of}, 1)`), label, width: '100%', height: '8px' },
});

// --------------------------------------------------------------------------------- pressing

export const button = (
  label: string | Expr,
  onClick: unknown,
  opts: { variant?: string; size?: string; icon?: string | Expr; props?: Props } = {},
): SchemaNode =>
  ({
    type: 'we-button',
    props: {
      variant: opts.variant ?? 'outline',
      size: opts.size ?? 'md',
      ...(opts.variant || opts.props?.variant ? {} : { bg: 'surface' }),
      onClick,
      ...opts.props,
    },
    children: [...(opts.icon ? [icon(opts.icon, { size: '16px' })] : []), ...(label ? [label] : [])],
  }) as unknown as SchemaNode;

export const primary = (label: string | Expr, onClick: unknown, iconName?: string): SchemaNode =>
  button(label, onClick, { variant: 'solid', ...(iconName ? { icon: iconName } : {}) });

/** One of several to choose between: dark while it is the one chosen. `label` only where its words do not say it. */
export const choice = (
  chosen: string,
  onClick: unknown,
  label: string | Expr | undefined,
  ...children: SchemaNode[]
): SchemaNode =>
  ({
    type: 'we-button',
    props: {
      variant: 'outline',
      ...(label ? { label } : {}),
      onClick,
      flex: '0 0 auto',
      height: '34px',
      px: '13px',
      gap: '6px',
      bg: $(`${chosen} ? 'surface-inverse' : 'surface'`),
      border: $(`${chosen} ? '1px solid surface-inverse' : '1px solid border'`),
      color: $(`${chosen} ? 'on-inverse' : 'text-muted'`),
      hoverProps: { borderColor: 'border-strong' },
    },
    children,
  }) as unknown as SchemaNode;

/** Anything, pressed: the native button round a box the page draws itself. */
export const press = (label: string | Expr, onClick: unknown, props: Props, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'we-button', props: { variant: 'bare', label, onClick, ...props }, children }) as unknown as SchemaNode;

/**
 * A form for a new record in a dialog, opened by `flag`, the local that holds it. `fields` are the ones
 * somebody adding it would know: what is filled in later, by a press or by how it ends, is left out.
 * `values` are written without being asked: what the place the form opens from already says, such as
 * a job added to your own list being yours.
 */
export const adding = (
  entity: string,
  flag: string,
  title: string,
  fields: string[],
  values?: Record<string, unknown> | Expr,
): SchemaNode =>
  when(`local.${flag}`, {
    type: 'RecordForm',
    props: {
      entity,
      title,
      fields,
      ...(values ? { values } : {}),
      modal: true,
      onSaved: [set(flag, false)],
      onCancel: [set(flag, false)],
    },
  });

export const invoke = (action: string, ...args: unknown[]) => ({ $invoke: action, args });

// --------------------------------------------------------------------------------- sections

/** The size of a block's heading, which a page sets larger on the one that opens it. */
export const HEADING_SIZE = '26px';
/** A block's heading: what it is, a line under it, and whatever it offers to do on the right. */
export const heading = (title: string | Expr, sub?: string | Expr | SchemaNode, action?: SchemaNode): SchemaNode =>
  row(
    { width: '100%', ax: 'between', ay: 'end', gap: '16px', wrap: true, mb: '16px' },
    col(
      // Room for a word or two before the button goes under it rather than beside it.
      { gap: '4px', flex: '1 1 180px', minWidth: '0' },
      display(HEADING_SIZE, { tag: 'h2' }, title),
      ...(sub === undefined
        ? []
        : typeof sub === 'object' && 'type' in sub
          ? [sub]
          : [t({ fontSize: '15px', color: 'text-muted' }, sub)]),
    ),
    ...(action ? [action] : []),
  );

/** Rows under one strong rule, a hairline between each. */
export const list = (...children: SchemaNode[]): SchemaNode =>
  col({ width: '100%', borderTop: '1px solid border-strong' }, ...children);
export const line = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  row({ width: '100%', ay: 'center', borderBottom: '1px solid border', ...props }, ...children);

export const card = (props: Props, ...children: SchemaNode[]): SchemaNode =>
  col({ width: '100%', bg: 'surface', border: '1px solid border', r: 'surface', p: '24px', ...props }, ...children);

/** What a list says while it has nothing in it. */
export const nothing = (items: string, words: string): SchemaNode =>
  when(`answered(local.${items}Status) && count(local.${items}) == 0`, small({ py: '16px' }, words));

/** The days of the week on show, as rows of `{ date, day, label, isToday }`. */
export const WEEK = 'calendarWeek({ weekStartsOn: 1 })';

/** A day at the head of a week's column. */
export const dayHead = (day: string, props: Props = {}): SchemaNode =>
  col(
    { ax: 'center', ay: 'center', height: '48px', ...props },
    t({ fontSize: '13px', color: 'text-muted', lineHeight: '1.2' }, $(`${day}.label`)),
    t({ fontSize: '16px', fontWeight: 'semibold', lineHeight: '1.2' }, $(`${day}.day`)),
  );
