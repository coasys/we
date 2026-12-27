import type { Placement } from '@we/design-types';
import type { AvatarTone, ToneName } from '@we/tokens';

/**
 * Base properties shared by actionable menu items.
 */
interface MenuItemBase {
  id: string;
  label: string;
  icon?: string;
  /**
   * A face instead of a glyph, for an entry that is a person — a member in a picker.
   *
   * `hash` seeds the identicon a face without a picture draws, so pass the DID. `tone` rings it in
   * one of the avatar tones, which is how a picker says which people already hold a role without a
   * second glyph beside the name. Wins over `icon` where both are given.
   */
  avatar?: { image?: string; hash?: string; tone?: AvatarTone | '' };
  disabled?: boolean;
  /**
   * Leave the entry out while true — the way a schema makes an item conditional.
   *
   * A schema cannot wrap an entry in a conditional: an entry carries a handler, and a value
   * expression cannot hold one. So the condition travels *on* the entry — `hidden: { $:
   * '!modules.call.focusedId' }` — and the menu keeps the entry's place in the list so its
   * neighbours are not rebuilt when it comes and goes.
   */
  hidden?: boolean;
}

/**
 * Action item — click fires a callback and closes the menu.
 */
export interface DropdownMenuAction extends MenuItemBase {
  type?: 'action';
  /** The entry's colour family — `danger` for a destructive one. Absent is a plain row. */
  tone?: ToneName;
  /**
   * Mark the entry as the one currently chosen — a tick beside it, and `we-menu-item`'s selected state.
   *
   * For a set of actions that are really one choice among several: "Dim others", "Hide others".
   * A toggle is the wrong entry for that, because a toggle stays open and says *this is on*, where
   * choosing a mode is one act that ends the menu and says *this one, not those*. The primitive has
   * always carried a selected state; an action entry had no way to ask for it.
   */
  selected?: boolean;
  /** Optional when the menu has `onSelect`, which is how a schema handles rows that came from data. */
  onAction?: () => void;
}

/**
 * Toggle item — click toggles checked state, menu stays open.
 */
export interface DropdownMenuToggle extends MenuItemBase {
  type: 'toggle';
  checked: boolean;
  /** Optional when the menu has `onSelect`, for the reason it is on an action entry. */
  onToggle?: () => void;
}

/**
 * Group of items with an optional collapsible header.
 */
export interface DropdownMenuGroup {
  type: 'group';
  id: string;
  label: string;
  disabled?: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  /**
   * Leave the whole group out while true, as `hidden` does an item — a section that does not apply
   * here (the background layers of a globe whose engine draws none).
   */
  hidden?: boolean;
  items: DropdownMenuEntry[];
}

/**
 * Visual divider between sections.
 */
export interface DropdownMenuDivider {
  type: 'divider';
}

/**
 * Union of all entry types.
 */
export type DropdownMenuEntry = DropdownMenuAction | DropdownMenuToggle | DropdownMenuGroup | DropdownMenuDivider;

/**
 * @ai Flexible dropdown menu for actions, toggles, and grouped items.
 * Use for context menus, settings panels, layer controls, and command palettes.
 * Items can be actions (click to execute, menu closes), toggles (click to check/uncheck, menu stays open),
 * collapsible groups, or dividers. Supports icons, disabled state, and danger variant.
 */
export interface DropdownMenuProps {
  items: DropdownMenuEntry[];
  /**
   * Fired with the action item that was chosen, after its own `onAction` if it has one.
   *
   * What lets a schema build a menu out of data: `items` can be a comprehension over rows —
   * `local.columns.map(c, { id: c.id, label: c.title })` — which cannot attach a handler per row,
   * so the menu reports the row and one handler on the menu reads it as `arg`.
   *
   * **Toggle entries report here too**, carrying `checked` as it was *before* the press — so a handler
   * wanting the new state reads `!arg.checked`. They were left out once, which made a menu of toggles
   * impossible to build from data: every row needed its own `onToggle`, and a comprehension cannot
   * attach one. A toggle keeps the menu open, as it always has; an action still closes it.
   */
  onSelect?: (item: DropdownMenuAction | DropdownMenuToggle) => void;
  /**
   * A search field above the entries, filtering them by label as somebody types.
   *
   * For a menu built from a list that outgrows reading — the members of a space. Matching ignores
   * case; a group whose entries all fall away takes its heading with it, and dividers stand down
   * while a search is active, since what they divided is no longer on screen. ArrowDown leaves the
   * field for the first entry that is left.
   */
  searchable?: boolean;
  /** What the search field says while empty. */
  searchPlaceholder?: string;
  placement?: Placement;
  /**
   * What opens the menu. `click` (the default) is a press on the trigger. `context` makes it the
   * trigger's context menu: a right-click, a long press, Shift+F10 or the menu key, while a press
   * stays the trigger's own (a space's tile still goes to the space). A context trigger is slotted
   * as it is, never wrapped in a button: it is already the thing pressed.
   */
  trigger?: 'click' | 'context';
  /**
   * A line at the top of the menu naming what it is about, with a face before it: a context menu
   * opened on one of a row of like things says which one it was opened on. Not an entry. The face's
   * `hue` is one the thing chose for itself (a space's), drawn instead of the one `hash` gives.
   */
  heading?: {
    label: string;
    avatar?: { image?: string; hash?: string; hue?: number; name?: string };
  };
  triggerLabel?: string;
  triggerIcon?: string;
  /**
   * How the trigger is drawn, from `we-button`'s own variants. Defaults to `soft` — a filled
   * neutral chip, which is what a menu standing on its own should look like.
   *
   * `ghost` is the one that matters, and the reason this exists: a menu that belongs to a *row* of
   * controls has to look like one of them rather than like the row's only filled thing. Without it
   * the call bar could not use this component at all — it hand-rolled a `we-popover` around a ghost
   * square instead — and the shell's panel titlebar put a filled pill among four ghost squares.
   */
  triggerVariant?: 'solid' | 'soft' | 'outline' | 'ghost' | 'bare';
  /** The trigger's colour family, as `tone` on a `we-button`. Absent is the button's own default. */
  triggerTone?: ToneName;
  /**
   * Tooltip on the trigger, and its accessible name.
   *
   * Worth setting on any icon-only trigger, which otherwise says only what its glyph says. A menu's
   * subject is exactly the thing a glyph is worst at carrying — "position", "move to", "more
   * controls" are all `dots-three`-shaped — and the neighbours an icon-only trigger sits among are
   * usually tooltipped already, so leaving it out reads as the one control that will not say what
   * it does.
   */
  triggerTitle?: string;
  /**
   * Trigger size, matching `we-button`'s scale.
   *
   * Defaults to `md`, which is `we-button`'s own default and is the wrong one in any bar of `sm`
   * controls — the trigger simply stood taller than everything beside it, with no way to say
   * otherwise.
   */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /**
   * Size of the items in the list. Defaults to `size`.
   *
   * Separate because the two are separate: the trigger has to fit whatever chrome it sits in, and the
   * list has to be readable — and those pull apart at the small end. The shell's panel titlebar wants
   * a 24px trigger and would be unreadable with 12px items.
   *
   * `size` used to reach the trigger alone, so a menu asking to be small got a small button and a
   * full-size list, which is how the panel menu ended up with items visibly larger than the panel's
   * own controls.
   */
  itemSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  class?: string;
  styles?: Record<string, string | number>;
}
