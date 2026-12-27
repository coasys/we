/**
 * LayoutStore — the app's furniture: the panels and docks, how the reader has arranged them, the
 * frames the app and its template lanes declare, the outlets a template draws its sections into, and
 * the window they are all laid out against.
 *
 * The one dock store. Its parts are under `layout/`, each a factory over the reactivity port: the
 * arrangement the reader has made (`arrangement.ts`), the docks resolved from it (`docks.ts`),
 * dragging them (`dockDrag.ts`), and the panels an interface declares (`templatePanels.ts`), with
 * what they keep and how a frame is drawn beside them (`storage.ts`, `dockStyle.ts`). The geometry is
 * `kernels/dockLayout.ts`, pure; this store reads the registry, the window and its own signals, and
 * hands their values to it.
 *
 * It also holds the state a composition used to share with every other in the page: the app's frame
 * and its edges' frames, the template lanes' frames, the panel instances on screen and the outlets
 * registered — made here, once per composition, so two compositions in one page (a reconnect, a
 * test) never draw each other's. What a panel wishes — where the editor's or a module's panel opens —
 * stays with its owner, read through the dock registry, which is still one per page.
 *
 * Built after the shell store, whose views it reads: an overlay up puts the panels away.
 *
 * Written against the reactivity port.
 */
import type { DockEdge } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import type { PanelFrame, TemplateMeta, TemplatePanel, TemplateSchema } from '@we/schema-shared';

import {
  type AppFrame,
  type ContentInset,
  type CoveringEdgeLane,
  type EdgeLane,
  type EdgeLaneBoxes,
  type FloatPlacement,
  type LaneSection,
  NARROW_VIEWPORT_PX,
  type ResizeSide,
  type SnapPoint,
} from '../kernels/dockLayout';
import type { PlatformPort } from '../platform/port';
import { createAppFrame } from '../registries/appFrame';
import { createHomeLanes, createLaneFrames, type HomeLane } from '../registries/homeLanes';
import { createPanelInstances, type PanelInstance } from '../registries/panelInstances';
import { createLayoutArrangement } from './layout/arrangement';
import { createLayoutDockDrag } from './layout/dockDrag';
import { createLayoutDocks } from './layout/docks';
import type { DockStyle, DropSlotStyle } from './layout/dockStyle';
import { createRailOpen } from './layout/railOpen';
import { createLayoutTemplatePanels } from './layout/templatePanels';
import type { ShellStore } from './ShellStore';

/**
 * What `saveArrangementAsTemplate` needs from outside this store: the schema on screen, and a
 * library to put a copy in. See `provideTemplateSaver`.
 */
export interface TemplateSaver {
  current: () => TemplateSchema | undefined;
  save: (schema: TemplateSchema) => Promise<boolean>;
}

/** A frame for each window edge an app declares one for. */
export type EdgeFrames = Partial<Record<'left' | 'right' | 'top' | 'bottom', PanelFrame>>;

/**
 * The state the parts read and publish that is not theirs to make: the app's frame and its edges'
 * frames, the template lanes' frames, the panel instances on screen, and the outlets on screen. Made
 * by the store, once per composition.
 */
export interface LayoutFrames {
  appFrame: Accessor<AppFrame>;
  appEdgeFrames: Accessor<EdgeFrames>;
  laneFrames: Accessor<Record<string, PanelFrame>>;
  publishPanelInstances: (next: Record<string, PanelInstance>) => void;
  homeLanes: () => HomeLane[];
}

export interface LayoutStore {
  /**
   * Tell the shell which modules are active here, so a dock's *request* is gated the way its frame
   * is. Wiring: the composition hands it `SpaceStore`'s answer, and nothing else should. See
   * `moduleGate`.
   */
  provideModuleGate: (gate: (moduleId: string) => boolean) => void;
  /**
   * Tell the shell whether a dataset id is the space on screen, so a panel instance bound to
   * one (the space chats) shows only while its space is — hidden, not closed, elsewhere. Wiring:
   * the composition hands it `SpaceStore`'s answer, and nothing else should. See `moduleGate`.
   */
  provideDatasetOnScreen: (gate: (datasetId: string) => boolean) => void;
  /**
   * Tell the shell whose instance records these are — the signed-in agent's DID. Wiring: the
   * composition hands it `SessionStore`'s, and nothing else should. Kept panel instances read and write
   * under it, so a logout without a reload shows the next agent nothing of the last one's.
   */
  provideAgentDid: (did: () => string | undefined) => void;
  /**
   * Every registered dock's resolved box, keyed by dock id.
   *
   * Read from schema through `dockGeometryPath` — the frame a dock is wrapped in binds each of its
   * geometric props to a path into this object, so a panel changing edge or size rewrites props on
   * a container that stays mounted rather than rebuilding it.
   */
  dockGeometry: Accessor<Record<string, DockStyle>>;
  /** What the content viewport gives up to docked panels, in pixels per edge. */
  contentInset: Accessor<ContentInset>;
  /**
   * What floating panels are *covering*, in pixels per edge — the counterpart to `contentInset`.
   *
   * A floating panel takes no room, so it contributes nothing to `contentInset` and the content
   * region is the whole area. It still sits over part of it, and a surface drawing into its own box
   * cannot see which part. Read this to keep something in the clear — a board putting a new card
   * where the reader can actually see it, a toast, a first-run pointer, a composer pinned to the
   * bottom of a view. Floating chrome counts too: the call bar along the bottom, while it is up.
   */
  coveredInset: Accessor<ContentInset>;
  /** True while a dock is being dragged, so transitions can be suspended and the edge track the cursor. */
  dockResizing: Accessor<boolean>;
  /**
   * Whether any panel is maximised — read by the app's own chrome, which hides while one is.
   *
   * Full screen means the whole window, so the sidebar and the module rail take themselves out of
   * the layout rather than sitting on top of the panel. The way back out is the panel's own titlebar
   * and the Escape key.
   */
  panelMaximised: Accessor<boolean>;
  /**
   * Whether the window is narrower than `NARROW_WINDOW_PX` (the `sm` breakpoint) — a phone held
   * upright. Read by the app's own chrome, which sits outside every surface and so has no
   * `surface.tier` to ask: below it the sidebar opens from a menu button rather than under the
   * pointer, because on a touch screen the pointer arrives with every tap and never leaves.
   */
  narrowWindow: Accessor<boolean>;
  /**
   * True while the element in front covers the *whole* window — the app's own chrome with the page
   * (`data-we-covers-window="window"`, a phone's thread). The chrome reads it to take itself away,
   * since nothing it draws can reach over the cover: the frame holds no bands while it is true
   * (`declareAppFrame`), so the surface the cover stands in spans the window, and a compact rail's
   * bar is not drawn. See `windowCover.ts`.
   */
  chromeCovered: Accessor<boolean>;
  /**
   * Whether somebody has pinned the app's rail open, on this device. On a wide window the app's frame
   * takes its `open` bands while it holds, so the page and the docks move over. See `railOpen.ts`.
   */
  railOpen: Accessor<boolean>;
  /** Pin the app's rail open, or let it shut — the rail's own toggle. Remembered on this device. */
  setRailOpen: (open: boolean) => void;
  /**
   * Move focus into a lane that has just come back — its selected row where there is one, else its
   * first control. What a covering view's way back calls after `setLaneCollapsed`: the press had
   * focus inside the cover, which letting go would leave nowhere.
   */
  focusInLane: (lane: string) => void;
  /** Remember a dock's current size, so the drag that follows is measured from it. */
  beginDockResize: (id: string) => void;
  /**
   * Apply a resize drag: which side or corner is being pulled, and how far in screen pixels.
   *
   * Both axes arrive on every call because a corner moves both, and an edge ignores the one it does
   * not own — cheaper than two actions that would have to agree about one origin.
   */
  resizeDock: (id: string, side: ResizeSide, dx: number, dy: number) => void;
  /**
   * Move the boundary between this panel and the next one in its lane.
   *
   * What the earlier panel's trailing grip calls when it has a lane-mate — its bottom in a side lane,
   * its right-hand edge in a top or bottom one. One number, because a boundary has one degree of
   * freedom: what one panel gains the other gives up. Which axis that number is on comes from the
   * lane, not from the caller.
   */
  resizeColumn: (id: string, delta: number) => void;
  endDockResize: () => void;
  /**
   * Shrink the panel to the shape its contents actually want, when the module says what that is.
   *
   * Resizing by hand overshoots: a 16:9 grid inside a box dragged to some other proportion leaves a
   * band of empty panel above or below the picture, and there is no way to feel your way back to
   * exactly right. The module publishes the aspect its content wants (`DockContribution.aspect`) and
   * this solves for the height, keeping the width the user chose.
   */
  fitDock: (id: string) => void;
  /**
   * Where each panel is parked, for the frame to read: its snap, and whether it displaces.
   *
   * Separate from `dockGeometry`, which is the resolved box. This is the *state* a position menu
   * ticks and a displace toggle reflects — a box cannot answer "which of the eight are you at",
   * because a snapped panel and one dropped in the same spot resolve identically.
   */
  dockPlacement: Accessor<Record<string, FloatPlacement & { canDisplace: boolean }>>;
  /**
   * What each home lane holds, by lane: every panel placed there, whoever registered it — a
   * template's own, a module's, the host's — in order, with whether it is open. A lane draws the open
   * ones; see `PanelLane`.
   */
  laneSections: Accessor<Record<string, LaneSection[]>>;
  /**
   * Set how much of its lane each named section at home in a template takes — its `grow`, kept with
   * the reader's placement, so the boundary somebody dragged between two sections stays where they
   * left it. What a template lane's divider writes when a drag ends.
   */
  setSectionGrow: (grows: Record<string, number>) => void;
  /**
   * How each panel is framed where it is not a window, by dock id — what a frame reads to draw a
   * titlebar, or not: its own declaration, else, pushing the content aside at an edge, that edge's
   * frame as the app template declares it (`meta.edges`). A panel with no entry has a window's frame.
   */
  panelFrames: Accessor<Record<string, PanelFrame>>;
  /**
   * The lanes pushing the content aside, by edge, outboard first, and the box each edge's lanes share
   * — what `EdgeLanes` draws. Each panel in one is framed inside it (`dockGeometry[id].inLane`).
   */
  edgeLanes: Accessor<{
    lanes: Record<Exclude<DockEdge, null>, EdgeLane[]>;
    /** Each edge's lane of cards over the content, where it has one. */
    covers: Partial<Record<Exclude<DockEdge, null>, CoveringEdgeLane>>;
    boxes: EdgeLaneBoxes;
  }>;
  /** The declaration an interface made about a dock, by dock id — its title, `fixed`, `grow`. */
  panelDeclaration: (dockId: string) => TemplatePanel | undefined;
  /** Which of several docks sharing a seat is in front: the one most recently raised or opened. */
  seatFront: (ids: readonly string[]) => string | undefined;
  /**
   * Begin a move: remembers where the panel started, and where the pointer was when it began.
   *
   * The pointer matters for one case — a maximised panel, which has to shrink back under the cursor
   * rather than to wherever it was before. See `moveDock`.
   *
   * A section at home in a template leaves its lane once the pointer travels, under it. `breakOutOnPress`
   * is for a grip whose press means "break this out" — a flush section's corner grip: a press that goes
   * nowhere sends the section to the snap its declaration names.
   */
  beginDockMove: (id: string, pointerX: number, pointerY: number, breakOutOnPress?: boolean) => void;
  /**
   * Bring a panel in front of the others.
   *
   * What a pointer landing anywhere on a frame does, and what a drag or maximising does on its own.
   * The most recently raised panel is the one on top, and nothing else decides stacking — see
   * `layerOrder` for why one ordering serves every kind of panel.
   */
  raiseDock: (id: string) => void;
  /** Apply a move, in pixels from where `beginDockMove` was called. */
  moveDock: (id: string, dx: number, dy: number) => void;
  /**
   * A press on one tab of a stack, which is a click until it is a drag.
   *
   * Three actions rather than the ordinary move path, because a tab cannot own its gesture the way a
   * titlebar grip can: acting on the press destroys the element holding the pointer capture, since
   * raising a tab hides the frame its strip lives in and tearing one out of a seat of two takes the
   * strip with it. So the press only records; the pointer has to travel before anything happens; and
   * the panel does not leave its seat until the drop, which is how every tab strip behaves.
   *
   * A press that goes nowhere brings the tab forward — the click. One that travels shows where it
   * would land and, let go over nothing, leaves it as a card under the pointer.
   */
  beginTabDrag: (id: string, pointerX: number, pointerY: number) => void;
  moveTab: (id: string, dx: number, dy: number) => void;
  endTabDrag: (id: string, pointerX: number, pointerY: number) => void;
  /** Drop it: takes the snap it is hovering, or leaves it where it is if that is nowhere. */
  endDockMove: (id: string) => void;
  /** The panel being moved right now, or null — what mounts the snap targets. */
  movingDock: Accessor<string | null>;
  /** The snap the moving panel would take if dropped now, so that target can light up. */
  activeSnap: Accessor<SnapPoint | null>;
  /**
   * Every snap target's box, for the overlay that shows where a panel can land.
   *
   * Measured against the room left for the panel being dragged, exactly as the panel itself is. They
   * were drawn against the whole window while the panel was already clamped out of the occupied part,
   * so the right-hand markers sat over a docked notes panel — pointing at a place the video was, by
   * then, correctly refusing to go.
   */
  snapTargets: Accessor<{ id: SnapPoint; top: string; left: string; width: string; height: string }[]>;
  /**
   * Every boundary a dragged panel could land on, along both of an edge's axes.
   *
   * The other half of dropping: a snap target answers *which edge*, and these answer *where on it* —
   * the line every application draws between panels while one is over them. Two kinds, because an
   * edge has two axes: `band` offers a new lane at that distance inboard, `lane` offers a seat beside
   * the panels in the lane it names. Empty unless a panel is being dragged.
   */
  insertSlots: Accessor<DropSlotStyle[]>;
  /** The slot a drop would take right now, as its `key` — compare, do not parse. Null for none. */
  activeInsert: Accessor<string | null>;
  /**
   * The outline following the cursor while a **tab** is dragged out of a stack.
   *
   * A panel is moved — it follows the cursor, which is what a window does — and so is a whole stack,
   * whose other tabs ride along hidden. One tab cannot be: it would have to leave the seat to be
   * carried, and leaving takes the strip away along with the pointer capture on it. So it carries an
   * outline, and this is its box and name. Null for every other drag, and between drags.
   */
  dragGhost: Accessor<{ top: string; left: string; width: string; height: string; title: string } | null>;
  /**
   * Whether a panel has been moved away from what the interface declared for it, by dock id.
   *
   * What a "reset to layout" control is gated on. The three-rung chain is otherwise one-way: a drag
   * wins for good and there is no way back to the arrangement the template designed, so an author
   * improving a layout would be overruled forever by one stray drag. Same pairing as
   * `appearance.spaceThemePinned` and `appearance.clearSpaceThemePin`.
   *
   * False for a panel the interface says nothing about — there is no layout to go back to.
   */
  layoutPinned: Accessor<Record<string, boolean>>;
  /**
   * Whether the interface on screen has been rearranged at all — any of its panels moved, or closed.
   *
   * The whole-arrangement counterpart of `layoutPinned`, and it is not derivable from that map: a
   * closed panel has no placement, and a panel declared for a route somebody is not standing on is
   * not among the docks at all. Both are things a reset has to undo, so both have to be visible to
   * whatever offers one.
   */
  layoutDirty: Accessor<boolean>;
  /**
   * Docks whose contents this interface is supplying itself, **by dock id** (`transcribe:0`).
   *
   * What a module's own dock frame asks before drawing its default contents. A module's
   * presentation is a default, not a monopoly: an interface that arranges the pieces differently
   * says so by declaring a panel that names the module, and the module goes on owning whether the
   * surface is up and how big it is.
   *
   * By dock rather than by module, though the declaration names a module: keyed by module, one
   * supplied body would land in every panel that module contributes. See the memo for how a module
   * name is resolved to a dock, and what it does when that is ambiguous.
   */
  panelSupplied: Accessor<Record<string, boolean>>;
  /**
   * Put a panel back where the interface asked for it, forgetting where it was dragged.
   *
   * Deletes the stored placement rather than writing the declared one, so the panel keeps following
   * the layout afterwards — including when the template changes it.
   */
  resetDockToLayout: (id: string) => void;
  /**
   * Close a panel this interface supplied, and open it again.
   *
   * Real methods taking an id, rather than per-panel keys: a close button is a schema `$invoke`, and
   * a key like `shellStore.close:interpretation` names nothing on this store. See `closeAction` in
   * `dockRegistry.ts`.
   *
   * Reachable by a template as well, which is the other half: a panel with a close button and no
   * opener is a panel you lose once.
   */
  closeTemplatePanel: (id: string) => void;
  openTemplatePanel: (id: string) => void;
  /**
   * Open a panel the interface declared — once more, with these inputs — and answer the instance's
   * dock id. The same inputs open the same instance (it is brought forward), so opening the record
   * already open does not make a second. Its node reads `panel.inputs`; it opens where the declared
   * panel would, beside it as a tab where the declaration names an `order`. `key` names the instance
   * outright, where the inputs alone should not decide which it is; `title` is what its tab says.
   *
   * Only a panel the interface supplies (`node`), whose contents can read inputs.
   */
  openPanel: (
    panel: string,
    inputs?: Record<string, unknown>,
    options?: {
      key?: string;
      title?: string;
      /** The scope the instance is kept under — host code only; a template's is struck by the bag. */
      scope?: string;
      /**
       * Stamped by the bag on every call that came through a template — never set by the caller.
       * Marked so the reveal below stays quiet without a gesture: a template may open its panels
       * unasked, but only a person's doing brings them in front of Settings or out of hiding.
       */
      viaTemplate?: boolean;
    },
  ) => string;
  /**
   * Bring forward an instance `openPanel` opened with these inputs, and answer its dock id — or answer
   * '' and do nothing where there is none. How a template asks "is this page already open somewhere?"
   * and shows it when it is, as one question: the instance is the one `openPanel` would open. Its record
   * is not written again, so a page in it keeps where it has gone since.
   */
  revealPanel: (
    panel: string,
    inputs?: Record<string, unknown>,
    options?: {
      key?: string;
      /** As on `openPanel`. */
      scope?: string;
      viaTemplate?: boolean;
    },
  ) => string;
  /**
   * Take an instance out by the pointer that is pressing. `pointer` is where the drag began, in
   * viewport pixels, and the pointer's id, which the drag follows alone.
   *
   * Nothing opens while the pointer is held: the snap guides and an outline of what is carried show
   * where it would go (the tab drag's own), and the instance is opened — as `openPanel` does — at the
   * snap point or lane edge under the pointer when it is released there. Released over none, or
   * cancelled, nothing opens and nothing changes. An instance already open with these inputs is not
   * opened again: that one is moved, by the dock's own drag (`beginDockMove`, `moveDock`,
   * `endDockMove`), wherever it is released.
   *
   * Only while a person is pressing — a template cannot start a drag unasked; without one nothing
   * opens. Answers when the pointer is let go, with the instance's dock id, or '' where nothing was
   * opened or moved.
   */
  dragPanel: (
    panel: string,
    inputs: Record<string, unknown> | undefined,
    pointer: { x: number; y: number; pointerId?: number },
    options?: {
      key?: string;
      title?: string;
      /** As on `openPanel`. */
      scope?: string;
      viaTemplate?: boolean;
    },
  ) => Promise<string>;
  /** Close an instance `openPanel` opened. Its placement goes with it. */
  closePanel: (instance: string) => void;
  /** The instances open in the interface on screen — which panel each is of, and its inputs. */
  panelInstances: Accessor<PanelInstance[]>;
  /**
   * Put *every* panel of the interface on screen back the way it declared them.
   *
   * The one gesture for "this is not the arrangement the template designed" — three panels dragged
   * out of place is one decision, not three, and a panel closed has no titlebar left to reset it
   * from. Forgets rather than rewrites, exactly as `resetDockToLayout` does.
   *
   * Scoped to the template, not to the route: a declaration that varies by route is one arrangement
   * seen from three places, so resetting it three times would be the same thing said three ways.
   */
  resetTemplateLayout: () => void;
  /**
   * The width a reader has dragged a home lane to, by lane name, for the template on screen — or
   * nothing, so the lane keeps the width its template gave it. See `PanelLane` (`resize`).
   */
  laneWidth: (lane: string) => number | undefined;
  /** Keep a lane's width — what dragging its edge writes. Per agent, per template, on this device. */
  setLaneWidth: (lane: string, width: number) => void;
  /**
   * The home lanes the reader has folded away, by name, for the template on screen. A lane folded
   * away keeps its sections mounted and hidden, so a feed keeps its place and a call keeps its streams.
   */
  collapsedLanes: Accessor<string[]>;
  /** Fold a lane away or bring it back — what a sidebar's collapse button calls. */
  toggleLane: (lane: string) => void;
  /** Fold a lane away, or bring it back, as said rather than flipped. */
  setLaneCollapsed: (lane: string, collapsed: boolean) => void;
  /**
   * Whether every section's grip is showing, so the reader can see what can be moved. Off, a grip
   * shows only where the pointer or the keyboard is, and a page made of sections reads as a page.
   */
  customisingLayout: Accessor<boolean>;
  /** Show every section's grip, or go back to showing them only on hover. */
  toggleCustomiseLayout: () => void;
  /**
   * The arrangements saved for the interface on screen, by name.
   *
   * The three-rung chain has one user slot; this is the way to keep more than one. A layout is a
   * snapshot of the template's placements, which tab of each seat was showing, and which panels
   * were closed — the Workshop's "recording" and "reviewing", say. Scoped to the template, as the
   * placements are, so another interface's layouts are not offered here.
   */
  layoutNames: Accessor<string[]>;
  /** The saved layout the arrangement on screen is, or `''` once anything has been moved since. */
  activeLayout: Accessor<string>;
  /** Save the arrangement on screen under a name, replacing a layout of that name. */
  saveLayout: (name: string) => void;
  /** Put the arrangement back to a saved layout. What the layout does not mention returns to the declaration. */
  applyLayout: (name: string) => void;
  deleteLayout: (name: string) => void;
  /** Park a panel at one of the eight, from the position menu — the keyboard's way to move it. */
  snapDock: (id: string, snap: SnapPoint) => void;
  /**
   * Put a panel on an edge at a position, renumbering what it lands among — what a drop on a
   * boundary does.
   *
   * `mode: 'band'` opens a lane of its own, `position` counting inward from the edge. `mode: 'lane'`
   * joins the lane named by `lane` — a number counting inward, or `'float'` for the floating one — at
   * `position` along it — so a panel lands where it was dropped, not back in the slot it left.
   */
  insertDock: (
    id: string,
    edge: Exclude<DockEdge, null>,
    position: number,
    mode?: 'band' | 'lane' | 'tab',
    lane?: number | 'float',
  ) => void;
  /**
   * Cover the content region, or go back to being a card.
   *
   * The host's rather than the module's, because "how much room" is a layout question like position
   * and size. The call module carried it as one of six placements and was the only module that could
   * do it at all; every panel has it now, from its own titlebar, and nothing about where the panel
   * was is overwritten while it is on.
   */
  toggleMaximiseDock: (id: string) => void;
  /**
   * Push the content aside, or stop — the one control that decides whether a panel takes room.
   *
   * A toggle rather than a setter taking the value, unlike the house rule for switches, because the
   * caller is a menu item that reports only that it was clicked. The store holds the current answer
   * anyway, and a schema cannot read it at click time to invert it.
   */
  toggleDockDisplace: (id: string) => void;
  /**
   * Fold a panel down to its titlebar, or open it again.
   *
   * It stays where it is and keeps its place in its lane; its lane-mates take the room. The content
   * is hidden rather than unmounted, so a transcript keeps its scroll and a call keeps its streams.
   * Refused where there is nowhere for that room to go — a sidebar alone on its edge, or the last
   * open member of a lane, both of which would leave the edge at its full width holding nothing but
   * titlebars. `dockPlacement[id].canCollapse` says whether it is on offer.
   *
   * A fold takes height on every edge, and belongs to the **seat**: the titlebar is the seat's, so
   * folding it folds every tab stacked there, and bringing another tab forward does not spring the
   * seat open again.
   */
  toggleCollapseDock: (id: string) => void;
  /**
   * Collapse the whole displacing lane this panel is in down to a strip naming its panels at its
   * edge, or put it back.
   *
   * The way to get a sidebar out of the way when there is nothing beside it to take a fold's room —
   * which a lone sidebar never has. Every panel keeps its place, its size, which tab is showing and
   * whether it is folded; the content is hidden, never unmounted. `dockGeometry[id].canStow` says
   * whether the titlebar offers it, and a press anywhere on the strip opens the lane again.
   */
  toggleStowLane: (id: string) => void;
  /**
   * Put an open panel where it can be seen, whatever is in the way: bring its tab to the front of its
   * stack, unfold it, and open the lane it is collapsed into. A panel that is closed is left alone.
   *
   * What the module rail calls instead of the module's own launcher when the panel it would toggle is
   * open but out of sight — otherwise the button reads as lit, and pressing it closes a panel
   * nobody could see. A panel brought forward in a stack flashes its tab, so it is clear which one
   * it was.
   */
  revealDock: (id: string) => void;
  /**
   * Close one of a module's panels, by dock id (`<moduleId>:<name>`). What the titlebar's close
   * button calls for a host-owned panel.
   *
   * Whether a panel is open is the host's unless the module said otherwise, so this is where the
   * flag lives for most panels — what the rail, a template's `meta.panels` and the titlebar's close
   * button all go through. A module that owns its flag is asked instead, through the actions it
   * named. See `PanelContribution.open`.
   */
  closeModulePanel: (dockId: string) => void;
  /** Open it if closed, close it if open — what the rail's button does for a panel that is in sight. */
  toggleModulePanel: (dockId: string) => void;
  /**
   * Whether somebody has put every panel away at once — the rail's toggle and Cmd/Ctrl+\.
   *
   * Only the deliberate half. Panels are also away while a shell overlay (settings, profile, about) is
   * open, which is not a choice anybody made and must not light the toggle or survive the overlay
   * closing. Both are one state underneath: every panel hidden, never unmounted, and the content
   * given back the room they took — then all of it back exactly as it was.
   */
  panelsHidden: Accessor<boolean>;
  /** Put every panel away, or bring them all back. See `panelsHidden`. */
  togglePanelsHidden: () => void;
  /** Whether any panel is open on screen to put away — what gates the toggle. */
  hasPanels: Accessor<boolean>;
  /**
   * Take a section out of the template and make it a panel.
   *
   * With a pointer position, it appears floating under the pointer — the shape press-and-drag on
   * the section's grip needs, since `beginDockMove` follows. Without one it goes to the snap its
   * declaration named. Refused for a section declared `fixed`. Takes the *panel* id, as the outlet
   * knows it.
   */
  breakOut: (panelId: string, x?: number, y?: number) => void;
  /**
   * Put a broken-out section back in the template, at the outlet it came from. What the placeholder
   * and the position menu's "Return to page" call. Takes the panel id.
   */
  returnHome: (panelId: string) => void;
  /**
   * Drop a panel into a home lane at a position along it, renumbering the lane. What a drop on one
   * of an outlet's seams does; only a template's own sections can land in one, and only where the
   * lane's `accepts` allows.
   */
  /**
   * Stacks a panel onto a floating one, making the two a seat — what a drop into the middle of a
   * float does. `position` is an index into the floating panels a drop could land on, which is how
   * every slot names its target: a dock id holds a colon and so cannot go in a key.
   *
   * The one being landed on names the seat, so the newcomer can be dragged out again without
   * renaming what it leaves behind. Dropping onto a stack joins it rather than pairing off with the
   * tab that happens to be showing.
   */
  stackDock: (id: string, position: number) => void;
  insertHome: (id: string, lane: string, position: number) => void;
  /**
   * Save the arrangement on screen as a template of your own.
   *
   * A copy of the schema with the resolved placements written into its `meta.panels` — `home`,
   * `order`, `snap`, `band`, `tab`, `grow` — and nothing else changed: the tree, and every outlet
   * in it, is exactly the author's. The honest bridge from arranging to authoring: an explicit,
   * named act, never a side effect of a drag. Resolves true on success.
   */
  saveArrangementAsTemplate: () => Promise<boolean>;
  /**
   * How the shell reaches the template on screen and the library to save into — injected by the
   * layer that holds both stores, the way `provideModuleGate` is. Wiring, not for templates.
   */
  provideTemplateSaver: (saver: TemplateSaver) => void;
  /** The frame the app in use declares around the window's content (`meta.frame`). */
  appFrame: Accessor<AppFrame>;
  /**
   * Declare it — the template provider, for the app on screen. `narrow` and `covered` are the
   * window's: below `sm` an app's `frame.narrow` replaces its frame, and a cover asking for the
   * whole window leaves it no bands at all. Wiring.
   */
  declareAppFrame: ReturnType<typeof createAppFrame>['declareAppFrame'];
  /** How the app's window edges frame the panels docked there (`meta.edges`). */
  appEdgeFrames: Accessor<EdgeFrames>;
  /** Declare them — the template provider, for the app on screen. Wiring. */
  declareAppEdges: (declared: TemplateMeta['edges']) => void;
  /** How each template lane frames its sections, by lane. */
  laneFrames: Accessor<Record<string, PanelFrame>>;
  /** A lane says how it frames its sections. Returns the withdrawal. Wiring, for the lane itself. */
  declareLaneFrame: (lane: string, frame: PanelFrame) => () => void;
  /** The panel instances on screen, by id — what each panel's body reads its own record from. */
  panelInstancesById: Accessor<Record<string, PanelInstance>>;
  /** An outlet publishes itself, for a drag to measure. Returns the withdrawal. Wiring, for the outlet. */
  registerHomeLane: (entry: HomeLane) => () => void;
  /**
   * The window is narrower than `NARROW_VIEWPORT_PX`: a card over the page would leave nothing usable
   * of either, so a chat opens as a sheet and a lane forgets a kept width. Read from the composition's
   * one reading of the window.
   */
  narrowViewport: Accessor<boolean>;
}

export interface LayoutStoreDeps {
  reactivity: ReactivityPort;
  /**
   * The window the docks are laid out against, its keys and frames, the document drawn boxes are
   * measured in, where the arrangement is kept, and the clocks a drag is timed by.
   */
  platform: Pick<PlatformPort, 'storage' | 'viewport' | 'listen' | 'frame' | 'document' | 'timers' | 'now' | 'elapsed'>;
  /** Which view is up, and putting it away: an overlay puts the panels away, and a move closes it. */
  shellStore: Pick<ShellStore, 'activeView' | 'closeView'>;
  /** What the host watches of the page for this store — see {@link LayoutHostState}. */
  host: LayoutHostState;
}

/** The layout state a host holds because it takes a page to know it. */
export interface LayoutHostState {
  /** A cover in front asks for the whole window (`frameworks/solid/windowCover.ts`). */
  chromeCovered: Accessor<boolean>;
}

/**
 * The layout store, composed of its parts — each a job with its own state, built in the order the
 * later ones read the earlier: the arrangement the reader has made, the docks resolved from it,
 * dragging them, and the panels an interface declares.
 */
export function createLayoutStore(deps: LayoutStoreDeps): LayoutStore {
  const { reactivity, platform } = deps;
  const views = deps.shellStore;
  const frame = createAppFrame(reactivity);
  const lanes = createLaneFrames(reactivity);
  const instances = createPanelInstances(reactivity);
  const outlets = createHomeLanes();
  const host: LayoutFrames = {
    appFrame: frame.appFrame,
    appEdgeFrames: frame.appEdgeFrames,
    laneFrames: lanes.laneFrames,
    publishPanelInstances: instances.publishPanelInstances,
    homeLanes: outlets.homeLanes,
  };
  const arrangement = createLayoutArrangement({ reactivity, platform, host });
  const docks = createLayoutDocks({ reactivity, platform, host, views, arrangement });
  const drag = createLayoutDockDrag({ reactivity, platform, arrangement, host, docks });
  const templatePanels = createLayoutTemplatePanels({ reactivity, platform, views, arrangement, docks, drag });
  const narrowViewport = reactivity.memo(() => docks.viewport().width < NARROW_VIEWPORT_PX);
  const rail = createRailOpen(reactivity, platform.storage);

  return {
    ...arrangement.members,
    ...docks.members,
    ...drag.members,
    ...templatePanels.members,
    appFrame: frame.appFrame,
    declareAppFrame: frame.declareAppFrame,
    appEdgeFrames: frame.appEdgeFrames,
    declareAppEdges: frame.declareAppEdges,
    laneFrames: lanes.laneFrames,
    declareLaneFrame: lanes.declareLaneFrame,
    panelInstancesById: instances.panelInstances,
    registerHomeLane: outlets.registerHomeLane,
    narrowViewport,
    chromeCovered: deps.host.chromeCovered,
    railOpen: rail.railOpen,
    setRailOpen: rail.setRailOpen,
  };
}
