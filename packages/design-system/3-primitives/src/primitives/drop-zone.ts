import { DRAG_CHANGE_EVENT, type DragPayload, dragSession, type DragZone } from '@we/drag';
import { css, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

import { LayoutElement } from '../shared/design-system-element';

const CSS_STYLES = css`
  :host {
    --we-drop-zone-host-display: block;
    /*
      The containing block for the ring below, declared as the DS custom property rather than as a
      plain position declaration.

      It WAS a plain one, and it did nothing. Every DS element adopts a generated stylesheet *after*
      its own Lit styles — last wins — and that sheet sets every host-layout property from a custom
      property, position among them. Unset, the var is empty, the declaration is invalid at
      computed-value time, and the host falls back to static.

      So the ring laid itself out against the nearest ancestor that *was* positioned — the docked
      panel's frame — and every zone in the panel drew its feedback over the whole panel. Hovering a
      folder tinted the entire Pocket, which reads exactly like the folder not being a target at all.
      Setting the property puts the value in the channel the generated rule reads, so a template
      passing its own position still overrides it. See drop-zone.test.ts.
    */
    --we-drop-zone-position: relative;
    display: var(--we-drop-zone-host-display, block);
  }

  /*
    The feedback is painted INSIDE the zone, on a pseudo-element inset to its own bounds.

    It was an outline with outline-offset: 2px on [part='base'], which draws 2px *outside* the box —
    and every zone that matters is inside something that clips: a docked panel sets overflow hidden,
    a breadcrumb strip sets overflow-x auto, a list sits in a scroll area. So the ring was there and
    shaved off on exactly the sides that mattered, which reads as no feedback at all rather than as
    clipped feedback. Anything drawn within the host's own bounds cannot be clipped by an ancestor
    without the content being clipped too.

    On :host rather than [part='base'] because the host is the box the session measured for
    hit-testing. A ring around anything else would be a promise about a different rectangle.
  */
  :host::after {
    content: '';
    position: absolute;
    inset: 0;
    /*
      The shape of whatever is clipping this, when it says so.

      A zone that fills a rounded, overflow-hidden container — a docked panel is the case — has
      square corners of its own, so a square ring inside a 16px radius gets its corners shaved off
      exactly where the curve is. The container is the only thing that knows its own shape, so it
      publishes it: the dock frame sets --we-drop-zone-radius on the region it hands a module, and
      anything else falls back to a radius of its own.
    */
    border-radius: var(--we-drop-zone-radius, var(--we-radius-400, 8px));
    pointer-events: none;
    opacity: 0;
    transition:
      opacity var(--we-transition-200, 150ms) var(--we-ease-standard),
      background-color var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  /*
    Armed: a drag this zone would take is running somewhere. Deliberately rare — see the noArm
    property. It answers "this panel is a place things go", which is worth saying once about a
    container and not at all about each of the rows inside it.

    The same ring weight as the target state, not a thinner one. The two states are already told
    apart by the fill, which is the louder signal of the pair, so making the ring grow as well said
    the same thing twice — and left the armed state too faint to read at panel size, where a hairline
    around a large box reads as an artefact rather than as an outline.
  */
  :host([data-we-drop-armed])::after {
    opacity: 1;
    box-shadow: inset 0 0 0 var(--we-drop-zone-ring, 2px) var(--we-role-accent, #93c5fd);
  }

  /*
    Target: releasing now lands here. A tinted wash as well as a ring, because at this point the
    question is no longer "where could this go" but "is it going *there*" — and a ring alone is hard
    to attribute when zones are nested three deep, as they are in a folder inside a panel.

    A wash mixed toward transparent, NOT the accent-soft role. This paints over the zone's
    contents, so an opaque fill hides them: covering a whole panel with a flat colour is the one
    thing a drop indicator must not do, since what is already in there is what you are deciding
    against. The dock's snap targets can use the solid role because they float over empty screen.

    color-mix toward transparent rather than an opacity on the box, for the same reason the panel
    frame's glass does it that way: opacity would fade the ring along with the fill, and the ring is
    the part that has to stay legible.
  */
  :host([data-we-drop-target])::after {
    opacity: 1;
    box-shadow: inset 0 0 0 var(--we-drop-zone-ring, 2px) var(--we-role-accent, #93c5fd);
    background: color-mix(in srgb, var(--we-role-accent, #93c5fd) 14%, transparent);
  }

  /*
    The hint: what a drop here will do, in words, while there is something to drop.

    A ring says where, and says it about a rectangle. Around a feed holding one post the rectangle is
    that post, so the ring read as "drop onto this post" — the one thing it did not mean. Words fix
    what geometry cannot.

    Absolutely placed at the top of the zone, and a sibling of [part='base'] rather than inside it:
    base lays its children out, and a hint in that flow took a column beside the content and was
    squeezed to fit it. Out of flow it takes no room and moves nothing when it appears.
  */
  [part='hint'] {
    position: absolute;
    top: var(--we-space-300, 12px);
    left: 50%;
    z-index: 1;
    transform: translateX(-50%);
    max-width: calc(100% - 2 * var(--we-space-300, 12px));
    overflow: hidden;
    text-overflow: ellipsis;
    padding: var(--we-space-200, 8px) var(--we-space-400, 16px);
    border-radius: var(--we-radius-300, 8px);
    pointer-events: none;
    background: var(--we-role-accent, #3b82f6);
    color: var(--we-role-on-accent, #fff);
    /*
      Set, not inherited. The zone adopts no shared primitive stylesheet, so nothing on its host names
      the design system's face, and a hint is the one piece of text this element draws itself.
      Resolved here rather than at :root, so a space's theme changing the face moves this too.
    */
    font-family: var(--we-font-family);
    line-height: var(--we-line-height-normal, 1.5);
    font-size: var(--we-font-size-200, 14px);
    font-weight: var(--we-font-weight-medium, 500);
    white-space: nowrap;
    box-shadow: var(--we-shadow-md, 0 4px 12px rgb(0 0 0 / 20%));
    opacity: 0;
    transition: opacity var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  :host([data-we-drop-armed]) [part='hint'],
  :host([data-we-drop-target]) [part='hint'] {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    :host::after,
    [part='hint'] {
      transition: none;
    }
  }
  /* The person's own Motion setting, which a shadow root sees through its host's ancestors. */
  :host-context([data-we-motion='reduced'])::after,
  :host-context([data-we-motion='reduced']) [part='hint'] {
    transition: none;
  }
`;

/**
 * Anything a `we-draggable` can be dropped into.
 *
 * The receiving half of the pair, and the same rung: two custom elements and an existing `$invoke`,
 * so a template can make a region a drop target without a code change.
 *
 * ```json
 * { "type": "we-drop-zone",
 *   "props": { "accepts": "CollectionBlock,Space,Agent",
 *              "onDropped": { "$invoke": "modules.pocket.gather", "args": [{ "$": "event.detail" }] } },
 *   "children": [ "…the panel…" ] }
 * ```
 *
 * ## It emits intent, it never mutates
 *
 * Exactly `we-sortable`'s rule, and for the same reason: what a drop *means* differs. A panel writes
 * a record, a composer inserts a block, a board records a position. A primitive that assumed one of
 * those would be useless to the others.
 *
 * ## `accepts` is a list of entity names, as a string
 *
 * A comma-separated string rather than an array because that is what an HTML attribute is, and
 * because a schema writing `"accepts": "CollectionBlock,Space"` needs no expression. Empty means
 * "anything", which is right for a general-purpose tray and wrong for a composer — say what you
 * take.
 *
 * ## Zones nest, and the innermost one wins
 *
 * A folder inside a panel, a card inside a board. Hit-testing picks the innermost accepting zone
 * and fires exactly one drop — and these events **do not bubble**, so that decision survives the
 * DOM. See `_zone` for what happened when they did.
 *
 * Give every nested zone `noArm`, so picking something up speaks once about the container rather
 * than once about every row inside it.
 *
 * @fires dropped - detail: the `DragPayload`, on a completed drop. Does not bubble
 * @fires dropenter / dropleave - so a zone can open, highlight, or scroll itself. Do not bubble
 */
@customElement('we-drop-zone')
export default class DropZone extends LayoutElement {
  static styles = [CSS_STYLES];

  /** Entity names this zone takes, comma-separated. Empty means anything. */
  @property({ type: String, reflect: true }) accepts = '';

  /** Refuse everything, while still rendering. For a panel that is read-only or still loading. */
  @property({ type: Boolean, reflect: true }) disabled = false;

  /**
   * Suppress the quiet "you could drop here" ring shown while any acceptable drag is running.
   *
   * Arming is on by default, because a target nobody can see is a target nobody uses. **Set this on
   * every zone nested inside another one.** Arming answers "where could this go", and that is a
   * question about a *container*: a Pocket three folders deep armed nine nested rectangles the
   * moment a card was picked up, which read as an error state and buried the one thing worth
   * saying. A zone with `noArm` still highlights when the pointer is actually over it, which is the
   * different — and by then more useful — question of whether it is going *there*.
   */
  @property({ type: Boolean }) noArm = false;

  /**
   * Refuse anything picked up inside this zone, and inside any zone nested within it.
   *
   * For a container whose drop means "keep a copy of this": once it holds the thing, releasing
   * changes nothing, so lighting up is a promise it cannot keep. The Pocket sets it — dragging one
   * of its own rows used to arm the whole panel as though the row were being gathered in.
   *
   * Off by default, because the opposite is just as common: a board or a list takes its own items
   * back constantly, and that is a move rather than a second copy.
   */
  @property({ type: Boolean }) noSelf = false;

  /**
   * What dropping here does, in words — "Drop to post it here". Shown only while a drag this zone
   * would take is running, as a badge at the top of the zone, over its content.
   *
   * For a zone whose shape does not explain itself: a feed with one post in it is, to the eye, that
   * post. Leave it empty for a zone that is obviously a container, like a panel.
   */
  @property({ type: String }) hint = '';

  @state() private _armed = false;

  private _unregister: (() => void) | null = null;
  /** Kept so arming can ask the session about *this* zone, rather than guessing from its own props. */
  private _zoneRef: DragZone | null = null;

  connectedCallback() {
    super.connectedCallback();
    this._zoneRef = this._zone();
    this._unregister = dragSession.registerZone(this._zoneRef);
    document.addEventListener(DRAG_CHANGE_EVENT, this._onDragChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._unregister?.();
    this._unregister = null;
    this._zoneRef = null;
    document.removeEventListener(DRAG_CHANGE_EVENT, this._onDragChange);
    this.removeAttribute('data-we-drop-armed');
  }

  /**
   * These events do **not** bubble, and that is the whole point.
   *
   * They used to, and a drop into a folder inside the Pocket then wrote the item twice — once into
   * the folder, and once into the folder being looked at, because the inner zone's `dropped` rose
   * through the DOM to the panel's own zone, whose handler is an ordinary listener on its element.
   * Two records from one drop, in two places, with nothing to say which was meant.
   *
   * The session has already decided: hit-testing picks the innermost accepting zone and fires
   * exactly one `onDrop`. The event is *addressed* to that zone, so an ancestor receiving it is not
   * a feature that happens to be inconvenient here — it is the session's decision being undone by
   * DOM mechanics. Nesting zones is the ordinary case (a folder in a panel, a card in a board), so
   * this had to be right in the primitive rather than worked around at each call site.
   *
   * `composed` still matters: the listener sits on the host, and a consumer inside another
   * component's shadow root must be able to hear its own zone.
   */
  private _zone(): DragZone {
    const emit = (name: string, detail?: unknown) =>
      this.dispatchEvent(new CustomEvent(name, { detail, bubbles: false, composed: true }));
    const refusesOwn = () => this.noSelf;

    return {
      el: this,
      accepts: (payload) => this._accepts(payload),
      // A getter, not a copy: the zone object is registered once at connect, and a template may
      // bind this prop to an expression that changes long afterwards.
      get rejectsOwn() {
        return refusesOwn();
      },
      onEnter: () => emit('dropenter'),
      onLeave: () => emit('dropleave'),
      onDrop: ({ payload }) => emit('dropped', payload),
    };
  }

  private _accepts(payload: DragPayload): boolean {
    if (this.disabled) return false;
    if (!this.accepts.trim()) return true;
    const allowed = this.accepts
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    return payload.items.every((item) => allowed.includes(item.ref.entity));
  }

  /**
   * Arm while an acceptable drag is running.
   *
   * Read off the session at the moment it changes rather than polled: the session announces on
   * `document`, so a zone mounted mid-drag still learns about the drag in flight when the next one
   * starts, and one unmounted mid-drag simply stops listening.
   */
  private _onDragChange = () => {
    /*
      The session's verdict, not this element's own `accepts`.

      It was the latter, and it could not see the rules the session applies on top — never into the
      thing being dragged, and `rejectsOwn`. So a panel that had just refused a drag still drew its
      ring around itself, advertising a target that would decline the drop.
    */
    const armed = !this.noArm && !!this._zoneRef && dragSession.wouldAccept(this._zoneRef);
    if (armed === this._armed) return;
    this._armed = armed;
    if (armed) this.setAttribute('data-we-drop-armed', '');
    else this.removeAttribute('data-we-drop-armed');
  };

  render() {
    return html`${this.hint ? html`<div part="hint" aria-hidden="true">${this.hint}</div>` : null}
      <div part="base"><slot></slot></div>`;
  }
}
