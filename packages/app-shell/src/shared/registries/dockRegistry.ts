/**
 * Dock Registry — module panels that take room from the app rather than covering it.
 *
 * The sibling of `slotRegistry`, and the distinction between them is the whole point. A slot is
 * chrome that **overlays**: it positions itself and whatever is beneath carries on underneath. A
 * dock **insets**: the host shrinks the content viewport by exactly as much as the dock occupies, so
 * a panel and the space can be used at the same time.
 *
 * That mechanism already existed — `TemplateLayout.computeRightOffset` shrinks the viewport for the
 * theme and template editor's rails, and `PersistentAppFrames` reads the same number so embedded
 * apps line up. It was hardcoded to the editor. This generalises it: any module can contribute, and
 * the editor's own offsets are still summed alongside.
 *
 * ## Anchors group, docks position
 *
 * `slotRegistry`'s docblock notes that an anchor is semantic metadata — it orders and groups, and
 * the contributed node positions itself, because WE's shell nodes always have. It also notes that a
 * future anchor *could* emit a container, and that doing so would be a deliberate behaviour change
 * rather than something to smuggle in. This is that change, made in a new registry rather than by
 * altering what an anchor means, so nothing that renders through a slot today moves.
 *
 * A dock therefore does not position itself. It says which edge and how big; the host owns where
 * that lands, what it has to clear (the sidebar on the left, the module rail on the right), what
 * the content viewport becomes, and what happens on a window too narrow to give anything up. That
 * is not tidiness: a module cannot see the sidebar's width or the rail's, and the call module was
 * carrying `right: '72px'` — a hardcoded copy of geometry it had no way to keep in step.
 */
import type { PanelFrame, SchemaNode, SchemaProp } from '@we/schema-shared';

import { COLLAPSED_PX, FRAME_BORDER_PX, type SnapPoint } from '../kernels/dockLayout';
import { createRegistry } from './createRegistry';
import { registerPanelContent } from './panelContents';
import { TEMPLATE_DOCK_STORE_ID } from './templatePanels';

/**
 * A dock as the shell sees it: a node, and the string keys its geometry is read through.
 *
 * Every geometric field names a **key** into a store rather than carrying a value, because both halves
 * of the answer change while the app runs and the shell reads them inside a memo. Which store: the one
 * `store` points at when set, else the module's own (`moduleStores[moduleId]`), else a host store
 * registered under that id (`hostDockStores`). A module's panel gets a plumbing store the registry
 * builds; the editor's docks read `editorStore`; the shell's own read `shellStore`.
 */
export interface DockEntry {
  /** Unique — `<moduleId>:<name>`, so one module can contribute more than one panel. */
  id: string;
  /** The module — or host store — the keys are read from when `store` is not set. */
  moduleId: string;
  /** Which panel this is, for a module that contributes more than one. */
  name?: string;
  /** A key returning `DockEdge`: where the panel would like to open, and `null` while it is closed. */
  edge: string;
  /** A key returning `DockSize`. Omit for `'md'`. */
  size?: string;
  /** A key returning `true` while the panel should overlay rather than take room. */
  float?: string;
  /** A key returning `DockAspect`, where the content has a shape of its own. Enables "fit to content". */
  aspect?: string;
  /** A key returning `DockMin`. */
  min?: string;
  /** A key naming the action that closes the panel — the host puts a close button on its titlebar. */
  close?: string;
  /** The panel itself. */
  node: SchemaNode;
  /** Ties break on module id. */
  order?: number;
  /**
   * The store the keys resolve against, when it is neither the module's own nor a registered host
   * store — a module panel's plumbing, built by the registry. See `moduleRegistry.panel`.
   */
  store?: Record<string, unknown>;
  /**
   * How a *schema* addresses that store, where it is not a module's — `'editorStore'`.
   *
   * The shell reads `edge`/`size`/`float` in TypeScript, through `readDockKey`, which resolves
   * against `moduleStores` or `hostDockStores` and needs no path. `close` is different: it is
   * rendered into the titlebar as an `$invoke`, so it needs a name the renderer can resolve, and the
   * two namespaces do not have the same shape — a module's store is `modules.<id>`, and the host's
   * own are under its app contract (`weApp.editor`). Defaults to the module form, which is right for
   * every module.
   */
  storeRef?: string;
  /**
   * The close button's action, written out, for a dock whose close cannot be named as a member.
   *
   * A module names a method and the titlebar builds `<store>.<method>`. That works because a module
   * store *has* that member; a **template panel's** does not. Its keys are minted per panel
   * (`close:interpretation`) into `hostDockStores`, which is where the shell reads `edge`/`size`/`float`
   * from in TypeScript — but the close button is rendered as a schema `$invoke`, and the renderer
   * resolves `shellStore` to the real store surface, where no such member exists. So the button
   * rendered, took the click, and logged `method "close:interpretation" not found on store "shellStore"`:
   * an authored panel could not be closed at all.
   *
   * A whole handler rather than another key, because the answer needs an argument — one real method
   * taking the panel's id, rather than a synthetic member per panel that the template surface could
   * never classify.
   */
  closeAction?: SchemaProp;
  /**
   * What to call the panel where its name has to fit on a tab.
   *
   * A template panel carries its declared `title`; a module's dock has none, so `dockTitle` makes
   * one from its `name`. Only read when the panel shares a seat — a panel alone names itself inside
   * its own content, as every module's does.
   */
  title?: string;
  /**
   * How the host frames its own panel, where nothing else says: a panel that draws its own top
   * wants `'none'` rather than a titlebar over it. A template's declaration for the panel still wins,
   * as it does over an edge's frame. Omit for the usual window.
   */
  frame?: PanelFrame;
  /** How far the panel's full screen reaches — see `DockRequest.fullScreen`. Omit for the window. */
  fullScreen?: 'window' | 'app';
  /**
   * How the panel opens on a phone — see `DockRequest.phone`. `'sheet'`: up from the bottom edge,
   * full width, over the page and the app's chrome. Omit to be placed as any other window is.
   */
  phone?: 'sheet';
  /** Whether the panel stays beside a shell page — see `DockRequest.besideOverlays`. */
  besideOverlays?: boolean;
  /** Where the host's own panel holds its edge — see `DockRequest.holdsEdge`. Host panels only. */
  holdsEdge?: number;
}

/** A tab's label for a dock: its title, else its name made readable, else its module. */
export function dockTitle(entry: DockEntry): string {
  if (entry.title) return entry.title;
  // The id last, which every entry has — a titlebar is built for every frame now, not only a shared seat's.
  const raw = entry.name ?? entry.moduleId ?? entry.id;
  const words = raw
    .replace(/[-_:]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Stores a dock may read its keys from that are not a module's.
 *
 * The editor's panels are docks now, and the editor is not a module: its open flags live in
 * `editorStore`, which the shell holds. Registered by the composition (`wireHost`) — the shell's
 * own store too, for the space-settings panel — under the id its dock entries name — so `readDockKey` resolves against one place whether the panel came from a
 * module or from the host itself.
 *
 * Deliberately not merged into `moduleStores`: a module's store is installable, sandboxed and gone
 * when it is uninstalled, and putting host state in the same bag would make "which of these can the
 * user remove" an unanswerable question.
 */
export const hostDockStores: Record<string, Record<string, unknown>> = {};

/**
 * Fixed chrome the host or a template is painting, that floating panels must clear.
 *
 * The sibling of `hostDockStores`, and it exists for the same reason: `moduleChrome` sums
 * each module's declared `reserve` key, and the app's own chrome is not a module. A shell template
 * pinning a nav strip has exactly the problem the call bar has — a panel snapped to that corner
 * opens underneath it — and no store to publish from, because a template is data.
 *
 * Keyed so a re-register replaces rather than accumulates: the same template re-rendering must not
 * reserve its band twice.
 */
export const hostChromeReserves: Record<string, { top?: number; bottom?: number; width?: number }> = {};

/** Publish fixed chrome for panels to clear. Pass `undefined` to withdraw it. */
export function registerHostChromeReserve(
  id: string,
  reserve: { top?: number; bottom?: number; width?: number } | undefined,
): void {
  if (reserve) hostChromeReserves[id] = reserve;
  else delete hostChromeReserves[id];
  registry.announce();
}

/**
 * Registration is observable, because a plain object cannot be depended on.
 *
 * A dock names its `edge` as a *string key* into a store, and the shell resolves it by looking that
 * store up in `hostDockStores` and calling the accessor. When the store is not there yet the lookup
 * yields nothing — and, crucially, the memo doing the looking never touches the accessor, so it
 * registers no dependency on it and has nothing to re-run for. It cannot recover on its own.
 *
 * That is not hypothetical ordering paranoia: the shell store is built before the editor store, so
 * the shell's dock geometry is computed before the editor store exists. The theme panel could not be
 * opened at all — its flag went true, the memo never re-read the edge, and no amount of clicking or
 * reloading helped. Opening any *other* panel fixed it, because that changed something the memo did
 * depend on, and the re-run finally found the editor's store.
 *
 * The change channel used to live here, hand-rolled; `createRegistry` carries it now, for every
 * registry, which is why the side tables above announce through the registry rather than through a
 * listener set of their own.
 */
const registry = createRegistry<DockEntry>();

/** Subscribe to registration changes. Returns an unsubscribe. */
export const onDockRegistryChanged = registry.subscribe;

/*
  Every store registered under each id, oldest first; `hostDockStores` holds the newest of each.

  More than one composition can be alive in a process, and they do not end in the order they began,
  so a registration is taken away by the one that made it and no other — an older composition ending
  leaves a newer one's store under the id, and a newer one ending hands the id back to the older.
*/
const hostDockBindings = new Map<string, Record<string, unknown>[]>();

/**
 * Publish a host store the dock entries can name — see `hostDockStores`. Returns the taking away,
 * which removes this registration and no other.
 */
export function registerHostDockStore(id: string, store: Record<string, unknown>): () => void {
  const stack = hostDockBindings.get(id) ?? [];
  hostDockBindings.set(id, stack);
  stack.push(store);
  hostDockStores[id] = store;
  registry.announce();
  let registered = true;
  return () => {
    // Once: a second call must not take away another registration of the same store.
    if (!registered) return;
    registered = false;
    const at = stack.lastIndexOf(store);
    if (at < 0) return;
    stack.splice(at, 1);
    // A registration a newer one already shadows changes nothing anybody reads: no announcement.
    if (at < stack.length) return;
    const newest = stack[stack.length - 1];
    if (newest) hostDockStores[id] = newest;
    else {
      delete hostDockStores[id];
      hostDockBindings.delete(id);
    }
    registry.announce();
  };
}

export const dockRegistry = {
  register: registry.register,
  remove: registry.remove,
  get: registry.get,
  /**
   * Every dock, in a stable order — declared `order` then id, the registry's default. Without the
   * tiebreak registration order leaks into layout and two docks on the same edge swap places
   * depending on which module loaded first.
   */
  ordered: registry.ordered,
};

/**
 * The store path a dock's geometry is published at.
 *
 * Built here rather than in the shell store so the two ends cannot drift — the memo that writes the
 * geometry and the schema node that reads it derive their key from the same function.
 */
export function dockGeometryPath(id: string, field: string): string {
  // By index, not by member: a dock id holds a colon (`call:0`, `editor:code`), which no identifier can.
  return `weApp.layout.dockGeometry['${id}'].${field}`;
}

/**
 * Wrap a panel in the box the host has decided it occupies, and in the controls that move it.
 *
 * Every geometric prop is a store reference rather than a literal, which is what keeps a panel
 * *moving* rather than being rebuilt: changing snap, size or displacement rewrites props on a
 * container that stays mounted. Rebuilding it would remount the panel's whole subtree, and a subtree
 * holding live `<video>` elements loses its streams when that happens — the same reference-identity
 * hazard the call module's tile cache exists for, one layer up.
 *
 * The outer `$if` is the exception, and it is the right one: no edge means the panel is closed, and a
 * closed panel genuinely should be gone rather than hidden — a call stage nobody has open must not
 * keep decoding video.
 *
 * The snap targets sit *outside* that box, because they cover the window while the panel is being
 * dragged across it. Hence the transparent `display: contents` wrapper holding both: two fixed-position
 * siblings, neither of which is inside the other.
 */
/**
 * How `fitDock` finds the two boxes whose difference is the panel's chrome.
 *
 * Attributes rather than refs because the frame is *schema* — it is built as nodes so a deployment
 * can restyle it, which means there is no component here to hang a ref on.
 */
export const DOCK_FRAME_ATTR = 'data-we-dock-frame';
export const DOCK_CONTENT_ATTR = 'data-we-dock-content';

/**
 * When a panel is glass: floating over the app, and not filling it.
 *
 * Both of those are `floating` — a maximised panel is not displacing either — but they want
 * opposite answers here. A card over the content has something behind it worth seeing; a panel
 * covering the window has nothing beside it, so translucency there only makes its own contents
 * harder to read, over a full-window blur nobody asked for.
 *
 * A displacing panel is opaque for the reason it has no radius and no shadow: it has *taken* its
 * room rather than borrowed it, so it meets the content edge to edge and is not on top of anything.
 */
/**
 * The size a panel's insides are laid out at while its frame eases in or out of a lane's strip.
 *
 * A frame moves between boxes by easing its own width and height, and whatever is inside re-lays itself
 * out at every step — so a column opening out of its strip showed its contents crushed into 34px and
 * unfolding from there, text wrapping a word per line, and closing did the same in reverse. Held at the
 * open size for the length of the move (`layoutWidth` / `layoutHeight`: where it is heading when
 * opening, where it was when closing), the contents stay still and the frame uncovers or covers them
 * like a drawer; its `overflow: hidden` clips the rest.
 *
 * Only during that move. The rest of the time the contents fill the frame as they always have: the
 * height here is the frame less a titlebar of known height, and a theme that makes the titlebar taller
 * would otherwise clip the bottom few pixels of every panel at rest.
 *
 * Less the frame's border, and for the height the titlebar too, since this is the box *inside* them.
 */
const laidOutAt = (id: string, axis: 'width' | 'height', less: number) => {
  const size = dockGeometryPath(id, axis === 'width' ? 'layoutWidth' : 'layoutHeight');
  const rest = axis === 'height' ? "'0'" : 'null';
  return { $: `${size} ? \`calc(\${${size}} - ${less}px)\` : ${rest}` };
};

// Not a phone sheet either: it covers the whole page, which is dimmed behind it, so there is nothing to see through it.
const isGlass = (id: string) =>
  `${dockGeometryPath(id, 'floating')} && !${dockGeometryPath(id, 'maximised')} && !${dockGeometryPath(id, 'home')} && !${dockGeometryPath(id, 'sheet')}`;

/*
  Frosted glass is a theme's decision, and it already has the vocabulary for it.

  `surfaceOpacity` and `surfaceBlur` are theme overrides that resolve to `--we-theme-surface-opacity`
  and `--we-theme-surface-blur`, and the expression below is the one `Card` and every overlay
  primitive — modal, drawer, popover — already use, down to `in srgb`. A panel writing its own
  numbers would be the one surface in the app that ignored a theme asking for more glass or less.

  `color-mix` toward `transparent` rather than an `opacity` on the box: opacity fades the panel's
  *contents* along with its background, so the text would go with it. This fades only what is
  painted behind them.

  The fallbacks are where a panel differs from a card, and deliberately. A theme that says nothing
  leaves cards and modals opaque — `var(--we-theme-surface-blur, 0px)` — because most surfaces sit
  *in* a page rather than over one, and glass on all of them by default would be a look nobody
  chose. A floating panel is the opposite case: it is chrome laid over the app, and being able to
  see what it covers is the point of it floating rather than displacing. So it defaults to glass and
  a theme still overrules it, in either direction.
*/
const PANEL_OPACITY = '0.3';
const PANEL_BLUR_PX = '12px';

const glassBg = (role: string) =>
  `color-mix(in srgb, var(--we-role-${role}) calc(var(--we-theme-surface-opacity, ${PANEL_OPACITY}) * 100%), transparent)`;

const GLASS_BLUR = `blur(var(--we-theme-surface-blur, ${PANEL_BLUR_PX}))`;

/** The docks built by `dockFrame` — the ones an edge lane can draw the frame of. See `frameBox`. */
const framed = new Set<string>();

/** Whether a dock's frame is `dockFrame`'s, so an edge lane can draw it (`frameBox`). */
export const isFramed = (id: string): boolean => framed.has(id);

export function dockFrame(entry: DockEntry, node: SchemaNode): SchemaNode {
  // The content is the panel host's to draw, once — this frame is one of the places it can be.
  registerPanelContent(entry.id, node);
  framed.add(entry.id);

  return {
    type: 'Column',
    // Transparent: both children position themselves, and a box around them would be one more thing
    // in the flow for no reason.
    props: { styles: { display: 'contents' } },
    children: [
      snapTargets(entry.id),
      insertLines(entry.id),
      dragGhost(entry.id),
      sheetScrim(entry),
      {
        type: '$if',
        props: {
          // Open, and not at home in the template or in its edge's lane — a section at its outlet is
          // rendered there by `PanelLane`, one in an edge lane by `EdgeLanes`, and a frame for it here
          // would be a second copy.
          condition: {
            $: `${dockGeometryPath(entry.id, 'edge')} && !${dockGeometryPath(entry.id, 'home')} && !${dockGeometryPath(entry.id, 'inLane')}`,
          },
          /*
            **No `enterTransition` here, however much a panel opening wants one.**

            `$if`'s transitions do not use `Show`: they render a wrapper element that carries the
            opacity, and that wrapper copies the content's declared size onto itself — with
            `String(declared)`, which for a `width` that is an expression token yields the literal
            `[object Object]`. It also takes `position: fixed` from the frame, so a panel whose whole
            job is to be positioned by the host ends up inside a box that is competing to position it.
            The panel stopped being visible while dragged.

            A panel opening is exactly the case a geometry transition cannot cover, since there is no
            previous box to interpolate from — so if this is worth animating it wants a CSS animation
            on the frame itself, and no wrapper.
          */
          then: frameBox(entry),
        },
      },
    ],
  };
}

/**
 * A panel's frame: its box, its titlebar or flush controls, and a slot for its content.
 *
 * Over the window (`position: fixed`, at the box the geometry gives it) wherever it floats; inside its
 * section, filling it, where an edge lane draws it (`EdgeLanes`) — the same frame either way, so a
 * panel looks and behaves the same whichever place holds it.
 */
export function frameBox(entry: DockEntry): SchemaNode {
  const geo = (field: string) => ({ $: dockGeometryPath(entry.id, field) });
  // How it is framed: a window's titlebar unless its declaration says flush or none — see `PanelFrame`.
  const frame = `(weApp.layout.panelFrames['${entry.id}'] ?? 'window')`;
  const glass = isGlass(entry.id);
  const inLane = dockGeometryPath(entry.id, 'inLane');
  const home = dockGeometryPath(entry.id, 'home');
  const sheet = dockGeometryPath(entry.id, 'sheet');
  const literal = (value: string | null) => (value === null ? 'null' : `'${value}'`);
  // Its box over the window; its whole seat in an edge lane; in the page's flow at home in a template.
  const placed = (field: string, filling: string | null, inFlow: string | null) => ({
    $: `${home} ? ${literal(inFlow)} : ${inLane} ? ${literal(filling)} : ${dockGeometryPath(entry.id, field)}`,
  });
  return {
    type: 'Column',
    props: {
      // Over the window, filling its seat of an edge lane, or in the page — see `frameBox`.
      position: { $: `${home} ? 'relative' : ${inLane} ? 'absolute' : 'fixed'` },
      top: placed('top', '0px', null),
      right: placed('right', null, null),
      bottom: placed('bottom', null, null),
      left: placed('left', '0px', null),
      width: placed('width', '100%', '100%'),
      height: placed('height', '100%', null),
      // In the page, as long as its group gives it — the whole of it where the group grows.
      flex: { $: `${home} ? '1 1 auto' : null` },
      /*
        And a panel that is already open moves to a new box rather than jumping to it — a
        snap from card to sidebar, a lane-mate resizing, an edge gaining a lane.

        Suspended while a drag is live, for the reason the content region suspends its own:
        a third of a second of easing between the cursor and the panel makes a drag feel
        broken. `300` rather than `300ms` so a theme's animation speed, and a reader's
        reduced-motion setting, still decide — see `parseTransition`.
      */
      transition: {
        /*
          A phone sheet does not move between boxes; it follows a finger down its grabber, and
          settles back when let go short of closing. See `sheetGrabber`.
        */
        /*
          And a panel that has just joined or left a seat does neither — see `settling`.

          A drop into a stack changed two things at once: the panel that was showing went
          hidden, and the newcomer's box became the seat's. The first is instant and the
          second was eased, so the stack emptied and the arriving panel flew in from wherever
          it had been dragged, across a gap where the stack used to be. A tab does not travel
          when you press it, and one that arrives by drop should not either — the drag was
          already the animation.
        */
        // In a lane only the fade: the lane eases its sections' sizes, and the frame just fills one.
        $: `${sheet} ? (local.sheetPulling ? 'none' : 'transform 300 ease') : ${dockGeometryPath(entry.id, 'settling')} || weApp.layout.dockResizing ? 'none' : ${inLane} || ${home} ? 'opacity 300 ease' : 'top 300 ease, right 300 ease, bottom 300 ease, left 300 ease, width 300 ease, height 300 ease, opacity 300 ease'`,
      },
      // Where a finger has pulled a sheet down its grabber, so far. See `sheetGrabber`.
      transform: { $: `${sheet} && local.sheetPull > 0 ? \`translateY(\${local.sheetPull}px)\` : null` },
      /*
        The panel's own surface. A module's node fills it and need not paint a background, a
        border or a radius of its own — which is what stops two docked modules from looking
        like two different applications.

        Translucent while it is a card, so the app stays visible behind it and the panel
        reads as being *over* something rather than as a hole cut in the window. The theme
        owns how far — see `glassBg` — and `isGlass` owns when.

        **`page`, and not `surface-sunken`.** It was sunken, and that is `page` minus
        lightness — the role for a *well recessed into* a surface, which is what an input
        trough or a code block is. So every docked panel came out darker than the page it
        sits beside, and read as a hole cut in the window rather than as part of it.

        `surface` and `surface-raised` were tried in between and are both too light: they are
        `page` *plus* lightness, which is the relationship a card wants when it sits **on**
        the page with the page still visible around it. A docked panel has no page showing
        around it — it either abuts the content or covers it — so lifting it off a
        background nobody can see just makes it paler than everything near it.

        A panel is the app's own ground, extended — so it paints `chrome`, the role the
        sidebar and the module rail use, rather than the `page` a template renders on. It
        used to be `page`, which was the same colour as the content it docked beside; the
        frame's border was then the only thing separating them, where now the ground does it
        and the border sharpens it. Note this makes the panel body and its
        titlebar the same colour, which is deliberate: the bar's bottom border is the line
        between them, so a panel reads as one surface rather than as a header stuck on a box.
      */
      // In the page and not a window, it is the page: nothing of its own behind it.
      bg: { $: `${glass} ? '${glassBg('chrome')}' : ${home} && ${frame} != 'window' ? null : 'chrome'` },
      // Backdrop blur belongs with the transparency and goes when it does: it is expensive,
      // it makes the element a containing block for fixed descendants, and over an opaque
      // background it would cost both of those for nothing visible.
      styles: {
        'backdrop-filter': { $: `${glass} ? '${GLASS_BLUR}' : 'none'` },
        /*
          Gone while another tab in its seat is showing — gone, not unmounted. A call in a
          background tab keeps its streams; a transcript keeps its scroll.

          `visibility`, not `display`. A panel carries `backdrop-filter` while it is a card,
          and `display: none` tears the backdrop layer down and rebuilds it on the way back —
          which the compositor shows as the whole frame, titlebar and tabs included, dissolving
          in. Switching tabs is not a transition and should not look like one. `visibility`
          keeps the layer, so the swap is a swap.
          
          It hides as thoroughly: a `visibility: hidden` subtree is unpainted, untabbable and
          out of the accessibility tree, which `opacity: 0` would not be. The box it leaves
          behind costs nothing, since every frame is `position: fixed`.
        */
        visibility: { $: `${dockGeometryPath(entry.id, 'hidden')} ? 'hidden' : 'visible'` },
        // In the page a hidden tab would still take its room, so there it is not laid out at all.
        display: { $: `${home} && ${dockGeometryPath(entry.id, 'hidden')} ? 'none' : 'flex'` },
        // Takes the pointer inside an edge lane, whose own boxes let it through to the content.
        'pointer-events': 'auto',
      },
      border: { $: `${frame} == 'none' || (${home} && ${frame} == 'flush') ? 'none' : '1px solid border'` },
      /*
        Dimmed while a resize has pulled its lane past the point where letting go puts it
        away — the drag's only way to say so before it happens. See `stowPending`.

        And faded out whole while it shrinks onto its strip: a stowed panel still on screen is
        one on its way out. Fading only its contents left the frame's borders — the line
        between two lane-mates above all — standing at full strength until the panel was
        hidden, and then gone in one frame.
      */
      opacity: {
        $: `(${dockGeometryPath(entry.id, 'stowed')} && ${dockGeometryPath(entry.id, 'contentsFaded')}) || ${dockGeometryPath(entry.id, 'awayFaded')} ? 0 : ${dockGeometryPath(entry.id, 'stowPending')} ? 0.5 : 1`,
      },
      // Rounded and lifted only while floating. A card over the app should read as being on
      // top; a panel that has taken room *from* the app meets it edge to edge, where a radius
      // would leave slivers of background in the corners and a shadow would fall on content
      // that is beside it rather than beneath it.
      r: { $: `${dockGeometryPath(entry.id, 'floating')} && !${home} && !${sheet} ? '500' : null` },
      // A phone sheet runs off the bottom of the window, so only its top is rounded.
      rt: { $: `${sheet} ? '18px' : null` },
      shadow: { $: `${dockGeometryPath(entry.id, 'floating')} && !${home} ? 'xl' : null` },
      overflow: 'hidden',
      /*
        A step on the `sticky` band, not the band itself.

        Every frame was `zIndex: 'sticky'`, so two overlapping panels were ordered by document
        order — the registry's — and nothing a person did could change it: maximise a panel
        and anything registered after it went on painting over the top. The geometry hands
        each panel its own step by how recently it was touched (`layerOrder`), and touching is
        the pointer landing anywhere on the frame.
      */
      // In a lane, its lane is what is layered — see `EdgeLanes` — and the lane's grips sit over it.
      // A phone sheet is over the app's chrome as well, as a modal is — and over its own scrim.
      zIndex: { $: `${sheet} ? 'modal' : ${inLane} || ${home} ? null : ${dockGeometryPath(entry.id, 'layer')}` },
      onPointerdown: { $invoke: 'weApp.layout.raiseDock', args: [entry.id] },
      onPointerenter: { $setLocal: 'framePointed', value: true },
      onPointerleave: { $setLocal: 'framePointed', value: false },
      onFocusin: { $setLocal: 'framePointed', value: true },
      onFocusout: { $setLocal: 'framePointed', value: false },
      /*
        Marked so "fit to content" can measure the chrome rather than assume it.

        What sits between this box and the one the panel's content gets — the titlebar, its
        padding and border, this frame's own border — is decided here and needed by
        `fitDock`, which solves a height from the content's aspect and has to add it back
        on. It was a constant, it drifted by eleven pixels when the titlebar gained the
        padding that clears the corner radius, and in a wide arrangement that came back
        multiplied by the tile ratio as a band down each side. Measuring the two boxes is
        the version that cannot drift.
      */
      [DOCK_FRAME_ATTR]: entry.id,
    },
    // Whether the pointer or focus is on it, for a flush frame's grip and close — see `flushControls`.
    $localState: {
      framePointed: { type: 'boolean', initial: false },
      // How far a phone sheet has been pulled down its grabber, and whether it is being — see `sheetGrabber`.
      sheetPull: { type: 'number', initial: 0 },
      sheetPulling: { type: 'boolean', initial: false },
    },
    children: [
      // A section in the page is sized by its lane, not by its own edges.
      {
        type: '$if',
        props: {
          condition: { $: `!${home}` },
          then: { type: 'Column', props: { styles: { display: 'contents' } }, children: grips(entry.id) },
        },
      },
      { type: '$if', props: { condition: { $: sheet }, then: sheetGrabber(entry) } },
      { type: '$if', props: { condition: { $: `${frame} == 'window'` }, then: titleBar(entry) } },
      { type: '$if', props: { condition: { $: `${frame} == 'flush'` }, then: flushHeader(entry) } },
      { type: '$if', props: { condition: { $: `${frame} == 'flush'` }, then: flushControls(entry) } },
      // No frame to speak of, and still a way to choose between the panels sharing its place.
      {
        type: '$if',
        props: {
          condition: { $: `${frame} == 'none' && count(${dockGeometryPath(entry.id, 'tabs')}) > 1` },
          then: { type: 'Row', props: { px: '200', pt: '200' }, children: [tabStrip(entry.id)] },
        },
      },
      /*
        The panel gets what is left, and no more.

        Its own root is `height: 100%` — of the frame, not of the frame *minus the titlebar* —
        so slotted straight in it overflows by exactly the bar's height and the last 32px of
        every panel disappear behind the frame's `overflow: hidden`. A flex child with
        `flex: 1` and a zero minimum takes the remainder instead, which is the same pair the
        modal's scroll region needs and for the same reason.
      */
      {
        type: 'Column',
        props: {
          flex: '1',
          // Zero when nothing says otherwise, which is what lets `flex: 1` shrink it; the box the
          // frame is growing into when something does. See `laidOutAt`.
          minHeight: laidOutAt(entry.id, 'height', COLLAPSED_PX),
          minWidth: laidOutAt(entry.id, 'width', FRAME_BORDER_PX),
          width: '100%',
          overflow: 'hidden',
          /*
            Faded in as a collapsed lane opens and out as it closes — the contents are covered
            and uncovered at their full size (above), and fade rather than appear or vanish
            wholesale. A token duration, so a theme's speed and reduced motion still decide.
          */
          opacity: { $: `${dockGeometryPath(entry.id, 'contentsFaded')} ? 0 : 1` },
          transition: 'opacity 300 ease',
          [DOCK_CONTENT_ATTR]: entry.id,
          /*
            Room for chrome painted over a maximised panel — see `padTop` in the dock layout kernel.

            Absent for every other placement, which is why this is a geometry field rather
            than a constant: a floating or snapped panel is clamped out of those bands
            already, and only a maximised one takes the whole window and then has the call
            bar over its bottom edge. Padding the content rather than shrinking the box is
            what keeps the panel covering the sidebar while its contents stay readable.
          */
          pt: geo('padTop'),
          pb: geo('padBottom'),
          /*
            The frame's shape, published for anything inside that needs to hug it.

            A `we-drop-zone` filling a panel — the Pocket is one — draws its ring inset to
            its own bounds, and its own bounds are square. Inside a frame with a 16px radius
            and `overflow: hidden`, that ring loses its bottom corners exactly where the
            curve is. The frame is the only thing that knows its own radius, and it changes
            with the placement, so it says so rather than leaving every module to guess.

            Only the bottom corners are ever curved here — the titlebar has the top two —
            but a single radius is right anyway: the ring's top corners sit under the bar
            and are not visible to be wrong.
          */
          styles: {
            '--we-drop-zone-radius': {
              $: `${dockGeometryPath(entry.id, 'floating')} ? 'var(--we-radius-500)' : '0px'`,
            },
            /*
              Hidden while folded — hidden, never unmounted. A collapsed transcript keeps its
              scroll and a collapsed call keeps its streams, which is the whole difference
              between folding a panel and closing it. Here rather than as a DS prop because
              it has to override the Column's own `display: flex`, and `styles` is applied
              last.
            */
            display: { $: `${dockGeometryPath(entry.id, 'collapsed')} ? 'none' : 'flex'` },
          },
        },
        /*
          A panel is a surface of its own.

          What a docked module has to fit into is the box the user dragged, not the window
          and not the space behind it — so anything inside adapts to *this* panel. That is
          the case the whole surface mechanism was built for: the call stage is a rectangle
          somebody reshapes by hand, and until this existed nothing inside it could tell.

          Declared here rather than by each module, for the reason every surface is
          host-declared: a container query with no container is silently false, so a module
          relying on one it did not get would look correct and never adapt.
        */
        children: [{ type: '$surface', children: [{ type: 'PanelSlot', props: { id: entry.id } }] }],
      },
    ],
  };
}

/**
 * The strip a panel is dragged by, and the controls that place it.
 *
 * In flow above the panel's content rather than floating over it, which is the difference between a
 * titlebar and an obstruction: panels here carry their own headers and close buttons, and a grip
 * overlaid in a corner would sooner or later land on one of them.
 *
 * It is also the whole keyboard story. The grip is focusable and moves the panel by arrow key, and
 * the menu names all eight positions outright — so nothing about placing a panel requires a pointer,
 * which a drag-only design would have quietly made true.
 *
 * Padded, and taller than the controls inside it. A 24px bar holding a 24px button put that button's
 * corner exactly where the panel's own 16px radius clips, so the menu trigger came out shaved on two
 * sides; 4px of vertical padding and 8px of horizontal is enough to clear the curve at the height the
 * button actually occupies.
 */
/**
 * A flush frame's controls: the grip to move it by and its close, in its top corner, shown while the
 * pointer or focus is on the panel — a flush panel is part of the page around it, as a sidebar is,
 * so it has no titlebar, and these are the two things a titlebar was for that it still needs.
 * Over the content rather than in flow, so the panel's own header keeps the top of the frame.
 */
function flushControls(entry: DockEntry): SchemaNode {
  const geo = (field: string) => dockGeometryPath(entry.id, field);
  const home = geo('home');
  /*
    Its close, where the flush header does not carry one — and never on a template's own section in
    the page, which is part of the page as the rest of it is: the template offers a close of its own
    if it wants one. That close arrived on the Coasys tree when the edge's frame became the frame
    everywhere.
  */
  const closes =
    entry.close || entry.closeAction
      ? entry.moduleId === TEMPLATE_DOCK_STORE_ID
        ? `!(${flushHeaded(entry)}) && !${home}`
        : `!(${flushHeaded(entry)})`
      : 'false';
  const grips = `!${geo('fixed')}`;
  return {
    type: '$if',
    // Nothing to offer, nothing drawn: an empty pill in the corner of a fixed section is noise.
    props: {
      condition: { $: `(${grips}) || (${closes})` },
      then: {
        type: 'Row',
        props: {
          position: 'absolute',
          top: '100',
          right: '100',
          zIndex: 1,
          gap: '100',
          ay: 'center',
          p: '100',
          r: '300',
          bg: 'surface-raised',
          shadow: 'sm',
          // Every grip at once while somebody is asking what can be moved — see `customisingLayout`.
          opacity: { $: 'local.framePointed || weApp.layout.customisingLayout ? 1 : 0' },
          transition: 'opacity 150 ease',
        },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: grips },
              then: {
                type: 'we-move-handle',
                props: {
                  // At home in a template, the grip takes the section out of the page: dragged, under the
                  // pointer; pressed, to the snap its declaration names.
                  label: { $: `${home} ? 'Break out into a panel' : 'Move panel'` },
                  'data-we-panel-grip': entry.id,
                  onMovestart: {
                    $invoke: 'weApp.layout.beginDockMove',
                    args: [entry.id, { $: 'arg.detail.x' }, { $: 'arg.detail.y' }, { $: home }],
                  },
                  onMove: {
                    $invoke: 'weApp.layout.moveDock',
                    args: [entry.id, { $: 'arg.detail.dx' }, { $: 'arg.detail.dy' }],
                  },
                  onMoveend: { $invoke: 'weApp.layout.endDockMove', args: [entry.id] },
                },
                children: [
                  {
                    type: 'we-icon',
                    props: {
                      name: { $: `${home} ? '${GRIP_ICONS.breakOut.icon}' : '${GRIP_ICONS.move.icon}'` },
                      size: 'sm',
                      color: 'text-faint',
                    },
                  },
                ],
              },
            },
          },
          // Here only where the flush header is not drawn, which carries the close itself.
          ...(entry.close || entry.closeAction
            ? [{ type: '$if', props: { condition: { $: closes }, then: dockCloseButton(entry) } }]
            : []),
        ],
      },
    },
  };
}

/** The glyphs a flush frame's grip shows — `icon:` entries, so the icon bundler sees them (see `STOW_ICONS`). */
const GRIP_ICONS = { move: { icon: 'dots-six' }, breakOut: { icon: 'arrow-square-out' } } as const;

/**
 * Whether a flush frame draws a header: always where there are tabs to choose between, and for a
 * panel whose content draws no heading of its own — a module's or the host's, which on an edge had
 * the window's titlebar to say what they were. A template's own panel heads itself.
 */
function flushHeaded(entry: DockEntry): string {
  const several = `count(${dockGeometryPath(entry.id, 'tabs')}) > 1`;
  return entry.moduleId === TEMPLATE_DOCK_STORE_ID ? several : 'true';
}

/** A flush frame's header — the tabs, or the panel's name, and its close. See `flushHeaded`. */
function flushHeader(entry: DockEntry): SchemaNode {
  const tabs = dockGeometryPath(entry.id, 'tabs');
  return {
    type: '$if',
    props: {
      condition: { $: flushHeaded(entry) },
      then: {
        type: 'Row',
        props: { ay: 'center', ax: 'between', gap: '200', px: '300', pt: '200', pb: '100', flex: '0 0 auto' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: `count(${tabs}) > 1` },
              then: tabStrip(entry.id),
              else: { type: 'we-text', props: { variant: 'label', truncate: true }, children: [dockTitle(entry)] },
            },
          },
          ...(entry.close || entry.closeAction ? [dockCloseButton(entry)] : []),
        ],
      },
    },
  };
}

/**
 * Show a control only while the panel is *not* maximised.
 *
 * Three of the titlebar's controls do nothing at all in full screen, and each does nothing in a way
 * that is worse than inert. Fitting to content writes a width and height the maximised box ignores.
 * The displace toggle writes a flag it ignores. The position menu ticks a snap that decides only
 * where the panel will land *later*, so choosing one changes something invisible now and surprising
 * on the way back out.
 *
 * Hidden rather than disabled, which is the same choice `fitButton` already makes for a module that
 * publishes no aspect — "a control that did nothing would be worse than one that is not there".
 * Disabling would keep the titlebar's composition stable, and the usual argument for that is a
 * toggle staying under the cursor between presses. It does not apply here: maximising relocates the
 * whole titlebar to the top of the window, so nothing is where it was regardless.
 *
 * What stays is what still means something. The grip, because dragging a maximised panel pulls it
 * back out — one of the two ways to leave. The maximise toggle, which is the other. And close.
 */
function whileRestored(id: string, node: SchemaNode): SchemaNode {
  return {
    type: '$if',
    props: { condition: { $: `!weApp.layout.dockPlacement['${id}'].maximised` }, then: node },
  };
}

/**
 * Show a control only while the panel is out of the page. A section at home in a template is sized
 * and placed by its lane, so fitting it, making it push the content aside or filling the window with
 * it would each change a placement the page then ignores.
 */
function outOfPage(id: string, node: SchemaNode): SchemaNode {
  return { type: '$if', props: { condition: { $: `!${dockGeometryPath(id, 'home')}` }, then: node } };
}

function titleBar(entry: DockEntry): SchemaNode {
  return {
    type: 'Row',
    props: {
      width: '100%',
      // Its controls stay put while the frame grows, rather than squeezing and wrapping. See `laidOutAt`.
      minWidth: laidOutAt(entry.id, 'width', FRAME_BORDER_PX),
      flex: '0 0 auto',
      ay: 'center',
      gap: '100',
      px: '200',
      py: '100',
      /*
        Translucent alongside the frame, so the card is one piece of glass rather than a solid bar
        stuck to a transparent body.

        No blur of its own: it is inside the frame, which has already blurred everything behind the
        whole panel. It composites over the frame's own translucency, so it always lands more solid
        than the body it labels — about half at the default 0.3, and still the same way round at
        whatever the theme sets, which is the right way round for the part you grab.
      */
      bg: { $: `${isGlass(entry.id)} ? '${glassBg('chrome')}' : 'chrome'` },
      borderBottom: '1px solid border',
      /*
        Double-click to maximise, the other half of the convention the grip completes.

        On the bar rather than on the grip, so the empty space beside the buttons works too — which is
        where people aim, since the grip is a thin strip and the target for a double-click is
        "the titlebar". The button stays: this is a second route, not the only one.
      */
      onDblclick: { $invoke: 'weApp.layout.toggleMaximiseDock', args: [entry.id] },
    },
    children: [
      /*
        First on the bar, ahead of the tabs and the grip: the strip it collapses into leads with its
        open glyph at the same end — the top of a side strip, the left of a top or bottom one — so the
        control to put a column away and the one to bring it back sit in about the same place.
      */
      whileRestored(entry.id, stowButton(entry.id)),
      tabStrip(entry.id),
      {
        type: 'we-move-handle',
        props: {
          flex: '1',
          // So a folded bar's name can truncate rather than push the controls off the end.
          minWidth: '0',
          height: '100%',
          label: 'Move panel',
          // What a drag picks the panel up by — named, so a test (or a tool) can find it.
          'data-we-panel-grip': entry.id,
          // `onXxx`, not `on:xxx`: the schema renderer recognises an event prop by a capital after
          // "on" and Solid lowercases the rest, so these bind `movestart`, `move` and `moveend`.
          onMovestart: {
            $invoke: 'weApp.layout.beginDockMove',
            args: [entry.id, { $: 'arg.detail.x' }, { $: 'arg.detail.y' }],
          },
          onMove: {
            $invoke: 'weApp.layout.moveDock',
            args: [entry.id, { $: 'arg.detail.dx' }, { $: 'arg.detail.dy' }],
          },
          onMoveend: { $invoke: 'weApp.layout.endDockMove', args: [entry.id] },
        },
        children: [foldedName(entry)],
      },
      ...(entry.aspect ? [outOfPage(entry.id, whileRestored(entry.id, fitButton(entry.id)))] : []),
      whileRestored(entry.id, collapseButton(entry.id)),
      outOfPage(entry.id, whileRestored(entry.id, displaceButton(entry.id))),
      outOfPage(entry.id, maximiseButton(entry.id)),
      whileRestored(entry.id, positionMenu(entry)),
      // Last, and after the menu: the one control whose consequence cannot be undone by clicking it
      // again wants to be the one furthest from the others.
      ...(entry.close || entry.closeAction ? [dockCloseButton(entry)] : []),
    ],
  };
}

/**
 * The panel's name, in the grip, while it is folded — and only then.
 *
 * A panel alone names itself inside its own content, which is why an open one has no title up here:
 * it would be said twice. Folding hides the content, and with it the only thing that said what the
 * panel was — so a column of folded bars was a column of identical grips. The name comes back where
 * the content's heading went.
 *
 * Not for a seat of several, whose tab strip already names every panel in it. Inside the grip
 * rather than beside it, so the whole bar is still what drags; and pressing it without dragging
 * opens the fold (see `endDockMove`), which is what a name on a folded bar invites.
 */
function foldedName(entry: DockEntry): SchemaNode {
  const geo = (field: string) => dockGeometryPath(entry.id, field);
  return {
    type: '$if',
    props: {
      condition: { $: `${geo('collapsed')} && count(${geo('tabs')}) < 2` },
      then: {
        type: 'Row',
        props: { width: '100%', minWidth: '0', ay: 'center', gap: '200', px: '100' },
        children: [
          { type: 'we-icon', props: { name: 'dots-six', size: 'sm', color: 'text-faint' } },
          { type: 'we-text', props: { variant: 'label', truncate: true }, children: [dockTitle(entry)] },
        ],
      },
    },
  };
}

/**
 * The glyphs for putting a lane away, one per edge — and, reversed, for taking it back out.
 *
 * Written as `icon:` entries rather than inline in the expression that picks one, because the icon
 * bundler collects names it can see as values — see `positionMenu` for the day that mattered — and an
 * icon it misses renders as a blank square on an offline build.
 */
export const STOW_ICONS = {
  left: { icon: 'caret-double-left' },
  right: { icon: 'caret-double-right' },
  top: { icon: 'caret-double-up' },
  bottom: { icon: 'caret-double-down' },
} as const;

/**
 * Collapse this panel's lane to a strip at its edge. The strip itself is the way back — see
 * `StowStrip` in `EdgeLanes`.
 *
 * Only on the lane's first titlebar (see `canStow`), because it acts on the column rather than the
 * panel: a button on every titlebar that put three panels away would be a surprise on two of them.
 * The chevrons point at the edge the lane goes to, which is what says "the whole column" rather than
 * "this panel" — a fold's caret points up.
 */
function stowButton(id: string): SchemaNode {
  const geo = (field: string) => dockGeometryPath(id, field);
  const edgeIcon = `${geo('edge')} == 'left' ? '${STOW_ICONS.left.icon}' : ${geo('edge')} == 'right' ? '${STOW_ICONS.right.icon}' : ${geo('edge')} == 'top' ? '${STOW_ICONS.top.icon}' : '${STOW_ICONS.bottom.icon}'`;

  return {
    type: '$if',
    props: {
      condition: { $: geo('canStow') },
      then: {
        type: 'we-tooltip',
        props: { content: 'Collapse to edge', placement: 'bottom' },
        children: [
          {
            type: 'we-button',
            props: {
              // An icon alone has no name for a screen reader; the tooltip is for the pointer.
              label: 'Collapse to edge',
              size: 'xs',
              square: true,
              variant: 'ghost',
              onClick: { $invoke: 'weApp.layout.toggleStowLane', args: [id] },
            },
            children: [
              {
                type: 'we-icon',
                props: { name: { $: edgeIcon } },
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * Shrink the panel to the shape its content wants.
 *
 * A button rather than a menu item, because of how it is used: resizing by hand overshoots, and this
 * is the correction — pressed straight after a drag, often twice while settling on a width. Behind a
 * menu that is three actions for one adjustment.
 *
 * Only where the module publishes an aspect. Without one there is nothing to solve for, and a
 * control that did nothing would be worse than one that is not there.
 */
function fitButton(id: string): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: 'Fit to content', placement: 'bottom' },
    children: [
      {
        type: 'we-button',
        props: {
          label: 'Fit to content',
          size: 'xs',
          square: true,
          variant: 'ghost',
          onClick: { $invoke: 'weApp.layout.fitDock', args: [id] },
        },
        children: [{ type: 'we-icon', props: { name: 'crop' } }],
      },
    ],
  };
}

/**
 * Push the content aside, or stop — out of the menu for the same reason, and greyed out where it
 * cannot work.
 *
 * Disabled rather than hidden on a corner. A control that vanishes when you move a panel is one you
 * stop looking for, and the disabled state carries the actual rule: displacing needs an edge, because
 * a rectangular layout cannot flow around a box in a corner. The store refuses it there anyway —
 * this is the same answer, made visible before the click rather than after it.
 */
/**
 * The seat's members, as a strip on the titlebar of the one showing.
 *
 * Nothing for a seat of one, which is most panels. For a shared seat: one per member, the showing
 * one marked. Before the grip rather than after the controls, because that is where every tab strip
 * anybody has used puts it.
 *
 * ## A tab is a click until it is a drag
 *
 * Each is a `we-move-handle` on `beginTabDrag`/`moveTab`/`endTabDrag` rather than on the ordinary
 * move path, and the difference is that those three do nothing on the press. They have to: acting on
 * a press destroys the element holding the pointer capture, because raising a tab hides the frame
 * this strip lives in and tearing one out of a seat of two takes the strip away with it. Wired
 * straight to `beginDockMove`, a click on a background tab put the drag guides up and left them
 * there, and the tab never changed.
 *
 * So the press records, the pointer has to travel before anything happens, and the panel stays in
 * its seat until the drop — which is how every tab strip behaves, and what keeps this element alive
 * for the whole gesture. A press that goes nowhere brings the tab forward; one that travels shows
 * where it would land, and over nothing leaves it as a card under the pointer.
 *
 * `step: 0` is what keeps the keyboard sane. The handle emits a whole gesture per arrow key, and at
 * the usual 24px that is past the threshold — so every arrow press would tear the panel out of its
 * seat. At zero the gesture goes nowhere, which `endTabDrag` reads as the click it is, so the arrow
 * keys *switch tabs*; moving a panel from the keyboard stays with the titlebar's own grip.
 *
 * The visual is on a wrapper rather than on the handle: `we-move-handle` is a `LayoutElement`, so it
 * takes no `bg` or `r`, and putting the roles on a `Row` keeps them as design-system props instead of
 * raw custom properties in a `styles` bag.
 */
function tabStrip(id: string): SchemaNode {
  const tabs = dockGeometryPath(id, 'tabs');
  const landed = `tab.id == ${dockGeometryPath(id, 'landedTab')}`;

  return {
    type: '$if',
    props: {
      condition: { $: `count(${tabs}) > 1` },
      then: {
        type: 'Row',
        props: { gap: '100', ay: 'center', flex: '0 0 auto', pr: '100' },
        children: [
          {
            type: '$each',
            props: { items: { $: tabs }, as: 'tab' },
            children: [
              {
                type: 'Row',
                props: {
                  ay: 'center',
                  flex: '0 0 auto',
                  r: 'control',
                  px: '200',
                  height: '24px',
                  /*
                    Lit for a moment when it arrives at the front — dropped into the seat, or brought
                    there from the rail — and eased back to its resting fill. The panel's frame did not
                    move, so which tab is lit is the only change on screen and the flash is how the
                    eye finds it. A token duration, so a theme's animation speed and a reduced-motion
                    setting still decide.

                    The accent fill itself rather than `accent-soft`: muted is
                    a tint toward the ground, so in a dark theme it came out darker than the resting
                    tab's `control-surface` — a flash that dimmed the thing it was pointing at. The name
                    keeps its own colour throughout — see the text, below.

                    No fill on hover. The name brightening under the pointer is the move handle's, and
                    `surface-hover` on top of it darkened a tab into the titlebar behind it.
                  */
                  bg: { $: `${landed} ? 'accent' : tab.active ? 'control-surface' : 'transparent'` },
                  /*
                    Quick in, slow out — the fill arrives to be noticed and leaves without drawing the eye
                    back to it. A transition belongs to the state being entered, so each direction takes
                    its own. Both from the theme's duration tokens, the slow one three times the longest,
                    so a theme's animation speed and reduced motion still decide.
                  */
                  transition: {
                    $: `${landed} ? 'background-color 400 ease' : 'background-color calc(var(--we-transition-500) * 3) ease'`,
                  },
                },
                children: [
                  {
                    type: 'we-move-handle',
                    props: {
                      // See the note above: a tab is selected by the keyboard, never moved by it.
                      step: 0,
                      height: '100%',
                      ay: 'center',
                      label: { $: '`${tab.title} — drag out of the stack`' },
                      'data-we-panel-tab': { $: 'tab.id' },
                      onMovestart: {
                        $invoke: 'weApp.layout.beginTabDrag',
                        args: [{ $: 'tab.id' }, { $: 'arg.detail.x' }, { $: 'arg.detail.y' }],
                      },
                      onMove: {
                        $invoke: 'weApp.layout.moveTab',
                        args: [{ $: 'tab.id' }, { $: 'arg.detail.dx' }, { $: 'arg.detail.dy' }],
                      },
                      onMoveend: {
                        $invoke: 'weApp.layout.endTabDrag',
                        args: [{ $: 'tab.id' }, { $: 'arg.detail.x' }, { $: 'arg.detail.y' }],
                      },
                    },
                    children: [
                      {
                        type: 'we-text',
                        props: {
                          variant: 'footnote',
                          truncate: true,
                          maxWidth: '120px',
                          /*
                            The tab showing is at full strength at rest, not only under the pointer, and
                            stays that colour through a flash — only the fill changes.

                            Held bright because pressing a background tab brings a different frame
                            forward, with its own titlebar and its own copy of the strip: the tab under
                            the pointer is a new element, and it came in at the faint resting colour and
                            eased up to the hover one, so the name dimmed on the click and brightened
                            again. The others inherit the handle's faint-to-bright hover.

                            Unchanged through a flash because every way of recolouring it looked wrong: on
                            `on-accent` through the handle it switched in the handle's fixed 120ms while
                            the fill took 400 to arrive and 1.5s to leave, and on its own timing the two
                            still read as separate fades.
                          */
                          color: { $: "tab.active ? 'text' : null" },
                        },
                        children: [{ $: 'tab.title' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * Fold the panel to its titlebar, or open it again.
 *
 * The way a panel gets out of the way without going anywhere: it keeps its place in its lane and its
 * lane-mates take the room, and the content is hidden rather than unmounted. Greyed rather than
 * absent where there is nowhere for that room to go, for the reason the displace toggle is greyed on
 * a corner — the control stays where people look for it, and says why it cannot be pressed. See
 * `canFold` for when that is.
 */
function collapseButton(id: string): SchemaNode {
  const place = (field: string) => `weApp.layout.dockPlacement['${id}'].${field}`;

  return {
    type: 'we-tooltip',
    props: {
      // The refusal names the condition rather than the state, as the displace toggle's does: there
      // has to be somewhere for the room to go, and beside it is the only direction it can go.
      content: {
        $: `${place('canCollapse')} ? (${place('collapsed')} ? 'Unfold' : 'Fold to titlebar') : 'Open a panel beside this one to fold'`,
      },
      placement: 'bottom',
    },
    children: [
      {
        type: 'we-button',
        props: {
          label: {
            $: `${place('canCollapse')} ? (${place('collapsed')} ? 'Unfold' : 'Fold to titlebar') : 'Open a panel beside this one to fold'`,
          },
          size: 'xs',
          square: true,
          variant: { $: `${place('collapsed')} ? 'soft' : 'ghost'` },
          disabled: { $: `!${place('canCollapse')}` },
          onClick: { $invoke: 'weApp.layout.toggleCollapseDock', args: [id] },
        },
        children: [{ type: 'we-icon', props: { name: { $: `${place('collapsed')} ? 'caret-down' : 'caret-up'` } } }],
      },
    ],
  };
}

function displaceButton(id: string): SchemaNode {
  const place = (field: string) => `weApp.layout.dockPlacement['${id}'].${field}`;

  /*
    On the titlebar while the panel floats, and in the position menu once it docks.

    A docked panel's titlebar has the most to carry — fold, collapse-to-edge, full screen, the menu
    and close — and the least room, since a sidebar can be 200px wide. Of those, this is the one a
    docked panel has least need of as a button: dragging the titlebar off the edge already stops it
    taking room, and that is how people undock. A floating card is the opposite case — the button is
    how it *starts* taking room, and there is space for it. See the `displace` entry in `positionMenu`.
  */
  return {
    type: '$if',
    props: {
      condition: { $: dockGeometryPath(id, 'floating') },
      then: displaceControl(id, place),
    },
  };
}

function displaceControl(id: string, place: (field: string) => string): SchemaNode {
  // The name says what a press does, so a screen reader also hears whether content is pushed aside:
  // the button has no pressed state of its own, only the `soft` fill.
  const name = {
    $: `${place('canDisplace')} ? (${place('displace')} ? 'Stop pushing content aside' : 'Push content aside') : 'Snap to an edge to push content aside'`,
  };
  return {
    type: 'we-tooltip',
    props: { content: name, placement: 'bottom' },
    children: [
      {
        type: 'we-button',
        props: {
          label: name,
          size: 'xs',
          square: true,
          variant: { $: `${place('displace')} ? 'soft' : 'ghost'` },
          disabled: { $: `!${place('canDisplace')}` },
          onClick: { $invoke: 'weApp.layout.toggleDockDisplace', args: [id] },
        },
        children: [{ type: 'we-icon', props: { name: 'columns' } }],
      },
    ],
  };
}

/**
 * Cover the screen, or go back to being a card.
 *
 * Here rather than in the module's own controls, which is where the call module had it — the only
 * module that could do it, in a bar that has nothing to do with layout. It sits with the other three
 * things you can do to a panel's shape, and every panel has it now.
 *
 * The glyph swaps, unlike the two beside it: this control's states are opposite *moves* rather than a
 * capability being on or off, so "expand" and "contract" say more than a highlight would.
 */
function maximiseButton(id: string): SchemaNode {
  const maximised = `weApp.layout.dockPlacement['${id}'].maximised`;

  return {
    type: 'we-tooltip',
    props: {
      content: { $: `${maximised} ? 'Exit full screen' : 'Full screen'` },
      placement: 'bottom',
    },
    children: [
      {
        type: 'we-button',
        props: {
          label: { $: `${maximised} ? 'Exit full screen' : 'Full screen'` },
          size: 'xs',
          square: true,
          variant: { $: `${maximised} ? 'soft' : 'ghost'` },
          onClick: { $invoke: 'weApp.layout.toggleMaximiseDock', args: [id] },
        },
        children: [
          {
            type: 'we-icon',
            props: { name: { $: `${maximised} ? 'arrows-in' : 'arrows-out'` } },
          },
        ],
      },
    ],
  };
}

/**
 * The eight positions, and nothing else.
 *
 * It held the fit and displace controls too, which made it a menu about three unrelated things and
 * buried the two that are pressed most. They are buttons beside it now, and this is a position
 * picker — one question, eight answers, each ticked when it is the current one.
 */
/** What closes the panel. A written-out handler wins, for a dock whose close takes an argument — see `closeAction`. */
function closeHandler(entry: DockEntry): SchemaProp {
  const store = entry.storeRef ?? `modules.${entry.moduleId}`;
  return entry.closeAction ?? { $invoke: `${store}.${entry.close}` };
}

/** How far a phone sheet must be pulled down its grabber for letting go to close it. */
const SHEET_DISMISS_PX = 96;

/**
 * The page behind a phone sheet, dimmed, and a tap on it closes the sheet — what a modal's backdrop
 * is. Only for a dock that can be closed; one that cannot still dims, and a tap does nothing.
 */
function sheetScrim(entry: DockEntry): SchemaNode {
  const closes = Boolean(entry.close || entry.closeAction);
  return {
    type: '$if',
    props: {
      condition: { $: `${dockGeometryPath(entry.id, 'edge')} && ${dockGeometryPath(entry.id, 'sheet')}` },
      then: {
        type: 'Column',
        props: {
          position: 'fixed',
          top: '0',
          right: '0',
          bottom: '0',
          left: '0',
          bg: 'overlay',
          // On the modal layer with the sheet, and before it in the document, so under it.
          zIndex: 'modal',
          'aria-hidden': 'true',
          ...(closes ? { onClick: closeHandler(entry) } : {}),
        },
      },
    },
  };
}

/**
 * A phone sheet's grabber: the bar across its top that says it can be pulled down, and is.
 *
 * A `we-move-handle`, the gesture the dock's corners already use: it reports how far it has been
 * dragged since the press, with the pointer captured, and the arrow keys as whole gestures. The sheet
 * follows the finger down (never up — it is already as tall as it goes); let go past
 * `SHEET_DISMISS_PX` it closes, short of that it settles back. Held in the frame's local state
 * rather than the arrangement: a pull is not a placement, and nothing about it outlives the gesture.
 */
function sheetGrabber(entry: DockEntry): SchemaNode {
  const closes = Boolean(entry.close || entry.closeAction);
  return {
    type: 'we-move-handle',
    props: {
      label: closes ? 'Pull down to close' : 'Grabber',
      width: '100%',
      height: '20px',
      flexShrink: '0',
      // Down only, and step by the threshold so a key press is as able to close it as a finger.
      step: SHEET_DISMISS_PX + 1,
      onMovestart: { $setLocal: 'sheetPulling', value: true },
      onMove: { $setLocal: 'sheetPull', value: { $: 'max(0, arg.detail.dy)' } },
      onMoveend: [
        ...(closes
          ? [{ $if: { condition: { $: `local.sheetPull > ${SHEET_DISMISS_PX}` }, then: closeHandler(entry) } }]
          : []),
        { $setLocal: 'sheetPulling', value: false },
        { $setLocal: 'sheetPull', value: 0 },
      ],
    },
    // About 36×4, faint: the mark every phone sheet carries, centred in a strip tall enough to take a thumb.
    children: [{ type: 'Column', props: { width: '40px', height: '5px', r: 'pill', bg: 'border-strong', mt: '100' } }],
  };
}

/**
 * Close the panel — the last control on the titlebar, after the position menu.
 *
 * Rendered by the host rather than by the panel, which is the change: every panel used to draw its
 * own inside its own content, so no two were the same size or in the same place, and the video stage
 * — a grid of tiles with nowhere to put a header — simply had none. A panel's controls belong on the
 * bar that already holds its grip, its position menu and its full-screen button.
 *
 * The action is the module's, because closing is the one thing about a panel the host does not
 * decide: where it sits is the host's and remembered per device, whether it is open is the module's
 * own state. A module that declares no `close` gets no button rather than a dead one.
 */
export function dockCloseButton(entry: DockEntry): SchemaNode {
  const onClick = closeHandler(entry);

  return {
    type: 'we-tooltip',
    props: { content: 'Close', placement: 'bottom' },
    children: [
      {
        type: 'we-button',
        props: {
          // An icon alone has no name; the tooltip shows on hover and names nothing for a screen reader.
          label: 'Close',
          size: 'xs',
          square: true,
          variant: 'ghost',
          onClick,
        },
        children: [{ type: 'we-icon', props: { name: 'x' } }],
      },
    ],
  };
}

function positionMenu(entry: DockEntry): SchemaNode {
  const id = entry.id;
  const place = (field: string) => `weApp.layout.dockPlacement['${id}'].${field}`;

  /*
    An options object, not three positional arguments — and the reason is the icon bundler.

    `collect-icons` reads icon names out of source, and a name passed positionally into a helper is
    invisible to it: it looks for `icon: '…'`, or a name beside a `we-icon`. Written the short way,
    all eight of these fell through to the CDN and would have been blank squares on an offline
    desktop build. The kit's own conventions ask for options objects anyway; this is the case where
    the convention has teeth.
  */
  const at = (opts: { snap: SnapPoint; label: string; icon: string }) => ({
    id: opts.snap,
    type: 'toggle',
    label: opts.label,
    icon: opts.icon,
    checked: { $: `${place('snap')} == '${opts.snap}'` },
    onToggle: { $invoke: 'weApp.layout.snapDock', args: [id, opts.snap] },
  });

  return {
    type: 'DropdownMenu',
    props: {
      triggerIcon: 'dots-three',
      /*
        One of the row, not the row's only filled thing.

        The four controls beside it are `xs` ghost squares, and this drew `DropdownMenu`'s own
        trigger: a filled pill, because without `square` the size's horizontal padding still
        applies, and one that hovered to the accent, because the component overrode the fill of the
        `solid` variant and not its hover. Asking for `ghost` is enough now — icon-only is
        inferred from an icon with no label, and brings the square with it.
      */
      triggerVariant: 'ghost',
      // The tooltip its four neighbours all have. A `dots-three` chip says nothing about its
      // subject, and this one's subject is the whole of what the menu does.
      triggerTitle: 'Position',
      size: 'xs',
      /*
        A size larger than the trigger, and the reason the two are separate props.

        The trigger has to fit the titlebar; the list has to be read. At `xs` the items came out at
        12px beside a panel whose own controls are larger, which is the wrong way round for the thing
        you are reading rather than the thing you are aiming at.
      */
      itemSize: 'sm',
      placement: 'bottom-end',
      items: [
        /*
          The way back to the arrangement the interface designed.

          Only when there is one to go back to and the panel has actually been moved away from it —
          `layoutPinned` is both of those. Otherwise this is a control that would do nothing, which
          is what `fitButton` is absent for on a module publishing no aspect.

          First in the list, and separated: it undoes a position rather than choosing one, so
          grouping it with the eight would read as a ninth place to put the panel.
        */
        /*
          The way back into the template, for a section that has a place there.

          Before the reset, because it is the more specific answer: a section broken out of a
          sidebar and dragged around is put back by this, and "Reset to layout" would do the same
          and also forget its size. Only for a panel with a `home` — an ordinary panel has no page
          to return to, and the item would be a control that does nothing.
        */
        {
          id: 'home',
          label: 'Return to page',
          icon: 'arrow-square-in',
          disabled: { $: `!${place('home')} || ${place('snap')} == 'home'` },
          onAction: { $invoke: 'weApp.layout.returnHome', args: [entry.id.replace(/^template:/, '')] },
        },
        {
          id: 'reset',
          label: 'Reset to layout',
          icon: 'arrow-counter-clockwise',
          // Disabled rather than hidden, for the reason `displaceButton` is: a control that vanishes
          // when you move a panel is one you stop looking for, and the disabled state carries the
          // actual rule — there is a layout to go back to, and you are not on it.
          disabled: { $: `!weApp.layout.layoutPinned['${id}']` },
          onAction: { $invoke: 'weApp.layout.resetDockToLayout', args: [id] },
        },
        /*
          Taking room, for a docked panel — the titlebar's toggle, moved here once there is a sidebar's
          worth of controls competing for a sidebar's worth of width. See `displaceButton`. Hidden
          while floating, where the button is back on the bar.
        */
        {
          id: 'displace',
          type: 'toggle',
          label: 'Push content aside',
          icon: 'columns',
          checked: { $: place('displace') },
          hidden: { $: dockGeometryPath(id, 'floating') },
          onToggle: { $invoke: 'weApp.layout.toggleDockDisplace', args: [id] },
        },
        at({ snap: 'top-left', label: 'Top left', icon: 'arrow-up-left' }),
        at({ snap: 'top', label: 'Top', icon: 'arrow-line-up' }),
        at({ snap: 'top-right', label: 'Top right', icon: 'arrow-up-right' }),
        at({ snap: 'left', label: 'Left', icon: 'arrow-line-left' }),
        at({ snap: 'right', label: 'Right', icon: 'arrow-line-right' }),
        at({ snap: 'bottom-left', label: 'Bottom left', icon: 'arrow-down-left' }),
        at({ snap: 'bottom', label: 'Bottom', icon: 'arrow-line-down' }),
        at({ snap: 'bottom-right', label: 'Bottom right', icon: 'arrow-down-right' }),
      ],
    },
  };
}

/**
 * The gaps in a strip, drawn as lines while a panel is over them.
 *
 * The convention every application with dockable panels shares: a drop that could only report an
 * *edge* can only ever return a panel to where the registry put it, so the gaps between the panels
 * already there become targets, and the one you are over is drawn as a line. Photoshop draws it
 * between groups, VS Code highlights the gap, and both mean the same thing — "let go and it goes
 * here, in this position".
 *
 * Thin, and only lit when active: eight dashed boxes plus four dashed lines would be more decoration
 * than the screen can carry. The line says *between these two*, which a box cannot.
 */
// The store builds the key, and the frame only ever compares it. It names four things now — the
// axis, the edge, the lane and the position along it — and rebuilding that here would be a second
// spelling of one identity, for the two to disagree about the day a fifth is added.
const INSERT_IS_ACTIVE = 'weApp.layout.activeInsert == slot.key';

function insertLines(id: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `weApp.layout.movingDock == '${id}'` },
      then: {
        type: '$each',
        props: { items: { $: 'weApp.layout.insertSlots' }, as: 'slot' },
        children: [
          {
            /*
              The line, drawn where the store says — which is *on* the boundary, not centred in the
              target measured against it. Those are two different boxes for a reason: see
              `insertionSlots`.
            */
            type: 'Column',
            props: {
              position: 'fixed',
              top: { $: 'slot.top' },
              left: { $: 'slot.left' },
              width: { $: 'slot.width' },
              height: { $: 'slot.height' },
              // A seam is a line; a seat is a box. The box is a filled region rather than an outline
              // because what it means is "into this", and a wash over a panel reads as that.
              r: { $: "slot.mode == 'tab' ? '500' : 'pill'" },
              // The drag is a pointer capture on the grip; a target that could swallow a pointer event
              // would end the drag it exists to guide.
              pointerEvents: 'none',
              // Above every panel, for the reason the snap targets are — see there.
              zIndex: 'chrome',
              bg: { $: `${INSERT_IS_ACTIVE} ? 'accent' : 'surface-active'` },
              opacity: {
                $: `${INSERT_IS_ACTIVE} ? (slot.mode == 'tab' ? 0.35 : 1) : (slot.mode == 'tab' ? 0.1 : 0.4)`,
              },
            },
          },
        ],
      },
    },
  };
}

/**
 * The outline of what is being dragged, for the one gesture that cannot carry the panel itself.
 *
 * A panel follows the cursor, which is what a window does and what nothing here has to draw; a whole
 * stack does too, its other tabs riding along hidden. One **tab** cannot: it would have to leave the
 * seat to be carried, and leaving takes the strip away along with the pointer capture on it, so the
 * drag would die where it stands.
 *
 * That left a tab drag showing drop guides and nothing else, which reads as a drag that is not
 * working: the guides say where it would go and nothing says what is going there. So it carries an
 * outline — the box the panel would occupy, named, under the hand. `layoutStore.dragGhost` is null
 * for every other drag, so this draws nothing for them.
 *
 * `pointerEvents: 'none'` for the reason the snap targets have it: the drag is a pointer capture on
 * the grip, and a target that could swallow a pointer event would end the drag it exists to show.
 */
function dragGhost(id: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `weApp.layout.movingDock == '${id}' && weApp.layout.dragGhost` },
      then: {
        type: 'Column',
        props: {
          position: 'fixed',
          top: { $: 'weApp.layout.dragGhost.top' },
          left: { $: 'weApp.layout.dragGhost.left' },
          width: { $: 'weApp.layout.dragGhost.width' },
          height: { $: 'weApp.layout.dragGhost.height' },
          maxHeight: '60vh',
          pointerEvents: 'none',
          zIndex: 'chrome',
          r: '500',
          border: '2px solid accent',
          bg: 'accent-soft',
          opacity: 0.7,
          // No shadow: this is an outline of where a panel would go, not a panel. A shadow would
          // make it read as one — and `chromeLayering.test.ts` picks the frame's own box out of this
          // tree *by* its shadow, on the stated grounds that nothing else in the frame has one.
          overflow: 'hidden',
        },
        children: [
          {
            type: 'Row',
            props: { width: '100%', ay: 'center', gap: '200', px: '300', py: '200' },
            children: [
              { type: 'we-icon', props: { name: 'dots-six', size: 'sm', color: 'accent-text' } },
              {
                type: 'we-text',
                props: { variant: 'label', color: 'accent-text', truncate: true },
                children: [{ $: 'weApp.layout.dragGhost.title' }],
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * Where a dragged panel can land, shown only while one is being dragged.
 *
 * Eight boxes, with the one it would take right now lit up. Drawn from the host's own `snapTargets`
 * rather than from the panel's size, because what a target has to communicate is *where*, not how
 * big — a target the size of the panel would be invisible for a small one and would cover the screen
 * for a large one.
 *
 * `pointerEvents: 'none'` throughout: the drag is a pointer capture on the grip, and a target that
 * could swallow a pointer event would end the drag it exists to guide.
 */
const SNAP_IS_ACTIVE = 'weApp.layout.activeSnap == target.id';

function snapTargets(id: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `weApp.layout.movingDock == '${id}'` },
      then: {
        type: '$each',
        props: { items: { $: 'weApp.layout.snapTargets' }, as: 'target' },
        children: [
          {
            type: 'Column',
            props: {
              position: 'fixed',
              top: { $: 'target.top' },
              left: { $: 'target.left' },
              width: { $: 'target.width' },
              height: { $: 'target.height' },
              r: '500',
              pointerEvents: 'none',
              /*
                Above the panels, not beside them.

                These belong to the frame of the panel being dragged, which is one entry among several
                at the same `sticky` layer — so whether a guide was visible depended on where its own
                panel happened to sit in the slot order. A guide you can only sometimes see is worse
                than none, since the rule it is teaching looks intermittent.
              */
              zIndex: 'chrome',
              border: { $: `${SNAP_IS_ACTIVE} ? '2px solid accent' : '2px dashed border-strong'` },
              bg: { $: `${SNAP_IS_ACTIVE} ? 'accent-soft' : 'transparent'` },
              opacity: { $: `${SNAP_IS_ACTIVE} ? 0.9 : 0.5` },
            },
          },
        ],
      },
    },
  };
}

/**
 * Every edge and corner you can pull, for a floating panel; the one that faces the content, for a
 * panel that displaces it.
 *
 * A floating panel takes room from nothing, so all four sides are free to move and the corners move
 * two at once — which is what a window does, and what people try before they try anything else. A
 * displacing panel spans its edge by definition: three of its sides are pinned to the region and only
 * the inner one is a size at all, so it gets exactly one handle and the geometry hands back only that
 * side (see `handleX` / `handleY`).
 *
 * The corners are `we-move-handle`s rather than resize handles, because a corner is a two-axis drag
 * and `we-resize-handle` reports one number along one axis. Same gesture, same pointer capture; only
 * the arithmetic at the other end differs.
 */
function grips(id: string): SchemaNode[] {
  const geo = (field: string) => dockGeometryPath(id, field);
  /*
    A maximised panel has no grips, and saying so takes a conjunction rather than reading `floating`.

    The geometry already says it — `handleX` and `handleY` are both absent, which is the docstring's
    "there is nothing left to give it" — but the maximised box also reports `floating: true`, which it
    has to: `floating` is what draws the radius, the shadow and the glass. So every edge matched the
    `$or` below and every corner matched outright, and a maximised panel drew all eight.

    They were not inert. `resizeDock` reads the same flag to decide what a drag means, took the
    floating arm, and wrote the rect it measured — the whole window — over the card's `w`/`h`. The
    panel looked unchanged, because the maximised branch resolves ahead of the placement; the size it
    would restore to was gone, and for a panel whose dock thickness falls back to the card, so was the
    size it would dock at.
  */
  // Nor does a phone sheet: it has one shape, and its grabber is the one thing it is dragged by.
  const grippable = `!${geo('maximised')} && !${geo('sheet')} && ${geo('floating')}`;

  /*
    A boundary in a lane belongs to both panels, so neither of them draws it.

    Stacked, the later panel's leading edge and the earlier one's trailing edge are the same line —
    two grips for one boundary, each resizing only its own panel, which is why pulling it felt like
    neither. Both are suppressed, and the lane draws the boundary (`Divider` in `EdgeLanes`).

    Which sides those are comes from `laneAxis`, because it depends on the edge: a lane down the left
    divides the height, so the pair meet top-to-bottom; a lane across the top divides the width, so
    they meet left-to-right. It was the bottom either way, which drew a horizontal grip between two
    panels sitting side by side and wrote a height that arrangement does not read.
  */
  const alongLane = (axis: 'vertical' | 'horizontal') => `${geo('laneAxis')} == '${axis}'`;
  // The side of a panel that faces the *next* panel in its lane: down a vertical lane, rightward
  // along a horizontal one. The opposite side faces the previous one.
  const trailing = { vertical: 'bottom', horizontal: 'right' } as const;

  /*
    And a lane's *own* edge is not any one member's either.

    The side facing the content is where a displacing panel's thickness is dragged from, and in a lane
    that thickness is shared: every member moves. So the lane draws that grip (`InnerEdge`), spanning
    it, and no frame in it draws its own.
  */
  const inLane = geo('inLane');

  const edges: SchemaNode[] = (['left', 'right', 'top', 'bottom'] as const).map((side) => {
    const facing = geo(side === 'left' || side === 'right' ? 'handleX' : 'handleY');
    const shown = `(${grippable}) || ${facing} == '${side}'`;
    const axis = side === 'top' || side === 'bottom' ? 'vertical' : 'horizontal';
    // Suppressed only when this side really is a seam — a panel with a lane-mate on the other axis
    // keeps every grip it had.
    const seam = side === trailing[axis] ? geo('below') : geo('above');
    // The lane's own edge, which the lane draws instead. Only in a lane pushing the content aside: a
    // card over the content owns its width, so its grip means what it says.
    const laneOwned = `!${geo('floating')} && ${inLane} && ${facing} == '${side}'`;
    return {
      type: '$if',
      props: {
        condition: { $: `(${shown}) && !(${seam} && ${alongLane(axis)}) && !(${laneOwned})` },
        then: resizeEdge(id, side),
      },
    };
  });

  const corners: SchemaNode[] = (['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).map((corner) => ({
    type: '$if',
    props: { condition: { $: grippable }, then: resizeCorner(id, corner) },
  }));

  return [...edges, ...corners];
}

/** One side, dragged along its own axis. */
function resizeEdge(id: string, side: 'left' | 'right' | 'top' | 'bottom'): SchemaNode {
  const vertical = side === 'left' || side === 'right';

  return {
    type: 'we-resize-handle',
    props: {
      orientation: vertical ? 'vertical' : 'horizontal',
      // Flush with the panel's own border, so dragging thickens the line that is already there
      // rather than revealing a second one a few pixels inside it.
      align: side === 'left' || side === 'top' ? 'start' : 'end',
      /*
        A line to thicken only where there is a boundary to thicken.

        A displacing panel's edge *is* the seam between it and the content it pushed aside, and the
        3px bar under the pointer reads as that seam answering. A floating panel has no seam — the bar
        becomes a coloured stripe stuck to the side of a card, and it disagrees with the corner grips,
        which draw nothing and feel cleaner for it. The cursor is the affordance there, as it is for
        every window corner anybody has dragged. Keyboard focus still shows: see `line` on the
        primitive.
      */
      line: { $: `${dockGeometryPath(id, 'floating')} ? 'none' : 'auto'` },
      styles: { '--we-resize-handle-thickness': '3px' },
      position: 'absolute',
      zIndex: 'sticky',
      // Pinned to its own side and stretched along the other axis, so one node serves all four.
      ...(vertical
        ? { top: '0', bottom: '0', [side]: '0', width: '8px' }
        : { left: '0', right: '0', [side]: '0', height: '8px' }),
      onResizestart: { $invoke: 'weApp.layout.beginDockResize', args: [id] },
      onResize: {
        $invoke: 'weApp.layout.resizeDock',
        // The axis this side does not own is passed as zero rather than omitted: one action
        // signature serves edges and corners, and an edge contributes nothing on its own axis.
        args: vertical ? [id, side, { $: 'arg.detail.delta' }, 0] : [id, side, 0, { $: 'arg.detail.delta' }],
      },
      onResizeend: { $invoke: 'weApp.layout.endDockResize' },
    },
  };
}

/** One corner, dragged in both axes at once. */
function resizeCorner(id: string, corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'): SchemaNode {
  const [vertical, horizontal] = corner.split('-') as ['top' | 'bottom', 'left' | 'right'];

  return {
    type: 'we-move-handle',
    props: {
      position: 'absolute',
      zIndex: 'sticky',
      width: '14px',
      height: '14px',
      [vertical]: '0',
      [horizontal]: '0',
      label: `Resize from the ${corner.replace('-', ' ')}`,
      // Diagonal both ways, so the cursor names the axis pair rather than a direction of travel.
      styles: { cursor: corner === 'top-left' || corner === 'bottom-right' ? 'nwse-resize' : 'nesw-resize' },
      onMovestart: { $invoke: 'weApp.layout.beginDockResize', args: [id] },
      onMove: {
        $invoke: 'weApp.layout.resizeDock',
        args: [id, corner, { $: 'arg.detail.dx' }, { $: 'arg.detail.dy' }],
      },
      onMoveend: { $invoke: 'weApp.layout.endDockResize' },
    },
    // No glyph: a corner grip is read from the cursor and from the corner it sits in, and a visible
    // handle in all four corners of a video tile is four things covering the picture.
    children: [{ type: 'Column' }],
  };
}
