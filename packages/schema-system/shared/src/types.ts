import type { RendererStores } from '@we/backend-shared';

import type { TemplateMessages } from './messages';

// Pure framework-agnostic schema types
export type SchemaProp = string | number | boolean | Record<string, unknown> | SchemaProp[] | undefined;
export type StoreDeclaration = Record<string, true | { actions?: string[]; state?: string[] }>;
/** How a panel is framed — see `TemplatePanel.frame`. */
export type PanelFrame = 'window' | 'flush' | 'none';

/**
 * A panel this interface has, and where it starts.
 *
 * Two things in one list, because from a template's side they are one question — "what panels does
 * this interface have" — and splitting them would mean two declarations that could disagree about
 * the same edge:
 *
 * - **`module`** places a panel some module already contributes. The template decides where it
 *   opens; the module still owns what is in it and whether it is open.
 * - **`node`** supplies the content itself. The shell owns the frame and the open flag, because
 *   there is no module to own them.
 *
 * Positions are named, never pixels — the same reason `DockSize` is a name. A template cannot see
 * the viewport, and a coordinate it guessed would be wrong on a display it never ran on. A *size*
 * may be pixels, through `box`, because the host clamps it to the room there is: a box too big for
 * the window is capped rather than hung off its edge.
 */
export type TemplatePanel = {
  /**
   * Stable, and the author's to choose.
   *
   * Placements are remembered per panel id, so an id that changed when the list was reordered would
   * throw away wherever somebody had dragged it. Generated indices were the alternative and have
   * exactly that failure.
   */
  id: string;
  /**
   * The module whose panel this places. Mutually exclusive with `node`. The host's own panels are
   * named the same way — `shell` is the space's settings — so a template can place those too.
   */
  module?: string;
  /**
   * Which of that module's panels, where it contributes more than one — its declared `name`.
   *
   * Unnecessary for a module with a single panel, which is most of them: the host resolves the name
   * to that one dock. A module with several has no default worth guessing — supplying a transcript
   * body into a settings panel is a silent wrong answer — so the host refuses and says so until an
   * entry names one.
   */
  dock?: string;
  /** The panel's content, for a panel the template supplies. Mutually exclusive with `module`. */
  node?: SchemaNode;
  /** Shown in the titlebar. Only meaningful with `node`; a module's panel names itself. */
  title?: string;
  /** Which of the eight positions it opens at. */
  snap?: 'top-left' | 'top' | 'top-right' | 'right' | 'bottom-right' | 'bottom' | 'bottom-left' | 'left';
  /** Where it sits *along* the edge among the panels sharing its lane — lower is nearer the start. */
  order?: number;
  /**
   * Which lane it is in, counting inward from the edge — 0 is against the edge.
   *
   * The second of an edge's two coordinates: `band` is how far in, `order` is where along. Two panels
   * that name the same band share one lane and divide the edge between them; a panel that names none
   * gets a lane of its own.
   *
   * Only meaningful with `displace`. A floating panel takes no room, so there is nothing for it to be
   * inboard of — every float on an edge already shares one lane, which is the column `order` divides.
   *
   * "Two sidebars down the left, one above the other, both pushing the content aside" is what this
   * makes sayable, and it was unreachable before: whether panels stacked inward or divided the edge
   * was decided by `displace`, which is a question about taking room and not about position.
   */
  band?: number;
  /**
   * Position within a seat shared with other panels — a tab.
   *
   * Two entries with the same lane and the same explicit `order` share a seat: one shows, the rest
   * stack behind it, and the one showing carries a strip naming them all. `tab` orders the strip.
   * Absent `order` is a seat of its own, so nothing that never said `order` starts sharing.
   */
  tab?: number;
  /**
   * Start **in the template**, at the `$panels` outlet of this name, rather than on an edge.
   *
   * A section: it renders inline, in the template's flow, with no frame — and the reader can break
   * it out into a panel, drag it to an edge, fold it, stack it, and put it back. Picture-in-picture
   * for any region of a page. `order` is its position among the sections in that lane; `snap` is
   * where it goes when broken out, if the reader does not drag it somewhere.
   *
   * `home` is a lane like the edges are, so nothing here touches the tree: the outlet stays where
   * the author put it, and which sections start in it is data.
   */
  home?: string;
  /**
   * Not promotable: renders in its lane with no break-out grip, and no drop can move it.
   *
   * For a section with no standalone value — the compose box, a page's own header. The test is
   * whether somebody would want it beside a *different* page; if not, it is arrangement, not a
   * panel, and a corner button on it is noise.
   */
  fixed?: boolean;
  /**
   * How the panel is framed, wherever it is: `window` — a titlebar to move it by, its name and its
   * controls; `flush` — no titlebar, as a sidebar is part of the page around it, with a grip and its
   * close shown on hover (and a slim header naming it, in a lane, where it draws no heading of its
   * own); `none` — its content and nothing else. Absent, the place decides: a panel on an edge or
   * floating has a window's frame, one in a lane the lane's `frame`, or flush.
   */
  frame?: PanelFrame;
  /** How much room it asks for. Resolved against the viewport by the host. */
  size?: 'sm' | 'md' | 'lg' | 'full';
  /**
   * The box it opens at, in pixels, where a named size is the wrong shape. Either side may be omitted.
   *
   * `size` gives a card whose width comes from a table and whose height is 16:9 of that, which is
   * right for "a panel" and wrong for anything with a shape of its own: a key is tall and narrow, a
   * strip of faces is wide and low, and neither is a `sm` of anything. This says the shape.
   *
   * The whole panel, titlebar and frame included — the same box `min` is measured against, so the
   * two can be compared. Content that wants a given area adds the host's chrome to it.
   *
   * An opening bid, exactly as `size` is: clamped to the room there is, beaten by a drag, never
   * written. A width alone keeps the 16:9 height derived from it; a height alone keeps the width
   * `size` names. On a displacing edge the side across the edge is the thickness, and the side along
   * it is the base a lane divides by `grow`.
   */
  box?: { width?: number; height?: number };
  /**
   * Its share of the spare room in a floating column, relative to its neighbours. Absent means 1.
   *
   * "The transcript takes most of the height, the panel under it does not" is a large panel with
   * grow and a small one with `grow: 0`.
   */
  grow?: number;
  /** Push the content aside rather than covering it. Honoured on an edge snap only. */
  displace?: boolean;
  /**
   * The smallest box the panel's content is usable in, in pixels. Either side may be omitted.
   *
   * The one place a declaration writes pixels, and deliberately: a floor is a fact about the
   * *content* — below this many pixels the thing inside stops working — not a guess about the
   * viewport. The host has a default for panels that say nothing, and it is wrong in both directions
   * often enough that a panel sharing a lane with two others should say where usable stops.
   */
  min?: { width?: number; height?: number };
  /**
   * Only while one of these segments is in the path. Absent means every route.
   *
   * What makes a layout change as somebody moves between views — a graph wants a transcript
   * beside it and a task list does not. A view that declares its own `meta.panels` needs none of
   * this; `route` is for a space template that routes itself, which is how every showcase template
   * works and which has no views to hang a declaration on.
   *
   * A list because "these two pages, not the third" is an ordinary thing to want and a single
   * segment could not say it. The alternative people reached for — the same `id` declared twice with
   * different routes — happens to work, since exactly one survives the filter and the dock id is
   * stable, but it is one panel written down twice for the two to disagree about later.
   *
   * It says *whether*, never *where*. A panel that moved from one route to the next would work
   * until the reader dragged it once: a stored placement is keyed by template and panel, not by
   * route, and it outranks every declaration — so per-route positions would silently stop applying
   * the first time somebody used the panel. Where a page genuinely needs its own arrangement, it
   * wants to be a **view** with its own `meta.panels`.
   */
  route?: string | string[];
  /**
   * Whether to open the panel as well as place it. Absent means yes.
   *
   * For a panel the template supplies (`node`), `false` starts it closed: it opens when the template
   * calls `viewState.openTemplatePanel(id)` — an inspector, opened when something is chosen.
   *
   * Opening a module's panel means invoking the action its launcher declares, and that action is not
   * always "open a panel": the call module's is `goToCall`, which **joins a call** when there is not
   * one. A template that placed the call window would therefore start a call on entering the space.
   *
   * So a declaration can place without opening. The panel appears where the template asked for it
   * *if* the module opens it, and the template never reaches for the module's own verb.
   */
  open?: boolean;
};

/** What a view can be handed: the space, a record, or a person. */
export type SubjectType = 'space' | 'record' | 'agent';

/**
 * What a view says it draws, and what a view slot hands over — the same shape, so whether one fits
 * the other is a comparison (see `viewSlots.ts`). `entity` and `kind` narrow a record: a
 * `CollectionBlock` that is a call is `{ subject: 'record', entity: 'CollectionBlock', kind: 'call' }`.
 */
export interface ViewDraws {
  subject: SubjectType;
  entity?: string;
  kind?: string;
  /**
   * Only for a view: the one slot, by its id, that offers it. Absent, every slot handing over this
   * subject does. A view that draws the space is otherwise offered by every part that shows the
   * space; one made for the `plan` part says `{ subject: 'space', slot: 'plan' }`. Ignored on what a
   * slot accepts, and on a record page, which has no slot.
   */
  slot?: string;
}

/**
 * What a view slot hands its view, read as `subject` in the view's expressions. It always carries an
 * `id` — the space's, the record's, the person's DID — which is what keeps the view drawn while the
 * subject stays the same one.
 */
export type Subject =
  | { type: 'space'; id: string }
  | { type: 'record'; entity: string; id: string; kind?: string }
  | { type: 'agent'; id: string; did: string };

/**
 * One box of a template's sketch (`TemplateMeta.thumbnail`), in a frame 150 wide and 100 tall: the
 * rectangle a `we-shape` mark is, so the sketch is drawn as one.
 */
export type TemplateThumbnailBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Corner radius, in the frame's units. */
  rx?: number;
  /** A colour role (`accent`, `border`) or a scale position. Absent, the sketch's own tint. */
  fill?: string;
};

export type TemplateMeta = {
  name: string;
  description: string;
  icon: string;
  /**
   * The language the template's own text is written in, as a BCP 47 tag: the table `t()` falls back
   * to, and the language of every literal not moved into `messages`. See
   * `docs/spec/template/messages.md`.
   */
  language?: string;
  /**
   * The template's own words in more than one language: BCP 47 tag to a table of key to message,
   * drawn with `t({ key, args })`. Travels with the template, so a community translates it without
   * the author. See `messages.ts`.
   */
  messages?: TemplateMessages;
  /**
   * A theme this template is designed to be seen in — a **suggestion**, never a setting.
   *
   * Resolved rather than written: it takes effect as a rung in the theme chain, so switching
   * template changes the look without overwriting anyone's choice, and switching back restores what
   * was there. See `spaceStore`'s theme resolution for the precedence, which turns on *who chose the
   * template* rather than on layer: a theme picked alongside a template stops applying once someone
   * overrides that template, because it was a decision about a different interface.
   *
   * Lives in `meta` rather than only on the `Template` model because built-in templates have no
   * model record — they are schemas in the registry — and because here it travels with a fork, a
   * publish and a `?template=` link. `Template.themeId` is the queryable mirror `saveTemplate`
   * writes.
   *
   * Honoured only when the theme resolves for this agent; a suggestion naming something they have
   * not installed is reported once and ignored, exactly as `?theme=` in a share link is.
   */
  themeId?: string;
  /**
   * The themes this template is designed for, its default first — for an app offering more than one
   * look (a flat and a glowing one), each by its id. Where both are given, `themeIds` wins and
   * `themeId` is ignored. Read either with `templateThemeId`, which answers with the default.
   */
  themeIds?: string[];
  /**
   * A sketch of how this template lays a space out — a few boxes, its sidebar, its header, its main
   * column — drawn small wherever templates are chosen between, in the theme the template suggests.
   * Boxes are in a frame 150 wide and 100 tall; a box may name a colour role as its `fill`, and is
   * otherwise drawn in a neutral tint of the theme. An empty list is a blank page.
   *
   * A sketch rather than a picture because a template is data and has no rendering of its own until
   * it is drawn in a space: a sketch travels with a fork and a publish, costs nothing, and stays true
   * to the template's own colours. Absent, the chooser draws a neutral sidebar-and-content sketch.
   */
  thumbnail?: TemplateThumbnailBox[];
  /**
   * For a space template: the view slots it offers new views for, in the order they are offered, each
   * by its id and with the name to offer it under where that differs from the slot's own `label`.
   * A template reusing another's pages can carry slots it does not lead people to: those stay drawn and
   * keep their views, but Add a view does not offer them. Absent, every slot is offered, as written.
   * See `viewSlots.ts`.
   */
  viewSlots?: { id: string; label?: string }[];
  /**
   * What this view can be handed — a view slot offers it where one of these fits what the slot
   * hands over, and the record page uses it for a record nothing more specific claims (see
   * `recordViews.ts` and `viewSlots.ts`). A view for a call's own page says
   * `[{ subject: 'record', entity: 'CollectionBlock', kind: 'call' }]`; a globe that reads the whole
   * space says `[{ subject: 'space' }]`. The view says what it draws, never the model: UI does not
   * travel inside a model every other reader of the space carries.
   */
  draws?: ViewDraws[];

  /**
   * Where the view suits being drawn: `'page'` is a page of its own (the record page), `'panel'` is a
   * panel beside something else (the inspector). Absent means a page. A slot that says `byShape` shows,
   * for a record, the view that draws its entity and says `'panel'`. A call's page does not say it, so
   * it never takes the inspector over. See `viewSlots.ts` and docs/architecture/views.md.
   */
  contexts?: ('page' | 'panel')[];

  /**
   * How this template draws one record, by type: `'Entity'` or `'Entity:kind'` to a view node, or to
   * the id of a view available here. The record page asks this first, before any view that says it
   * draws the type, and falls back to the generic page. Nodes here are the template's own, drawn and
   * judged with it, and are never views a space switches on.
   */
  recordViews?: Record<string, SchemaNode | string>;
  /**
   * What this template *is* — a space's whole interface, one view inside one, or the app around them.
   *
   * An `'app'` is WE's own chrome as a template: the sidebar, the rail and whatever surrounds every
   * space, placed as host parts (`{ type: '$part', props: { id: 'host.sidebar' } }`) beside nodes of
   * its own. It is chosen by the agent, not by a space, and never applied as a space's template.
   *
   * A `'space'` template (the default, and what every template was before roles existed) owns the
   * space's chrome, its route table and the arrangement everything sits in. A `'view'` is a swappable
   * part of one: it renders at one segment under the space template's `$views` marker, and knows
   * nothing about what surrounds it.
   *
   * The distinction earns its place because it decides what a fork costs. A community that wants a
   * seventh view used to fork the whole space template and drift from upstream forever; with views,
   * the view is the unit — they install one, or write one, and the space template they share with
   * everybody else keeps improving underneath them.
   *
   * Optional and defaulted rather than required: absent means a space template, which is what every
   * template written before roles is.
   *
   * A `'page'` is a page of an app's own — its About page, a guide — opened above everything as the
   * host's settings and profile are, never as a space's template. Only a bundle brings one, in its
   * `pages`; see `Bundle.pages`.
   *
   * A `'base'` is the app before a session: the screens a deployment shows before any backend is
   * connected — making or linking an identity, choosing where to connect, the device being offline.
   * Only a bundle brings one, in its `base`, and only the base host draws it, against the session-less
   * `baseStore`; see `Bundle.base`.
   *
   * A `'dashboard'` is a person's own page across every space they are in — Home, where WE opens. Its
   * cards read across spaces (a `$query` whose `dataset` is `weApp.spaces.orderedDatasets`).
   */
  role?: 'space' | 'view' | 'app' | 'page' | 'part' | 'base' | 'dashboard';
  /**
   * For a `'part'`: up to six rows of each query it reads, as they were where it was kept, holding only
   * the fields it reads. What it is drawn against where it is not in a space — its card in the person's
   * library or the marketplace — so a post card looks like a post card rather than its empty state.
   * Never read in a space, where its queries answer.
   *
   * A part is a piece of a template kept to use again: a node and the root queries and local state it
   * reads, hoisted onto it. It is never worn as a space's template; it is put into one.
   */
  sample?: Record<string, Record<string, unknown>[]>;
  /** For a `'part'`: the record types its queries read, by name, which a space it goes into needs. */
  recordTypes?: string[];
  /**
   * For a `'view'`: the URL segment it renders at, and the identity a space enables or disables it
   * by. Ignored on a space template.
   *
   * The template's own suggestion, not a fixed address — a space's view list pairs a segment
   * with a view id, so two views can offer the same default segment and a community can put either
   * one at `/cards` without either template knowing. What it must be is *stable*: it is in the URL,
   * so changing it breaks every link anyone has shared.
   */
  segment?: string;
  /**
   * For a space template: address parameters that say how the reader is looking at the space rather
   * than what at — a reading mode, say — which the host carries on every navigation inside the
   * space, so no link has to. A reader's choice for a view slot (`view-<slot>`) is kept without being
   * named here.
   */
  keepParams?: string[];
  /**
   * For a `'view'`: keep this view mounted when the user navigates to a sibling, rather than
   * unmounting it. Becomes the route's `keepAlive`. Ignored on a space template.
   *
   * The expensive-to-rebuild case, and it is narrower than it looks — a Cesium globe, a live map, a
   * running WebGL scene. Ordinary views should not set it: a kept-alive view holds its
   * subscriptions open for as long as the space is, which is the cost that buys the instant return.
   */
  keepAlive?: boolean;
  /**
   * Fixed chrome this space template paints over the content, for floating panels to keep clear of.
   *
   * A template that pins a nav strip or a toolbar has the same problem a module's call bar does: a
   * panel snapped to that corner opens underneath it. Modules answer it with `chromeReserve` on
   * their store; a template is data and has no store, so it declares the box here and the host folds
   * it into the same sum.
   *
   * Report the height it has when **collapsed**, exactly as a module must. Chrome that grows as
   * somebody opens a disclosure would otherwise shove a floating panel down the screen mid-read.
   *
   * Structurally the same shape as `ChromeReserve` in `@we/module-shared`, restated rather than
   * imported: schema types are the layer modules point *at*, so naming a module type here would be
   * an edge pointing the wrong way.
   */
  chromeReserve?: { top?: number; bottom?: number; width?: number };
  /**
   * For a `space` template: it fills the window and scrolls inside its own panes, so the page around
   * it never scrolls. The host then keeps no room for a scrollbar at the page's edge, which it holds
   * for a template that grows past the window so the page does not shift sideways as it does. Left
   * out, that room is kept.
   */
  scrollsWithin?: boolean;
  /**
   * For a `space` template that draws the call itself (its panels show the transcript, the controls
   * and the suggestions): starting or joining a call names it in the address (`call`) and stays on
   * the template's screen, rather than going to the call module's own page, and the call module's
   * floating stage is not drawn. Left out, a call goes to its page and floats a stage elsewhere.
   */
  callsInPlace?: boolean;
  /**
   * For an `'app'`: how much of each edge its own chrome holds — the sidebar's band, the rail's, a top
   * bar's — in pixels, at the chrome's collapsed size. Panels dock against these bands and the content
   * clears them, so an app that has no sidebar loses the band and one with a top bar gains one.
   *
   * Declared, as `chromeReserve` is, so chrome that grows as somebody opens it does not shove every
   * docked panel across the screen. A band left out is empty; an app declaring no frame keeps WE's
   * own furniture. Ignored on a space template or a view.
   *
   * `narrow` is the frame below the `sm` breakpoint (`layoutStore.narrowWindow`), where a phone has no
   * width to give a sidebar: an app whose sidebar becomes a bar across the top there declares that
   * band, `{ top: 56 }`. Left out, the frame is the same at every width.
   *
   * `open` is the frame while somebody has pinned the app's rail open (`layoutStore.railOpen`) on a
   * window wider than that: a sidebar opened on purpose takes its room, and the page and the panels
   * docked beside it move over, rather than the sidebar covering them. Merged over the frame, so it
   * names only the bands that change, `{ left: 240 }`. Never applied below the breakpoint, where the
   * rail opens over the page instead.
   */
  frame?: {
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
    narrow?: { left?: number; right?: number; top?: number; bottom?: number };
    open?: { left?: number; right?: number; top?: number; bottom?: number };
  };
  /**
   * For an `'app'`: how a panel pushing the content aside at each window edge is framed, when the
   * panel declares no frame of its own — `'flush'` makes that edge's lanes part of the app around
   * them, as a sidebar is, rather than a stack of windows. An edge left out frames its panels as
   * windows. See {@link PanelFrame}. Ignored on a space template or a view.
   */
  edges?: Partial<Record<'left' | 'right' | 'top' | 'bottom', { frame?: PanelFrame }>>;
  /**
   * For an `'app'`: the module settings it ships with, `{ [module]: { [key]: value } }`, the shape a
   * seed's `settings` has. While this is the app in use they are read as part of the deployment's
   * level, over what the seed says, so an app that has not taken on a module's newer behaviour (cursors
   * on arrival, say) keeps the earlier one in whichever deployment builds it in. Only settings a module
   * lets the deployment decide are honoured. Ignored on a space template or a view.
   */
  settings?: Record<string, Record<string, unknown>>;
  /**
   * For an `'app'`: whether it offers the space's assistant. `false` keeps the assistant closed while
   * this is the app in use, even over a new space. Absent means it follows the deployment (the seed's
   * `host.ui.assistant`). Ignored on a space template or a view.
   */
  offersAssistant?: boolean;
  /**
   * For an `'app'`: whether it has Activity — the answers, mentions and event answers waiting for the
   * person across every space they are in (`weApp.activity`). Only `true` turns it on: finding them means
   * the host watches every space, so an app that says nothing costs none of them anything. Ignored on
   * a space template or a view.
   */
  offersActivity?: boolean;
  /**
   * For an `'app'`: whether it has Messages, conversations with people outside any space
   * (`weApp.messages`). Only `true` turns it on, and only where the backend has a letterbox to carry
   * them. Ignored on a space template or a view.
   */
  offersMessages?: boolean;
  /**
   * The panels this interface has, and where each one starts. See {@link TemplatePanel}.
   *
   * A **suggestion**, resolved live and never written — the same rung `themeId` occupies. A drag
   * beats it and is remembered per panel; the panel's own menu offers the way back. So switching
   * template or view is non-destructive, and an author improving a layout is not overruled by a
   * stray drag somebody made once.
   */
  panels?: TemplatePanel[];
  /**
   * What this interface depends on that a deployment might not have.
   *
   * `modules` names the feature modules whose stores or parts this template reaches —
   * `modules.call.*` in an expression, a `$part` of theirs, a `meta.panels` entry placing one. The
   * host cannot derive that: it can walk the component types a schema mounts, and it does, but an
   * expression naming a module store and a part naming a module are invisible to that walk. So a
   * template that leans on one says so, and a deployment omitting the module sees the reason instead
   * of a blank panel. Reported through `spaceStore.missingModules`, and checked by the validator
   * against the deployment's module list. Once `requires` is written, every module the template names
   * must be in `modules` or `optionalModules` — the validator errs on one in neither — and an install
   * refuses a template whose `modules` names a module the deployment does not have.
   *
   * `optionalModules` names the modules it uses where they are present and does without where they
   * are not (Cards' Flux conversation list). Listing one satisfies the validator and nothing more: it
   * never refuses an install, never counts towards `missingModules`, and never stops a person turning
   * the module off. Only `modules` does those, so a module belongs there only when the template cannot
   * work without it.
   *
   * `contracts` names the host contracts it reaches, by id (`navigation`, `view-state`, and WE's own
   * `we://app/<area>`), so a host knows before drawing whether it provides them: a template that lists
   * only neutral contracts runs on any host providing them and its modules, and one that lists a WE app
   * contract needs WE. The validator errs on a contract namespace the template names but does not
   * list. Absent, the template is written for WE's host.
   *
   * `optionalContracts` names, by id, the contracts it uses where a host provides them and does
   * without elsewhere (a shared view's button that opens the host's space settings, from `shell`).
   * Reading such a contract's namespace whole, `{ $: 'shell' }`, is true where the host provides it
   * and no value where it does not, so the template gates those parts on it. Listing one satisfies
   * the validator as `contracts` does, and a host need not provide it to draw the template.
   *
   * `functions` names the function catalogs it calls (`calendar`, `reactions`), by id. A catalog id
   * is written here and nowhere else: a function is called by its own name. Wherever `contracts` or
   * `functions` is written, the validator errs on a catalog called and not listed and on an id that
   * is not a catalog; `functions` alone does not declare the template portable.
   *
   * `recordTypes`, `workflows` and `operations` are alias lists: the name the body uses, to the IRI it
   * means. Once `requires` is written they list every record type, workflow and operation the body
   * names, whoever provides it — the space, another bundle, the template's own bundle or WE — so a view
   * that leaves its bundle still says what it needs. The bundle or the host satisfies an entry; none is
   * exempt. Tools fill them from the body (`withRequiredNames`), and a name the body uses that a list
   * lacks is an error (`unlistedNames`). An install refuses a template whose entries neither the bundle
   * nor the host provides, and setting up a space refuses one naming a type the space cannot hold
   * (`requiredRecordTypeProblems`). A name computed at run time is generic over the space's types and
   * needs no entry.
   */
  requires?: {
    contracts?: VersionedIds;
    optionalContracts?: VersionedIds;
    functions?: VersionedIds;
    modules?: VersionedIds;
    optionalModules?: VersionedIds;
    /** Host parts it places (`host.sidebar`), at a range of their requirement's version (`HOST_PARTS`). */
    parts?: VersionedIds;
    /** Host parts it places where the host has them and does without elsewhere. */
    optionalParts?: VersionedIds;
    /** Element catalogs it draws from (`core`, an extension's id), at a range of their versions. */
    catalogs?: VersionedIds;
    /** Record type name in the body → its class IRI (`{ "Sighting": "https://birds.example/#Sighting" }`). */
    recordTypes?: Record<string, string>;
    /** Workflow name in the body → its IRI. */
    workflows?: Record<string, string>;
    /** Operation path in the body (`<namespace>.<name>`) → its IRI. */
    operations?: Record<string, string>;
  };
  stores?: string[] | StoreDeclaration;
  components?: string[];
};
/**
 * One versioned key of `meta.requires`. Format 2 writes a map of id to a version range (`"^0.5"`), or
 * to `{ version, depth }` for a contract met at certain depths; format 1 wrote a list of ids, read as
 * any version. Read either through `normalizeRequires`.
 */
export type VersionedIds =
  string[] | Record<string, string | { version: string; depth?: ('whole' | 'steps' | 'redraw')[] }>;

export type TemplateSchema = SchemaNode & {
  id?: string;
  author?: string;
  templateVersion?: number;
  /**
   * The template format this is written in — `TEMPLATE_SCHEMA_VERSION` for anything written now.
   * Checked before anything else when a template is read, and supplied as 1 for one stored without
   * it. See `templateFormat.ts`.
   */
  schemaVersion: number;
  meta: TemplateMeta;
  _fromSpace?: boolean;
  /**
   * Read into the person's library from outside it — the marketplace — rather than made here or
   * brought by a bundle they installed. Set by the library from the record's `origin` each time it
   * reads one, and taken away from every other: never what the template's own JSON says. A template
   * that has it is drawn at the space tier wherever it is drawn, an app included, and its `source` is
   * dropped as it is read.
   */
  _fromStranger?: boolean;
  /**
   * The bundle this template came from: its id, the version installed, and the piece's own id in
   * it. Absent for a template somebody made here. Written by every install so a later version of
   * the same bundle can be recognised as an update to these templates, not a second copy of them.
   */
  source?: TemplateSource;
};

/** Where a template came from, when it came in a bundle. See {@link TemplateSchema.source}. */
export interface TemplateSource {
  bundle: string;
  version: string;
  piece: string;
  /**
   * The bundle's content hash, as its install checked it: with `key`, the install lock this piece
   * carries wherever it is copied, so a space holding it records what it installed. See
   * `docs/spec/template/authorship.md`, "The install lock".
   */
  hash?: string;
  /** The key the bundle was signed by, for a signed one. */
  key?: string;
}
export type RouteSchema = SchemaNode & { path: string; redirect?: string; keepAlive?: boolean };

/**
 * A single animation effect.
 * - 'fade'  — animates opacity only
 * - 'slide' — animates transform only (use alongside 'fade' for a combined slide+fade)
 * - 'scale' — animates transform (scale) only
 * - 'reveal' — animates the element open to the size its content actually wants, and closed
 *   again. The size axis the other three deliberately lack: fade and slide/scale move paint,
 *   this one moves the box. Use it for anything that opens in place — a disclosure, an
 *   accordion, a sidebar label appearing as the rail expands.
 * - 'pulse' — a persistent looping CSS `@keyframes` animation (not a one-shot enter/exit
 *   transition like the others — fade/slide/scale interpolate between two static states,
 *   which a CSS `transition` already does natively; a loop needs real keyframes, defined
 *   in the DS interop stylesheet). Starts once entered, stops on exit. `direction`/
 *   `distance` don't apply.
 */
/** The transition effects, in the core catalog (`catalog/core.json`, `transitions`). */
export const TRANSITION_TYPES = ['fade', 'slide', 'scale', 'reveal', 'pulse'] as const;
/** The directions a `slide` takes. */
export const TRANSITION_DIRECTIONS = ['left', 'right', 'up', 'down'] as const;
/** The axes a `reveal` opens along. */
export const TRANSITION_AXES = ['block', 'inline'] as const;

export type TransitionEffect = {
  type: (typeof TRANSITION_TYPES)[number];
  duration?: number; // Milliseconds (default: 300; pulse default: 1200)
  easing?: string; // CSS easing function (default: 'ease'; pulse default: 'ease-in-out')
  delay?: number; // Milliseconds (default: 0)
  // slide / scale options
  direction?: (typeof TRANSITION_DIRECTIONS)[number]; // Slide direction (default: 'up')
  distance?: string; // Slide/scale distance (default: '40px' for slide, '0.95' for scale)
  // reveal options
  /**
   * Which way the element opens. 'block' (default) is vertical — the accordion case.
   * 'inline' is horizontal, for a label appearing beside an icon.
   */
  axis?: (typeof TRANSITION_AXES)[number];
};

/**
 * One or more animation effects composed together.
 * Each effect independently controls its own CSS property and timing.
 *
 * Scroll triggers (scrollReveal / scrollLeave) are $animate node-level props,
 * not part of the transition config.
 *
 * @example Single effect
 * enterTransition: { type: 'fade', duration: 400 }
 *
 * @example Composed effects with independent timing
 * enterTransition: [
 *   { type: 'fade', duration: 400, easing: 'ease' },
 *   { type: 'slide', direction: 'left', distance: '60px', duration: 700, easing: 'ease-out' },
 * ]
 */
export type TransitionConfig = TransitionEffect | TransitionEffect[];

/**
 * Parametric theme overrides — the vocabulary lives in `@we/themes` (its owner: the keys map onto
 * design-system CSS custom properties). Re-exported here because schema nodes carry a `theme`.
 */
export type { ThemeOverrides, ThemeRole } from '@we/themes/presets';
import type { ThemeOverrides } from '@we/themes/presets';

export type SchemaNode = {
  id?: string; // The node's permanent identity — minted when it is made, derived for a built-in. See `nodeIdentity.ts`
  /**
   * What names this node among its siblings, set by whoever wrote it — `field({ name })` keys its
   * field by the name. Only a built-in's derived ids read it: with a key, a node's id follows the
   * node when its siblings are reordered, rather than following its position.
   */
  key?: string;
  type?: string; // Used to look up the node's component in the registry (if not included, children rendered in a fragment)
  props?: Record<string, SchemaProp>; // Props to pass to the component
  slots?: Record<string, SchemaNode>; // Named slots for components that support them
  slot?: string; // The name of the slot this node should be rendered into
  routes?: RouteSchema[]; // Routes for routing components
  /** Child nodes, text, and expressions drawn as their value. No other token: a child has no event and no owner for a query. */
  children?: (SchemaNode | string | ExpressionToken)[];
  /**
   * Scoped theme overrides — applied as CSS custom properties on a display:contents wrapper. Written
   * out, or an expression answering a theme's parameters (`{ $: 'theme.overrides' }`), so a row can
   * be drawn in the theme it shows; one answering nothing draws the subtree in the theme around it.
   */
  theme?: ThemeOverrides | ExpressionToken;
  styles?: Record<string, string | number>; // Raw CSS escape hatch — applied as inline styles on the node wrapper element
  $localState?: Record<string, LocalStateField>; // Scoped local state — creates signals on mount, discarded on unmount
  $queries?: Record<string, QueryStateField>; // Hoisted reactive query subscriptions — results injected into $local, shared across entire subtree
  /** Ask before navigating away while `when` is truthy — a half-typed form, say. See `LeaveGuard`. */
  leaveGuard?: LeaveGuard;
  /**
   * Shapes this template uses more than once, each stored once and referenced by a `$ref` node.
   *
   * Root only — a definition is a property of the document, not of a position in it. The entries
   * are ordinary nodes, so what will render is still entirely inside the template and nothing has
   * to be fetched to read it; see `definitions.ts` for why that property is the point.
   */
  $defs?: Record<string, SchemaNode>;
  /**
   * The definition this shape was copied out of, when one use of a shared shape was given its own.
   *
   * Recorded so the split stays answerable: without it, a shape that diverged is indistinguishable
   * from one that was always separate, and "put these back the way they were" has nothing to work
   * from. Nothing is kept in step automatically — a fork that diverges while its source also
   * changes is two-way drift, which has no honest automatic answer.
   */
  forkedFrom?: string;
  /**
   * On the top node of each level of a module's part that was copied into the template: the
   * placement it replaced and a fingerprint of it as copied — what giving it back restores, and how
   * the editor tells whether it has been changed since. See `forkPrint.ts`.
   */
  forkedPart?: import('./forkPrint').PartFork;
};

// Types that need to be passed a framework specific NodeType (e.g. JSX.Element for Solid, React.ReactNode for React)
export type ComponentRegistry<NodeType = unknown> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: (props: any) => NodeType;
};

export type RenderProps<NodeType = unknown> = {
  node: SchemaNode | null;
  /**
   * The injected stores bag. Typed as the declared contract rather than `Record<string, unknown>`
   * so the bindings the renderer depends on are checked at the boundary: with a bare index
   * signature every read came back `unknown`, a truthiness guard narrowed that to `{}`, and each
   * call site had to re-assert the shape by hand — which meant the contract was documentation
   * nothing enforced, and could drift from what the renderer actually read.
   */
  stores: RendererStores;
  registry: ComponentRegistry<NodeType>;
  context?: Record<string, unknown>;
  children?: NodeType;
};

export type RendererOutput<NodeType = unknown> = NodeType | null;

// --- Token Types ---
// The tokens a schema writes besides nodes: one expression, the handler verbs, and a query.

/**
 * `{ $: '…' }` — an expression over the value layer. See `expressions/index.ts`. Every computed
 * value is one of these; a plain string is text.
 */
export type ExpressionToken = { $: string };
export type InvokeToken = {
  $invoke: string;
  args?: unknown[];
  /** When the action is done; `result` is what it answered. */
  onSuccess?: unknown[];
  /** When it is pending (asked and recorded, happening later); `result` is the outcome, with `why`. */
  onPending?: unknown[];
  /** When it is refused (nothing happened); `result` is the outcome, with `why` and `message`. */
  onRefused?: unknown[];
  /** After any of the three; `result` is the outcome. */
  onFinally?: unknown[];
};
/**
 * The conditional between handlers: `condition` is an expression, `then`/`else` a handler or a
 * list of them. The only `$if` token — a conditional value is a ternary, a conditional subtree the
 * node-level `{ type: '$if' }`.
 */
export type IfToken = { $if: { condition: unknown; then?: unknown; else?: unknown } };
export type QueryToken = {
  $query: {
    /**
     * The entity to query (neutral) — a name, or an expression that answers with one.
     *
     * The expression form is what lets a template list records of a type it was not written for:
     * `entity: { $: 'target' }` inside an `$each` over a store's list of model names renders a
     * group per model, and a model a community defines this afternoon joins the list with no
     * template change. Resolved against the same stores and row bindings as `where` and `order`,
     * and treated as "not yet" until it answers with a name.
     *
     * Prefer a literal wherever the type IS known: the validator can say nothing about a name it
     * only sees at runtime, and a typo in an expression fails as a silently empty list.
     *
     * A **list** — literal, or an expression answering with one — asks the same question of every
     * entity in it and answers with one list: each row tagged with the entity it came from under
     * `__subjectClass`, a record two entities share listed once, and `order` and `limit` applied to
     * the whole. An empty list is an answer (loaded, no rows), not a wait. `offset` is refused.
     * See `combineEntityRows` in `@we/backend-shared`.
     */
    entity: string | string[] | Record<string, unknown>;
    where?: Record<string, unknown>;
    order?: Record<string, unknown>;
    /**
     * A literal, or a token resolving to one — `{ $local: 'pageSize' }` is how a "load more"
     * button works, since raising the local re-runs the query with a bigger window. Params are
     * deep-resolved before the query is built, so a token here has always worked at runtime.
     */
    limit?: number | Record<string, unknown>;
    offset?: number | Record<string, unknown>;
    include?: Record<string, unknown>;
    /**
     * The fields a row carries — properties, and relations as their target ids. `id` always comes.
     *
     * Omitted, a row carries everything, relation id lists included: a container's `children` is the
     * id of everything in it, so a list of thirty calls showing a title each carried every utterance
     * id of every call. Name what the rows render. A field left out reads as absent.
     */
    select?: string[];
    /**
     * Neutral drill-down: fetch this entity's instances anchored to `anchorId` via the anchor entity's
     * `via` relation. The adapter resolves `via` to a backend handle (AD4M: → the relation's predicate).
     */
    scope?: {
      via: string;
      /**
       * The anchor, or several of them. A list asks the same question of every anchor in one query,
       * which is how a level of a tree stays one round trip and one subscription rather than one of
       * each per parent. An expression answering with a list works — `local.replies.map(r, r.id)`.
       */
      anchorId: string | number | Array<string | number> | Record<string, unknown>;
      /**
       * The anchor's kind. An expression resolving to one works, as `anchorId` does, for a part drawn
       * for whichever record is chosen.
       */
      anchor?: string | Record<string, unknown>;
      /**
       * Follow `via` all the way down rather than one step. The result is flat: it says which rows
       * are under the anchor, never where, so include the inverse relation to rebuild a tree.
       */
      transitive?: boolean;
      /** `'in'` searches among what points *at* the anchor, rather than what it points at. */
      direction?: 'out' | 'in';
      /** At most this many per anchor — "the top five replies under each of these". Pair with `order`. */
      limitPerAnchor?: number;
      /**
       * Walk `via` depth by depth, keeping this many per anchor at each — `[10, 5, 3]`.
       *
       * One question for a whole tree: the backend walks it and answers once, so the rows arrive
       * together rather than a level at a time. Flat and breadth-first, so include the inverse
       * relation to rebuild the shape.
       */
      levels?: Array<number | Record<string, unknown>>;
    };
    /**
     * Follow the answer as it changes. Defaults to true; `false` fetches once.
     *
     * An **expression** is allowed here, and it is what lets a surface be live only while its
     * subject is. A call's transcript is the case: while somebody is in the call it has to follow
     * every utterance, and once the call is over the record is settled — so
     * `{ $: 'modules.transcribe.callOnScreenLive' }` reads a past transcript with no subscription
     * registered at all, where before it held one open over the whole thing for as long as it was
     * on screen. Reading is the commonest thing anybody does to a long transcript, so this is
     * where most of the cost of one was.
     *
     * Changing it re-asks the query, which is what tears the subscription down when a call ends.
     */
    subscribe?: SchemaProp;
    /**
     * Store path to the dataset handle (e.g. '$currentDataset', 'testStore.dataset'). A path to a
     * list of datasets (`weApp.spaces.orderedDatasets`, every space the person is in) asks each the
     * same question and answers with one list, ordered and limited as a whole, every row carrying the
     * id of the dataset it came from as `$dataset`. A dataset that does not hold the record type
     * answers with no rows.
     */
    dataset?: string;
    /**
     * Run only while this expression is truthy. Until then the result is empty and `<name>Status`
     * reads `loading` — the query has not been asked, rather than asked and answered with nothing.
     *
     * For a query whose shape depends on another's answer. A board's pool narrows to whatever the
     * board record says it gathers; without this the pool ran once unanchored, drew the whole space,
     * and re-ran narrowed a frame later — a flash of everybody's work on the way to one call's. An
     * unresolved operand in `where` or `scope` is pruned, and pruning means "do not narrow", which
     * is the right reading for an optional filter and the wrong one for a scope that is *about to*
     * exist. `when: { $: 'local.board' }` says wait instead.
     */
    when?: Record<string, unknown>;
  };
};

export type LocalStateField = {
  /**
   * 'array' is a set of values rather than a shape — the type `$toggleLocalIn` writes and `$in`
   * reads. It exists because `$localState` field names are static, so per-row state (which rows
   * are expanded, which are selected) cannot be a boolean per row when the rows come from data.
   * Holding the ids instead moves the varying part into the value, where an expression can reach it.
   */
  type: 'string' | 'boolean' | 'number' | 'file' | 'function' | 'object' | 'array';
  /** Literal seed value, or any schema expression token (e.g. { $store: '...' }) evaluated once at mount. */
  initial: string | boolean | number | null | Record<string, unknown> | unknown[];
  validate?: ValidationRule[];
  /**
   * Persist this field on the device (localStorage) under the given key, so it survives a
   * reload. For *preferences* — display density, collapsed rails — things a shared link should
   * NOT impose on its recipient. The key is explicit and global to the deployment
   * (`'cards.displayMode'`), so two views naming the same key deliberately share the setting;
   * pick namespaced names. The host scopes it to the signed-in agent: it is stored as
   * `we-local:<did>:<key>` (`localPersistScope`), so two accounts on one device keep their own. The stored value wins over `initial` on mount; `$resetLocal` clears
   * it. Ignored for 'file' and 'function' fields, which have no JSON form.
   */
  persist?: string;
  /**
   * Mirror this field into a URL query parameter, so the view is shareable and survives a
   * reload as part of the address. For *view state* — selected content type, sort, filters:
   * what a link's recipient should see exactly as the sender does. A string names the param;
   * the object form adds `push: true` for changes that deserve a Back entry (content-type
   * switches; leave sort/filter changes on the default replace). Precedence on mount:
   * URL param > persisted value > `initial`; setting the field back to its initial removes
   * the param, keeping URLs clean. Requires the host to bind `$routeParams` (the app shell
   * does); degrades to plain local state elsewhere. See
   * docs/architecture/routing-and-view-state.md for which state belongs where.
   */
  syncParam?: string | { name: string; push?: boolean };
};

/**
 * The host's URL-query-parameter binding, injected into the stores bag as `$routeParams`.
 * What lets `$localState`'s `syncParam` read and write the URL without the renderer knowing
 * which router the host runs.
 */
export interface RouteParamsBinding {
  get(name: string): string | undefined;
  set(name: string, value: string | null, options?: { push?: boolean }): void;
  /**
   * Where the host is — its own address's path, and how many of its segments the template is
   * mounted under — for the renderer to resolve a link from while `navigation.currentPath` is still
   * empty, before the host's router has told the navigation contract the address. Optional: a host
   * without one resolves such a link from `/`.
   */
  address?(): { path: string; root: number };
}

/**
 * A node's `leaveGuard`: while `when` is truthy, the host asks before the person navigates away. See
 * docs/spec/template/routing.md, "Leaving with unsaved work".
 */
export interface LeaveGuard {
  /** An expression in the node's scope — it may read the node's own locals. Truthy: there is work to lose. */
  when: SchemaProp;
  /** What the host's question says is at stake. The host words it itself when this is absent. */
  message?: string;
}

/** One mounted guard, as the renderer hands it to the host: whether it holds now, and what it says. */
export interface HeldLeaveGuard {
  active: () => boolean;
  message?: string;
}

/**
 * The host's leave-guard binding, injected into the stores bag as `$leaveGuards`. The renderer holds
 * a guard for each mounted node with a `leaveGuard` and lets it go when the node unmounts; the host
 * asks, before a navigation, whether any it holds is active. A host without it asks nothing.
 */
export interface LeaveGuardsBinding {
  /** Hold `guard` until the returned release is called. A function property: hosts lend it on its own. */
  hold: (guard: HeldLeaveGuard) => () => void;
}

/** A single entry in $queries — a reactive subscription hoisted to the node root. */
export type QueryStateField = QueryToken['$query'];

// --- Validation Rule Types ---

export type RequiredRule = { rule: 'required'; message?: string };
export type MinLengthRule = { rule: 'minLength'; value: number; message?: string };
export type MaxLengthRule = { rule: 'maxLength'; value: number; message?: string };
export type MinRule = { rule: 'min'; value: number; message?: string };
export type MaxRule = { rule: 'max'; value: number; message?: string };
export type PatternRule = { rule: 'pattern'; value: string; message?: string };
export type MatchRule = { rule: 'match'; field: string; message?: string };

export type ValidationRule = RequiredRule | MinLengthRule | MaxLengthRule | MinRule | MaxRule | PatternRule | MatchRule;

/** Write local state: `value` is a literal or an expression evaluated when the handler fires. */
export type SetLocalToken =
  { $setLocal: string; value: unknown } | { $setLocal: string; merge: Record<string, unknown> };
export type TouchToken = { $touch: string };
/** Reset the nearest enclosing `$localState` scope. `'$scope'` is the only value this format defines. */
/** `'$scope'` resets every field of the enclosing scope; a field name resets that one field. */
export type ResetLocalToken = { $resetLocal: '$scope' | (string & {}) };
export type ToggleLocalToken = { $toggleLocal: string };
/** Add/remove one value in an array-typed field — per-row state whose rows come from data. */
export type ToggleLocalInToken = { $toggleLocalIn: string; value: unknown };
export type CallLocalToken = {
  $callLocal: string;
  /** What to call it with, each evaluated as the handler fires; absent, the handler's own arguments. */
  args?: SchemaProp[];
};

/** Descriptor returned by the shared resolver — pure data, no framework effects */
export type QueryDescriptor = {
  /**
   * The entity to query, as authored: a name, a list of names, or an expression that answers with
   * either.
   *
   * `unknown` rather than `string` because this resolver is pure and an expression can only be
   * evaluated against stores and a row's bindings, which the framework layer holds. Every other
   * part of a query — `where`, `order`, `limit`, `include` — already resolves that way; `entity`
   * was the one field a template had to know at authoring time, and that is what stopped a feed
   * listing records of a type its author had never heard of.
   *
   * A consumer must resolve it and treat an empty answer as "not yet", the way an unresolved
   * `where` condition is dropped rather than shipped with a hole in it.
   */
  entity: unknown;
  params: Record<string, unknown>;
  /**
   * As authored: `true`/`false`, or an expression the framework layer resolves — see
   * `QueryToken.subscribe`. `unknown` for the same reason `entity` is: this resolver is pure, and
   * only the framework layer holds the stores an expression is evaluated against.
   */
  subscribe: unknown;
  dataset?: string;
  include?: Record<string, boolean | Record<string, unknown>>;
  /** The query runs only while this resolves truthy — see `QueryToken.when`. Kept out of `params`. */
  when?: unknown;
};

/** Union of every token a schema writes in a value or handler position. */
export type OperatorToken =
  | ExpressionToken
  | InvokeToken
  | IfToken
  | QueryToken
  | SetLocalToken
  | TouchToken
  | ResetLocalToken
  | ToggleLocalToken
  | ToggleLocalInToken
  | CallLocalToken;
