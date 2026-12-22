import {
  Accessor,
  children as resolveChildren,
  createMemo,
  createSignal,
  Index,
  type JSX,
  Show,
  untrack,
} from 'solid-js';

export type * from './DropdownMenu.types';
import type {
  DropdownMenuAction,
  DropdownMenuGroup,
  DropdownMenuProps,
  DropdownMenuToggle,
} from './DropdownMenu.types';

// Solid-specific: toggle items can pass reactive accessors for checked state
type SolidDropdownMenuToggle = Omit<DropdownMenuToggle, 'checked'> & {
  checked: Accessor<boolean> | boolean;
};
type SolidDropdownMenuEntry =
  | DropdownMenuAction
  | SolidDropdownMenuToggle
  | (Omit<DropdownMenuGroup, 'items'> & { items: SolidDropdownMenuEntry[] })
  | { type: 'divider' };
type SolidDropdownMenuProps = Omit<DropdownMenuProps, 'items'> & {
  items: SolidDropdownMenuEntry[];
  /**
   * What to press, when it is not a button with a glyph and a word — a stack of faces, say.
   *
   * Content that is not a control — the stack of faces — is drawn inside a bare `we-button`, so it
   * is still focusable and still opens on Enter. Content that already is one (a `we-button`, a rail
   * row) is the trigger itself; see `controlTrigger`. Either way it replaces
   * `triggerIcon`/`triggerLabel`, and `triggerTitle` becomes its accessible name rather than a
   * tooltip, since content rich enough to be a trigger usually brings a tooltip of its own.
   */
  children?: JSX.Element;
};

/** What counts as a control when a custom trigger is one — see `controlTrigger`. */
const CONTROL = 'we-button, button, a[href], [role="button"]';

/**
 * The control an element is, or holds inside wrappers that draw no box and hold nothing else.
 * Undefined when anything else is there — content with a control somewhere inside it is not one.
 */
function controlWithin(el: HTMLElement): HTMLElement | undefined {
  let at: Element | null = el;
  while (at instanceof HTMLElement) {
    if (at.matches(CONTROL)) return at;
    if (
      at.style.display !== 'contents' ||
      at.childElementCount !== 1 ||
      at.textContent !== at.firstElementChild?.textContent
    ) {
      return undefined;
    }
    at = at.firstElementChild;
  }
  return undefined;
}

/**
 * A control trigger, placed in the popover's trigger slot by its outermost element. `triggerTitle`
 * names it only where it is otherwise unnamed: `we-button` takes a name through `label`, which
 * reaches its inner `<button>`.
 */
function slotted(outer: HTMLElement, control: HTMLElement, title: string | undefined): HTMLElement {
  outer.slot = 'trigger';
  if (title && !control.getAttribute('aria-label')) {
    if ('label' in control) {
      if (!(control as { label?: string }).label) (control as { label?: string }).label = title;
    } else {
      control.setAttribute('aria-label', title);
    }
  }
  return outer;
}

/**
 * DropdownMenu
 *
 * A flexible dropdown menu supporting action items, toggle items,
 * collapsible groups, and dividers.
 *
 * - Action items fire a callback and close the menu.
 * - Toggle items flip a checked state and keep the menu open.
 * - Groups organize items under collapsible headers.
 * - Dividers add visual separation between sections.
 *
 * @ai Flexible dropdown menu for actions, toggles, and grouped items. Use for context menus, settings panels, layer controls, and command palettes.
 *
 * @example
 * ```tsx
 * <DropdownMenu
 *   triggerLabel="Options"
 *   triggerIcon="dots-three"
 *   items={[
 *     { id: 'edit', label: 'Edit', icon: 'pencil', onAction: handleEdit },
 *     { id: 'duplicate', label: 'Duplicate', icon: 'copy', onAction: handleDuplicate },
 *     { type: 'divider' },
 *     { type: 'toggle', id: 'pin', label: 'Pinned', icon: 'push-pin', checked: isPinned, onToggle: togglePin },
 *     { type: 'divider' },
 *     { id: 'delete', label: 'Delete', icon: 'trash', tone: 'danger', onAction: handleDelete },
 *   ]}
 * />
 * ```
 */
export function DropdownMenu(props: SolidDropdownMenuProps) {
  let popoverRef: HTMLElement | undefined;

  // Track group collapse states
  const [groupStates, setGroupStates] = createSignal<Record<string, boolean>>({});

  const closeMenu = () => {
    popoverRef?.removeAttribute('open');
  };

  // Resolved once: reading `props.children` twice would build the trigger twice.
  const customTrigger = resolveChildren(() => props.children);

  /*
    A trigger that is already a control, which takes the trigger slot as it is.

    Wrapping it in the bare button as well, as every custom trigger used to be, did two things wrong.
    It nested a button inside a button, which is invalid markup and two controls where a keyboard or
    a screen reader should meet one. And it boxed the trigger in an inline button that shrinks to its
    content, so a trigger asking for `width: 100%` — a rail row — got the width of its own content
    instead, and stood narrower than every row beside it.

    One element only, and only when it is the control: the popover listens for a click on its trigger
    part and a press on this bubbles there, and Enter on a button is a click.

    The control may be inside wrappers that draw nothing. The schema renderer puts every node in a
    `display: contents` div, so from a schema the trigger arrives as a div holding the button; the
    walk sees through those. The outermost element is the one slotted, for the reason the renderer
    slots its wrapper rather than the node inside it: slot assignment considers direct children only.
  */
  const controlTrigger = createMemo(() => {
    const nodes = customTrigger.toArray();
    const only = nodes.length === 1 ? nodes[0] : undefined;
    if (!(only instanceof HTMLElement)) return undefined;
    const control = controlWithin(only);
    return control ? { outer: only, control } : undefined;
  });

  const handleAction = (item: DropdownMenuAction) => {
    if (item.disabled) return;
    item.onAction?.();
    props.onSelect?.(item);
    setQuery('');
    closeMenu();
  };

  const handleToggle = (item: SolidDropdownMenuToggle) => {
    if (item.disabled) return;
    item.onToggle?.();
    // Reported with `checked` as a plain value, whichever way the entry carried it — a schema reads
    // `arg.checked`, and an accessor there would be a function it cannot call.
    props.onSelect?.({ ...item, checked: isChecked(item) });
  };

  /*
    The search query, when the menu is searchable.

    Cleared when an action closes the menu, so the next opening starts from the whole list. A menu
    closed by clicking away keeps it — the popover owns that dismissal and says nothing about it —
    which leaves somebody's half-typed name where they left it, the better of the two failures.
  */
  const [query, setQuery] = createSignal('');
  const matches = (entry: SolidDropdownMenuEntry | undefined): boolean => {
    const needle = query().trim().toLowerCase();
    if (!needle || !entry) return true;
    if (entry.type === 'divider') return false;
    if (entry.type === 'group') return entry.items.some((item) => matches(item));
    return String(entry.label ?? '')
      .toLowerCase()
      .includes(needle);
  };

  const isChecked = (item: SolidDropdownMenuToggle): boolean => {
    return typeof item.checked === 'function' ? item.checked() : item.checked;
  };

  /*
    Flips what is on screen, not what was last remembered. A group nobody has touched has no entry
    here, so flipping the entry turned "unset" into "collapsed" — which a group that started collapsed
    already was, and the first press did nothing. Its declared default is part of what is on screen.
  */
  const toggleGroup = (group: DropdownMenuGroup) => {
    setGroupStates((prev) => ({ ...prev, [group.id]: !isGroupCollapsed(group) }));
  };

  const isGroupCollapsed = (group: DropdownMenuGroup): boolean => {
    const internalState = groupStates()[group.id];
    return internalState !== undefined ? internalState : (group.collapsed ?? false);
  };

  /** The size each entry is drawn at: `we-menu-item`'s table, which a theme restates. */
  const itemSize = () => props.itemSize ?? props.size ?? 'md';

  /** What leads an entry: its face if it is a person, otherwise its glyph. */
  const leading = (getItem: () => { icon?: string; avatar?: DropdownMenuAction['avatar'] }) => (
    <Show
      when={getItem().avatar}
      fallback={
        <Show when={getItem().icon}>
          <we-icon name={getItem().icon} />
        </Show>
      }
    >
      <we-avatar
        size="xs"
        image={getItem().avatar?.image ?? ''}
        hash={getItem().avatar?.hash ?? ''}
        prop:ringColor={getItem().avatar?.tone ?? ''}
      />
    </Show>
  );

  /*
    Every binding reads through the accessor, rather than off a snapshot taken once.

    `const item = getItem()` at the top of a render function runs exactly once — at creation, outside
    any reactive scope — so a menu built from data was frozen at whatever the data said the first
    time it was opened. A label bound to a store, an entry that becomes disabled while the menu is
    up, a variant that turns danger: none of them ever changed on screen. `Index` gives a reactive
    accessor *per position* precisely so this can work; the snapshot threw that away.

    The handler still closes over the accessor rather than the value, so a click acts on the entry as
    it is now and not as it was when the menu opened.
  */
  const renderActionItem = (getItem: () => DropdownMenuAction) => {
    return (
      <we-menu-item
        on:select={() => handleAction(getItem())}
        selected={Boolean(getItem().selected)}
        tone={getItem().tone}
        disabled={Boolean(getItem().disabled)}
        size={itemSize()}
      >
        {leading(getItem)}
        <we-text>{getItem().label}</we-text>
        <Show when={getItem().selected}>
          <we-icon name="check" size="xs" weight="bold" color="accent" ml="auto" />
        </Show>
      </we-menu-item>
    );
  };

  const renderToggleItem = (getItem: () => SolidDropdownMenuToggle) => {
    const checked = createMemo(() => isChecked(getItem()));

    return (
      <we-menu-item
        on:select={() => handleToggle(getItem())}
        selected={checked()}
        disabled={Boolean(getItem().disabled)}
        size={itemSize()}
      >
        {leading(getItem)}
        <we-text>{getItem().label}</we-text>
        <Show when={checked()}>
          <we-icon name="check" size="xs" weight="bold" color="accent" ml="auto" />
        </Show>
      </we-menu-item>
    );
  };

  /*
   * A group's heading is set small, in capitals and spaced out, so it reads as the name of what
   * follows rather than as one more entry. Beside a list of people especially: "Reviewing" and
   * "Ana" are both a capitalised word in the same size, and only the caret told them apart.
   * `we-text`'s `overline` variant, so a theme's overline type role reaches it with every other
   * group name.
   */
  const renderGroup = (getGroup: () => DropdownMenuGroup & { items: SolidDropdownMenuEntry[] }) => {
    // Through the accessor throughout, for the reason spelled out above `renderActionItem`.
    // Open while somebody is searching: a match inside a closed group is a match nobody can see.
    const collapsed = createMemo(() => isGroupCollapsed(getGroup()) && !query().trim());
    const groupItems = createMemo(() => getGroup().items);

    return (
      <>
        {/* Collapsible header */}
        <Show when={getGroup().collapsible !== false}>
          <we-menu-item
            on:select={() => !getGroup().disabled && toggleGroup(getGroup())}
            opacity={getGroup().disabled ? 0.5 : 1}
            cursor={getGroup().disabled ? 'not-allowed' : 'pointer'}
            color="text-faint"
            prop:hoverProps={{ color: 'text-muted' }}
          >
            <we-icon name={collapsed() ? 'caret-right' : 'caret-down'} size="xs" />
            <we-text variant="overline">{getGroup().label}</we-text>
          </we-menu-item>
        </Show>

        {/* Non-collapsible header */}
        <Show when={getGroup().collapsible === false}>
          <we-menu-item color="text-muted" cursor="default" pointerEvents="none">
            <we-text variant="overline">{getGroup().label}</we-text>
          </we-menu-item>
        </Show>

        {/* Group items */}
        <Show when={!collapsed()}>
          <Index each={groupItems()}>{renderEntry}</Index>
        </Show>
      </>
    );
  };

  const renderDivider = () => {
    return <we-divider />;
  };

  const renderBody = (getEntry: () => SolidDropdownMenuEntry) => {
    // Read once, untracked: the caller rebuilds this only when the entry's kind changes.
    const entry = untrack(getEntry);

    if (entry.type === 'divider') {
      return renderDivider();
    }

    if (entry.type === 'group') {
      return renderGroup(getEntry as () => DropdownMenuGroup & { items: SolidDropdownMenuEntry[] });
    }

    if (entry.type === 'toggle') {
      return renderToggleItem(getEntry as () => SolidDropdownMenuToggle);
    }

    // Default: action item (type is 'action' or undefined)
    return renderActionItem(getEntry as () => DropdownMenuAction);
  };

  /**
   * An entry that is currently nothing renders nothing — and starts rendering when it stops being
   * nothing.
   *
   * This is what makes a *conditional* item expressible from a schema. `items` is a prop, so an
   * entry can be a `$if`, and a `$if` with no `else` resolves to `undefined` — which arrives here
   * as a hole in the array. Reading `.type` off it threw, so the only way to vary a menu's contents
   * was to abandon the component and hand-roll a `we-menu`, which is what the call bar did for its
   * one conditional toggle.
   *
   * The hole is left **in place** rather than filtered out, and the check is a memo rather than the
   * obvious early `return null`. Both are about `Index`, which keys by position: filtering would
   * shift every later entry into a row built for a different item, and a snapshot taken once at
   * creation would never see the condition change, so the entry would be right at mount and frozen
   * afterwards. A hole holds its index, and the memo re-reads it.
   *
   * `hidden` is the same thing said on the entry: a value expression cannot wrap an entry that
   * carries a handler, so the condition travels on the entry and is read here, by position, exactly
   * as a hole is.
   */
  const renderEntry = (getEntry: () => SolidDropdownMenuEntry) => {
    const present = createMemo(() => {
      const entry = getEntry();
      return Boolean(entry) && !('hidden' in entry && entry.hidden) && matches(entry);
    });
    /*
      Built once per kind of entry, not once per entry object.

      The body used to be built inside the `Show`, and it reads the entry to decide what to draw — so
      that read was tracked by the `Show`, and every time `items` was recomputed (a new array of new
      objects, which is every time a menu built from data re-derives) every row was thrown away and
      built again. On screen that was the hovered row's background fading out and back in a second
      after a press, when the data caught up; underneath it was worse — a row replaced between the
      press and the release takes the click with it, so a quick second press sometimes did nothing.

      Keyed on the kind instead: a toggle stays the same element while its label, tick and face
      follow the entry through the accessor, and only a position that stops being a toggle is rebuilt.
    */
    const kind = createMemo(() => (present() ? (getEntry()?.type ?? 'action') : undefined));
    return (
      <Show when={kind()} keyed>
        {(_kind) => renderBody(getEntry)}
      </Show>
    );
  };

  /*
    What is written on the trigger.

    The "Options" fallback applies only where there is no glyph either — a trigger with *nothing* on
    it is unusable, so something has to be written. Where an icon was given, an absent label means
    icon-only: it used to mean "icon, followed by the word Options", which is the least informative
    word available for a menu that always has a subject, and every icon-only caller in the repo was
    silently rendering it. An explicit '' still reads as icon-only, as it always did.
  */
  const label = () => (props.triggerIcon ? (props.triggerLabel ?? '') : (props.triggerLabel ?? 'Options'));

  /**
   * A glyph and nothing else — so the trigger is a square, not a pill.
   *
   * Inferred rather than asked for, because the two always travel together: without `square` the
   * size's horizontal padding still applies, and an icon-only trigger comes out wider than it is
   * tall beside every hand-written icon button in the app, all of which pass `square`. There is no
   * caller who wants one glyph in a rounded rectangle.
   */
  const iconOnly = () => Boolean(props.triggerIcon) && !label();

  /*
    The trigger is `we-button`'s own `secondary` — a filled neutral control — rather than the
    hardcoded `bg="surface-active" color="text"` this used to carry over the default `primary`.

    Identical at rest: `controlSurface` was added for exactly this family of things (a secondary
    button, a slider track, a count chip), all of which were borrowing `surfaceActive`, and it was
    given that same value so nothing moved. What changes is the part the override never reached.
    `bg` and `color` were overridden; `hoverProps` and `activeProps` were not, so `primary`'s
    survived the merge and the trigger hovered to the *accent* — beside neighbours going to
    `surfaceHover`, and in a theme where the accent is loud, alarmingly.
  */
  const trigger = (slot: string) => (
    <we-button
      /*
        Required, and `''` rather than omitted where the button is nested inside the tooltip.

        Solid assigns *properties* on a custom element rather than attributes, and `HTMLElement.slot`
        is a non-nullable DOMString: an optional parameter left off writes the string "undefined",
        which names a slot nothing declares, and the trigger silently renders nowhere. `''` is the
        spelling for "the default slot", which is what an omitted `slot` attribute already means.
      */
      slot={slot}
      size={props.size}
      variant={props.triggerVariant ?? 'soft'}
      tone={props.triggerTone}
      square={iconOnly()}
      aria-label={iconOnly() ? (props.triggerTitle ?? 'Options') : undefined}
      // `aria-label` on the host does not reach the inner `<button>`; `label` does — see `slotted`.
      label={iconOnly() ? (props.triggerTitle ?? 'Options') : ''}
    >
      <Show when={props.triggerIcon}>
        <we-icon name={props.triggerIcon} />
      </Show>
      {label()}
    </we-button>
  );

  return (
    <we-popover
      ref={popoverRef}
      class={`we-dropdown-menu ${props.class || ''}`}
      styles={props.styles}
      placement={props.placement || 'bottom'}
      trigger={props.trigger === 'context' ? 'context' : 'click'}
      data-we-menu
    >
      {/*
        The tooltip takes the trigger slot and the button sits inside it, rather than the other way
        round: slot assignment considers a shadow host's *direct* children, so whichever element is
        outermost is the one that has to carry `slot`.
      */}
      <Show
        when={!customTrigger()}
        fallback={
          <Show
            when={props.trigger === 'context' ? { outer: customTrigger.toArray()[0] as HTMLElement } : controlTrigger()}
            fallback={
              <we-button
                slot="trigger"
                variant="bare"
                size={props.size}
                aria-label={props.triggerTitle}
                label={props.triggerTitle ?? ''}
              >
                {customTrigger()}
              </we-button>
            }
          >
            {(trigger) => {
              const { outer, control } = trigger() as { outer: HTMLElement; control?: HTMLElement };
              if (control) return slotted(outer, control, props.triggerTitle);
              outer.slot = 'trigger';
              return outer;
            }}
          </Show>
        }
      >
        <Show when={props.triggerTitle} fallback={trigger('trigger')}>
          <we-tooltip slot="trigger" content={props.triggerTitle} placement="bottom">
            {trigger('')}
          </we-tooltip>
        </Show>
      </Show>

      <we-menu slot="content">
        {/*
          What the menu is about, above its entries and apart from them: a face and a name, set as a
          heading rather than an entry, with a rule under it.
        */}
        <Show when={props.heading}>
          {(heading) => (
            <>
              <div
                data-menu-heading
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  gap: 'var(--we-space-200)',
                  padding: 'var(--we-space-150) var(--we-space-300) var(--we-space-200)',
                  'min-width': '0',
                }}
              >
                <Show when={heading().avatar}>
                  {(avatar) => (
                    <we-avatar
                      size="sm"
                      shape="tile"
                      fill="vivid"
                      image={avatar().image ?? ''}
                      hash={avatar().hash ?? ''}
                      hue={avatar().hue}
                      initials={avatar().name ?? heading().label}
                    />
                  )}
                </Show>
                <we-text fontWeight="semibold" truncate>
                  {heading().label}
                </we-text>
              </div>
              <we-divider />
            </>
          )}
        </Show>
        <Show when={props.searchable}>
          {/*
            Inside the menu rather than above it, so it sits in the same panel; the menu's own keys
            are arrows, Home and End, and the two that belong to a caret are kept here.
          */}
          <div
            style={{ padding: '0 var(--we-space-200) var(--we-space-200)' }}
            on:keydown={(event: KeyboardEvent) => {
              if (event.key === 'Home' || event.key === 'End') event.stopPropagation();
            }}
          >
            <we-input
              size={itemSize()}
              width="100%"
              placeholder={props.searchPlaceholder ?? 'Search'}
              value={query()}
              on:input={(event: CustomEvent<string>) => setQuery(String(event.detail ?? ''))}
            />
          </div>
        </Show>
        <Index each={props.items}>{renderEntry}</Index>
      </we-menu>
    </we-popover>
  );
}
