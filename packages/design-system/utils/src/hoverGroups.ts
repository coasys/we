import type { DesignSystemProps } from '@we/design-types';

/**
 * Hover groups: an element marked `hoverGroup` lights the `groupHoverProps` of the elements inside it
 * while the pointer is anywhere on it, or keyboard focus is anywhere inside it.
 *
 * CSS has a way to say "when my ancestor is hovered" only from the ancestor's side, and the one
 * selector that says it from inside a shadow root, `:host-context()`, is Chromium's alone. So the
 * state is decided here, once per document, and written as an attribute on each member, which both
 * component families then match exactly as they match `disabled`: a Lit primitive as
 * `:host([data-we-group-on])`, a layout element as `[data-we-group-on]`.
 *
 * A member answers to its NEAREST group: a reply inside a comment inside a thread lights with the
 * reply, not with every comment it hangs from.
 */

/** On an element whose hover and focus light its members. */
export const HOVER_GROUP_ATTR = 'data-we-hover-group';
/** On an element with `groupHoverProps`: a member of its nearest hover group. */
export const GROUP_HOVER_ATTR = 'data-we-group-hover';
/** On a member while its group is hovered or holds focus: what the state rules match. */
export const GROUP_ON_ATTR = 'data-we-group-on';
/** On an element that is the current one of its set (`current`). */
export const CURRENT_ATTR = 'data-we-current';

/**
 * What being current looks like when the element says nothing itself: the theme's `selected` fill
 * and `onSelected` words, the roles every list's chosen item reads, so a theme answers it once.
 */
export const CURRENT_LOOK: Partial<DesignSystemProps> = { bg: 'selected', color: 'on-selected' };

const watched = new WeakSet<Document>();

/** The groups an event's path passes through, nearest first, across shadow boundaries. */
function groupsOn(event: Event): Element[] {
  return event
    .composedPath()
    .filter((node): node is Element => node instanceof Element && node.hasAttribute(HOVER_GROUP_ATTR));
}

/** The nearest group around a member, in its own tree. */
const groupOf = (member: Element): Element | null => member.parentElement?.closest(`[${HOVER_GROUP_ATTR}]`) ?? null;

/** Light or dim one group's members: those whose nearest group it is. */
function setGroup(group: Element, on: boolean): void {
  for (const member of group.querySelectorAll(`[${GROUP_HOVER_ATTR}]`))
    if (groupOf(member) === group) member.toggleAttribute(GROUP_ON_ATTR, on);
}

/**
 * Start deciding hover groups for a document. Idempotent: called by every element that is a group or
 * a member as it renders, so a page with none pays nothing and a page with many installs it once.
 */
export function watchHoverGroups(doc: Document | null | undefined): void {
  if (!doc || watched.has(doc)) return;
  watched.add(doc);
  let hovered = new Set<Element>();
  let focused = new Set<Element>();
  const lit = () => new Set([...hovered, ...focused]);
  const update = (nextHovered: Set<Element>, nextFocused: Set<Element>) => {
    const before = lit();
    hovered = nextHovered;
    focused = nextFocused;
    const after = lit();
    for (const group of before) if (!after.has(group)) setGroup(group, false);
    for (const group of after) if (!before.has(group)) setGroup(group, true);
  };
  doc.addEventListener('pointerover', (event) => update(new Set(groupsOn(event)), focused), true);
  doc.addEventListener(
    'pointerout',
    (event) => {
      // Leaving the window: nothing is under the pointer any more.
      if (!(event as PointerEvent).relatedTarget) update(new Set(), focused);
    },
    true,
  );
  doc.addEventListener('focusin', (event) => update(hovered, new Set(groupsOn(event))), true);
  doc.addEventListener(
    'focusout',
    (event) => {
      if (!(event as FocusEvent).relatedTarget) update(hovered, new Set());
    },
    true,
  );
}
