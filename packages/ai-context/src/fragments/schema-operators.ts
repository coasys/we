/**
 * Schema operators fragment — documents schema structure, the expression layer, the handler and
 * query tokens, local state, and block-level dynamic structures ($each, $if, $query).
 *
 * Hand-maintained, except the function library, which is generated from the registry so the
 * documented set and the callable set are one list.
 */
import type { CatalogFunction, FunctionCatalog } from '@we/schema-shared';

/** What the reference needs of a library function — `FunctionSpec` less its implementation. */
export interface FunctionDoc {
  name: string;
  category: string;
  params: readonly string[];
  doc: string;
  example: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  list: 'Lists',
  text: 'Text',
  number: 'Numbers',
  object: 'Objects',
  form: 'Form state',
  display: 'Display',
};

/** A catalog function as one line of the reference: its call, what it does, its options, an example. */
export function formatCatalogFunction(fn: CatalogFunction): string {
  const options = fn.options
    .map((option) => `${option.name}${option.optional ? '?' : ''} (${option.type}) — ${option.doc.replace(/\.$/, '')}`)
    .join('; ');
  return `${fn.name}(options) — ${fn.doc} Answers ${fn.answers}. Options: ${options}  e.g. ${fn.example}`;
}

/**
 * The function library as the reference lists it, then the function catalogs.
 *
 * Grouped by category, one line each with the signature, the sentence and an example. The catalogs
 * come last under their own heading so a reader knows which names are the language's and which a
 * host lends — a template calling one is portable only to a host providing that catalog, which is
 * what `requires.functions` says.
 */
export function formatFunctionLibrary(library: FunctionDoc[], catalogs: readonly FunctionCatalog[]): string {
  const lines: string[] = [];
  for (const category of Object.keys(CATEGORY_LABELS)) {
    const entries = library.filter((fn) => fn.category === category);
    if (!entries.length) continue;
    lines.push(`  ${CATEGORY_LABELS[category]}:`);
    for (const fn of entries) {
      lines.push(`    ${fn.name}(${fn.params.join(', ')}) — ${fn.doc}  e.g. ${fn.example}`);
    }
  }
  lines.push(
    '  Host functions, in catalogs. A catalog id appears only in meta.requires.functions and is never',
    '  written in an expression: every function is called by its own name, calendarMonth(…), never',
    '  calendar.calendarMonth(…). A template that writes requires lists every catalog it calls there.',
  );
  for (const catalog of catalogs) {
    lines.push(`  Catalog ${catalog.id}, version ${catalog.version} — ${catalog.description}`);
    for (const fn of catalog.functions) lines.push(`    ${formatCatalogFunction(fn)}`);
  }
  return lines.join('\n');
}

export function schemaOperators(library: FunctionDoc[], catalogs: readonly FunctionCatalog[]): string {
  const FUNCTIONS = formatFunctionLibrary(library, catalogs);
  return `
## Schema Structure

A schema is a tree of nodes. Each node can have:
- type: The component to render (string, e.g. "we-button", "Column")
- props: An object of props for the component
- children: An array of child nodes, strings for text, or expressions like { "$": "post.title" } (rendered as text).
- slots: Named slots for advanced composition (optional)
- Node props: a component prop the Component Registry types as JSX.Element (FlipCard's front and back,
  GraphView's emptyAction) takes a NODE. Write { "props": { "front": { "type": "Card", … } } } and the
  node is drawn, reading the same locals and names as the component around it. Any other prop holding
  a node-shaped value is data, handed to the component as it is.
- slot: The name of the slot this node should be rendered into (optional)
- routes: For routing components, an array of nestable route objects (optional)
- $localState / $queries: ephemeral state and hoisted subscriptions declared on the node (optional; see Dynamic Logic)
- theme: draws the node's subtree in another theme — a theme's parameter object (what a theme's
  \`overrides\` hold), or an expression answering one: { "theme": { "$": "theme.overrides" } } on a
  card inside an $each over themes draws each card in the theme it shows. An expression answering
  nothing draws the subtree in the theme around it.
- styles: Raw CSS escape hatch — Record<string, string | number> applied as inline styles on a **wrapper div** that surrounds the component. Use only for CSS that must live on a wrapper: filter, clip-path, backdrop-filter, mix-blend-mode. When present the wrapper participates in layout (no display:contents), so CSS effects apply correctly. **Important:** this is NOT the same as props.styles. If you want to apply custom CSS to a Column, Row, or Grid's own element (e.g. a background image), put it in props.styles instead — node-level styles go on a wrapper div around the component and will be hidden behind the component's own background.

The ROOT node carries two more, and both are required:

- schemaVersion: 2 — the template format it is written in. A host refuses a format newer than it
  reads, before anything else, rather than rendering part of it. Write 2.

- meta: { name, description, icon } — what the template is called and how it is listed. Optional
  keys: role: 'view' for a view rather than a space template (absent means a space template; 'page' is an app's own
  page, which only a bundle brings and which opens with shell.openView), themeId for a theme the
  template was designed with, panels for the surfaces the interface has (see Panels), and
  chromeReserve for a band the space template pins over the content. A root node without meta is refused.

- meta.messages and meta.language: a template's own words in more than one language. messages maps a
  language tag to a table of key to message ({ "en": { "opening": "Opening…" }, "cy": { "opening":
  "Yn agor…" } }); a message is text with {name} placeholders, or plural forms ({ "one": "{count} entry",
  "other": "{count} entries" }, other required). Draw one with t({ key: 'opening', args: { name: … } })
  from the messages catalog (list it in meta.requires.functions). The host picks the viewer's language,
  falling back to meta.language. Write text inline unless the template is meant to be read in more
  than one language.

- meta.requires: { contracts?, optionalContracts?, functions?, modules?, optionalModules?, parts?, optionalParts?,
  catalogs?, recordTypes?, workflows?, operations? } — what the template needs of a host. Each of the first eight
  is a map of id to the version range it works with: { "contracts": { "navigation": "^0.5" }, "modules":
  { "call": "*" } }, "^0.5" meaning 0.5.x (a 0.x minor may break), "^1" any 1.x, "*" any. A host compares
  each with what it provides before drawing and refuses the template, saying which, where one is missing
  or outside its range. parts lists the host parts it places ({ "host.sidebar": "^1" }). Every module it names (modules.<id>.…, a module's $part, a panel placing one, a call of a
  function it lends, such as pollsTally(…)) goes in one of the two
  module lists; once requires is written, a module in neither is an error. modules is for what it
  cannot work without: installing it where one is absent is refused, and that module cannot be
  turned off while the template is on screen. optionalModules is for a module it uses where present
  and does without elsewhere (gate that part on a bare { "$": "modules.<id>" }): it never refuses an
  install or keeps the module on.
  catalogs lists the element catalogs it draws from: { "core": "^1" } (every we- element and component)
  whenever contracts or functions is written, and another custom element's prefix beside it (sl for
  sl-button). A host with an older core catalog refuses it; a deprecated element or prop warns.
  contracts lists, by id, the host contracts whose members it names: the neutral ones (navigation,
  view-state, layout, presence, identity, space-settings, appearance, vocabulary, record-types,
  workflows, history, session, shell) and WE's own, written weApp.<area>.<member> and listed as
  we://app/<area> ("we://app/session": "^0.1"). Once contracts is written, a contract it names and
  lists in neither contracts nor optionalContracts is an error. Listing only neutral contracts means
  it runs on any host with them and its modules; listing a we://app/… contract means it needs WE, so
  reach for a neutral member, a $query, record.* or an op first. No template names a store
  (spaceStore.…, recordStore.…). A module listed in modules must be one the deployment ships, and a
  modules.<id>.<member> must be one the module makes public.
  optionalContracts is for a contract it uses where a host provides it and does without elsewhere —
  shell, which only a host drawing app chrome provides, is the usual one. A contract's namespace read
  whole is true where the host provides it and no value where it does not, so gate those parts on it:
  { "type": "$if", "props": { "condition": { "$": "shell" }, "then": <the button opening shell.openSpaceSettings> } }.
  contracts: {} is a template that needs only records, $query and ops. functions lists, by id, the
  function catalogs it calls (calendar, reactions, …; see "Host functions" below); wherever contracts
  or functions is written, a catalog it calls and does not list is an error. Leave requires out for a
  template written for WE alone.
  recordTypes, workflows and operations list every record type, workflow and operation the template
  names, whoever provides it, name to IRI: WE's own ("TaskBlock": "we://TaskBlock",
  "core.createRecord": "we://operations/createRecord"), a module's ("Poll": "we://module/polls/Poll"),
  the bundle's own ("Sighting": "we://bundle/birds/Sighting", "birds.logSighting":
  "we://bundle/birds/operations/logSighting") and the space's. Nothing is exempt: the bundle or WE
  satisfies an entry, so a view that leaves its bundle still says what it needs. Once requires is
  written, a name the body uses and a list lacks is an error. The editor and these tools fill the lists
  from the body when a template is saved or changed, so write the body and leave the lists to them; a
  name they cannot fill is one only you know the IRI of.

## A route, $views, a view slot or a record's page

- A screen of the space template's own design: a route it writes, { "path": "/board", … }.
- A list of destinations the community picks and orders, such as tabs: { "path": "$views" }.
- One place whose content can be swapped: a $viewSlot (below).
- A page for one record: no route. Write a view with "draws": [{ "subject": "record", "entity": "TaskBlock" }]
  that reads subject.id. The host draws it at the record's own address, and a list opens it there:
  { "$invoke": "navigation.navigate", "args": ["~/record/TaskBlock", { "$": "{ query: { id: task.id } }" }] }
  Do not open it by setting view-<slot> or a parameter of your own: that works only while one slot is
  on screen. A page for one record does not draw the space, so do not say so in draws.

## View slots: parts of a space another view can take

A space template can let a part of itself be swapped for another view — the page for a flow, a
person, the canvas — without anyone forking it. It marks the part as a view slot:

{ "type": "$viewSlot", "props": {
    "id": "flow", "label": "Flow",
    "accepts": { "subject": "record", "entity": "Workflow" },
    "subject": { "$": "{ type: 'record', entity: 'Workflow', id: navigation.params.flow }" },
    "default": { "type": "Column", "children": ["…the template's own flow page…"] } } }

- accepts.entity is the exact name of a record type: one of WE's own, or one the space declares, as Workflow
  is here.
- id: lower-case, stable. A reader's choice is the address parameter view-<id>; the community's
  is set in the space's settings. With neither, the slot draws default.
- default, when it is a node, is itself a view: built into the template, named for the slot's label,
  with the id slot:<id>. Editing it in a space makes the space its own copy and picks it for the
  slot, for every member. Every save of that copy is logged, and the editor's History restores one.
  A slot that accepts any record has no one choice to put a copy in, so its page is not copied.
- accepts: what the slot hands its view — { subject: 'space' }, { subject: 'agent' }, or
  { subject: 'record', entity?, kind? }. Only views that say they draw it are offered.
- subject: an expression answering what the slot shows, ALWAYS with an id: { type: 'space', id },
  { type: 'record', entity, id, kind? } or { type: 'agent', did, id }.
- Put only the content in the slot. A bar or a heading above it stays the template's, whichever view
  is drawn — and that is where the switcher goes (the kit's viewSwitcher(slotId)).
- meta.keepParams: ['view-flow'] names the address parameters the space template keeps across
  navigation inside the space, so no link has to carry them.

A VIEW for a slot (meta.role: 'view') says what it can be handed in meta.draws, a list:
  "meta": { "role": "view", "draws": [{ "subject": "record", "entity": "Workflow" }], … }
It reads what it was handed as subject — { "$": "subject.id" } — and queries anything else it
wants; the subject is a starting point, not a limit. A view that reads the address for what to draw
works only under one space template's addresses, so read subject instead. To make one with the agent
tools, give template_create role: 'view' and draws copied from the slot's accepts
(spaceSettings.viewSlots lists the slots on screen). A draws entry may also name "slot": a slot id, as
  { "subject": "space", "slot": "plan" }, and then only that slot offers the view; without it, every
  slot handing over that subject does.

## Shapes the template says once: $defs and $ref

A template often uses the same shape in several places — a card drawn in two display modes, a
column arrangement that appears per person and per status. The root may carry those shapes in
**$defs**, with a **$ref** node standing at each place one is used:

{
  "type": "Column",
  "meta": { "...": "..." },
  "$defs": { "d1": { "type": "Card", "children": ["…the whole card…"] } },
  "children": [
    { "type": "$ref", "props": { "def": "d1" } },
    { "type": "$ref", "props": { "def": "d1" } }
  ]
}

Those two render exactly what two copies of the card would. The definitions live INSIDE the
template, so everything that will render is still in the document — nothing is fetched, and a
template can be read as the thing it will be.

A $ref whose def is not a key of the root's $defs, or one inside a definition that leads back to that
same definition, is an error: the validator reports it, and the page draws a dashed "Missing shape"
marker in its place (a shape that contains itself is drawn once, with the marker where it closes).

**You will meet these; you rarely need to write them.** Write ordinary nodes. Shapes are hoisted
automatically, so a thing you write out twice becomes one definition without you doing anything.

**Editing one is two different acts, and the difference is which node you patch:**

- Patch a node **inside a definition** and the change shows at EVERY use of that shape. This is
  usually what is wanted — "make the cards wider" is one shape and every card.
- To make a single use differ, send a patch of { "targetId": "<the $ref's id>", "split": true }. That use
  gets a copy of the shape to itself and everything else carries on sharing. The tool result lists
  the copy's nodes by id, so the patch that changes one of them follows in the same turn. **Never
  re-send the shape to do this** — it is thousands of tokens, and a shape retyped from memory loses
  something every time, for a copy the editor is already holding and has just named for you.

The tool result says which happened: a patch that reached a shared shape comes back naming how
many places it changed. If that is not what the request meant, fix it in the same turn.

**Where the words do not decide between the two, ask rather than guess.** "Make the card blue",
said about a card on screen, is as likely to mean that one as all of them, and the two are not
equally easy to undo: changing one of six is a split and a patch, where changing six when one was
meant has already repainted five things somebody did not look at. Say which places are involved —
the count is in the tool result — and let them choose. Guess only where the request names the
scope itself ("all the cards", "this one").

Example node:
{
  "type": "we-button",
  "props": {
    "onClick": { "$invoke": "navigation.navigate", "args": ["~/"] }
  },
  "children": [
    { "type": "we-icon", "props": { "name": "house" } },
    { "type": "we-text", "props": { "fontSize": "600" }, "children": ["Home"] }
  ]
}

## Prop-level Dynamic Logic & Expressions

Two kinds of token go in props: an EXPRESSION, { "$": "…" }, for anything computed (a store read, a
condition, a label, a list), and a HANDLER ($invoke, $setLocal, …) for anything that happens on an
event. A plain string is always text. There are no other value tokens.

Store reference:
{ "$": "namespace.member.path" }
Reads a host contract member (navigation.currentPath, spaceSettings.currentSpace.name), supporting nested paths — reactive, so the prop follows the store.

Invoking an action:
{ "$invoke": "namespace.action", "args": [...] }
Calls a contract action, optionally with arguments (which can themselves be tokens). The token's old
spelling, with "action" where "invoke" is now, is refused by the validator.
The method is called with exactly the "args" written, and with none when there are none — what the element
emitted is never passed on by itself. To pass it, say so: { "$": "event" } is the whole value the handler
received, and { "$": "event.detail" } (or any path into it) a part of it:
{ "onChange": { "$invoke": "spaceSettings.setViewVisible", "args": ["cards", { "$": "event.detail" }] } }
{ "onArrange": { "$invoke": "modules.call.setArrangement", "args": [{ "$": "arg" }] } }
The validator warns about an action that needs arguments called with none.
Every $invoke ends one of three ways, and each has its callback list:
  onSuccess: [...actions]  — done: it happened; { "$": "result" } is what it answered (a new id, a record)
  onPending: [...actions]  — pending: asked and recorded, happening later or not by itself; result is { status, why }
                             (why: approvals — waiting for agreement; unconfirmed — the backend has not said yet; stalled)
  onRefused: [...actions]  — refused: nothing happened; result is { status, why, message }, message said for the person
                             (why: not-permitted — the space's rules; declined — the person said no to a confirmation;
                             no-gesture — nobody asked; failed — it broke; or an operation's own reason such as recordExists)
  onFinally: [...actions]  — after any of them; result is the outcome { status, why?, value? }
A why the template does not know is handled by its status. A workflow move waiting for agreement ends pending,
so a card placed in onSuccess is placed only once it has moved.
An operation declaring agreement ends pending too when invoked: nothing is written until enough others agree, and
onSuccess does not run then; result is { status, why, run, workflow, approvers, rule }.
Example — close modal after async submission:
{ "$invoke": "weApp.spaces.createSpace", "args": [...], "onSuccess": [{ "$setLocal": "modalOpen", "value": false }] }
Example — navigate to newly created item (createSpace resolves with the new space's id):
{ "$invoke": "weApp.spaces.createSpace", "args": [...], "onSuccess": [{ "$setLocal": "modalOpen", "value": false }, { "$invoke": "navigation.navigateToSpace", "args": [{ "$": "result" }] }] }

An action runs only when somebody asked for it. A press, a key, typing, a drop or a paste that reaches
the element whose handler calls it counts as asking — and so does whatever the element does in answer,
even a moment later, once. An event that happens to the element by itself does not: onLoad, onError,
onToggle, onFocus, onMouseEnter, onAnimationEnd, a component reporting its size. Wired there, an action
that stores something, publishes something or reaches a device is refused and does nothing; put it on
the press instead. Navigating, opening and closing surfaces and editing an unsaved draft are exempt, so
they work anywhere. onSuccess, onPending, onRefused and onFinally count as part of the press that started them, and
so does onBlur on a field somebody typed into. A declared operation (ops.<namespace>.<name>, see
Declared Operations) that writes anything is a write here too; one that only reads runs anywhere. The
validator warns about a write on an event nobody causes.

Record mutations via $invoke (use these for creating/updating/deleting records):
A RECORD is one stored thing; an ENTITY is its type. Every one of these takes the entity name first
and acts on a record of it.

record.create — creates a record in the current dataset (default) or a specified one:
{ "$invoke": "record.create", "args": ["EntityName", { "field": "value" }, { "dataset": "weApp.spaces.rootDataset" }] }
The third argument is an options object. Omit it to write into the space on screen.

record.update — updates one record:
{ "$invoke": "record.update", "args": ["EntityName", { "$": "item.id" }, { "field": "newValue" }] }
To target another dataset: { "$invoke": "record.update", "args": ["EntityName", { "$": "item.id" }, { "field": "value" }, { "dataset": "weApp.spaces.rootDataset" }] }

record.delete — deletes one record:
{ "$invoke": "record.delete", "args": ["EntityName", { "$": "item.id" }] }

Use dataset: 'weApp.spaces.rootDataset' for we-root entities (AgentSettings, Template, etc.), and
'weApp.spaces.personalDataset' for the agent's own content (a note, a Pocket folder). Both are chrome-tier.
Use the default (no dataset) for space-scoped entities (Space, Signal, etc.). The same key $query
takes, and it names the same accessors.

record.* writes directly. When a PERSON fills the record in, place a RecordForm instead:
{ "type": "RecordForm", "props": { "entity": "Sighting", "modal": true,
  "onSaved": [{ "$setLocal": "adding", "value": false }], "onCancel": [{ "$setLocal": "adding", "value": false }] } }
inside an $if on a boolean local the opening button sets. The host draws the form from the entity's own
declaration — so a community's newest entity is creatable with no schema written for it — saves it
through ops.core.createRecord as the template, shows a refusal in the form, and asks before typed work
is lost. In onSaved, event is the new record's id. Reach for record.create when the template knows the
fields itself, RecordForm when a person is filling them in. Only a form laid out some other way is
held in the template: the records function catalog (recordForm, recordFormArgs, recordFormChanged)
gives its rows and the operation's arguments, and error()/valid() with a key judge each row.

A space's policy can refuse a write — a member deleting a post they did not write, a muted member
posting. The refusal arrives at the handler's onRefused, result.why being the rule's reason (not-permitted,
condition, frozen…) and result.message the sentence, and the person is told in a toast either way. To
hide a control the viewer may not use, ask the host with can(); why() says why not, or null. Rules hold only
where the backend enforces a space's rules (spaceSettings.policy.enforced); elsewhere nobody is refused and
can() answers yes, so a hidden control is a courtesy and not protection:
{ "$": "can({ action: 'CollectionBlock.delete', record: post })" }
Actions are "Entity.create", "Entity.edit", "Entity.delete" and "Entity.relation.add" / ".remove", and for a
workflow "workflow.start", "workflow.state.propose" (asking first for a move into that state),
"workflow.state.vote" (agreeing with somebody else's ask) and "workflow.complete".
To draw every action a record has — its edit, delete and relation writes, and each move out of where it
stands in every workflow, already named propose or vote for this viewer — ask canAt() once and draw
from its lists: actions are open, each with send (what to invoke and its first args); closed carry why and
message. One call takes a board's worth (records: cards gives one answer per card id):
{ "type": "$each", "props": { "items": { "$": "canAt({ record: task, entity: 'TaskBlock' }).actions" }, "as": "a" },
  "children": [{ "type": "we-text", "children": [{ "$": "a.label ? a.label : a.name" }] }] }

Expressions:
{ "$": "<expression>" }
Every computed value — a condition, a label, a number, a filtered list — is one expression string in a
{ "$": … } token. This is the value layer's whole vocabulary. The node layer ($each, node-level $if,
$routes, $animate…), queries ($query, $queries) and handlers ($invoke, $setLocal, $toggleLocal…) stay
as tokens; an expression goes anywhere a VALUE goes — a prop, a condition, $each's items, a children
array (rendered as text), a where value, an $invoke argument.

References — what a name starts from:
  identity.memberDids          a store member (any store in the Stores section; modules.<id>.<key> for a module)
  local.searchText               a $localState or $queries field; dot paths read into object fields
  post.title                     a name bound by $each / $single / $agent through "as" — the default is item
  index, prev                    $each's row position, and the previous row
  me.did, currentDataset         the current agent, and the active dataset
  surface.tier, surface.width    the responsive boundary
  event, arg, result             the callback argument inside a handler, and a settled $invoke's value
A plain string in an expression is ALWAYS a literal: 'item.name' is five words, item.name is a read.
A plain string in a PROP or in children is text too: "$item.name" renders those ten characters. A
reference is always written { "$": "item.name" }; the validator rejects the old string spelling.
An action is unreachable in an expression — identity.markRead reads as nothing; only $invoke calls.

Operators, in JavaScript's spelling and precedence:
  == !=                          strict equality
  < > <= >=                      numbers as numbers (text that is wholly a numeral counts, so '3' < '10'),
                                 other text by Unicode code point (so ISO dates order), anything else false
  in                             list membership:  item.role in ['admin', 'moderator']
  ! && ||                        boolean logic. && and || ANSWER WITH A BOOLEAN, never with an operand,
                                 so name || 'Untitled' is true, not a name — the validator warns
  ??                             the fallback-value idiom:  local.name ?? 'Untitled' — for absent only;
                                 an empty string stays empty, so write name ? name : 'Untitled' for both
  test ? a : b                   conditional value
  + - * / %                      arithmetic; + joins strings when either side is one; anything that is
                                 not a number — missing, a boolean, a list, non-numeral text — is 0
                                 (so -missing is 0); / and % by 0 are 0
  \`…\${expr}…\`                    interpolation
  a.name   a[i]                  property and index reads; a missing path is undefined, never an error
  [a, b]   { key: value }        list and object literals — the where-object below is one

Comprehensions — the one place a name is bound, over a list:
  items.filter(x, x.done)          items.map(x, x.name)          items.find(x, x.id == local.selected)
  items.exists(x, x.role == 'admin')                            items.all(x, x.read)
Over something that is not a list: filter and map give [], find gives undefined, exists false, all true.

Functions — the library. f(a, b) and a.f(b) are the same call; a value's own methods are never callable.
Nothing is ever added to the grammar above: a new capability is a function here, or one the host
registers (listed last). Wrong-typed input answers with the empty value of its kind, never an error.
${FUNCTIONS}

The where-object — one grammar shared by filter(), find(), and $query's where. Keys are field names;
values may be expressions (in an expression) or tokens (in a $query):

  { field: 'value' }                       — strict equality
  { field: ['a', 'b'] }                    — set membership (IN); matches any of them
  { field: { not: 'value' } }              — inequality; a list excludes several values
  { field: { contains: 'text' } }          — case-insensitive substring match (strings only)
  { field: { startsWith: 'text' } }        — anchored prefix match, case-SENSITIVE
  { field: { endsWith: 'text' } }          — anchored suffix match, case-SENSITIVE
  { field: { exists: true } }              — has a value (filter() and find() only)
  { field: { exists: false } }             — has no value: never written, or cleared
  { field: { gte: 10, lt: 50 } }           — a range; lt, lte, gt, gte, any of them together
  { relation: { some: {…} } }              — has at least one linked record matching the clause
  { relation: { none: {…} } }              — has no linked record matching it; { none: {} } is "has none at all"
  { OR: [ {…}, {…} ] }  { AND: [ … ] }  { NOT: {…} }   — combinators; sibling keys are implicitly ANDed

"some" and "none" ask about LINKED RECORDS rather than a field's value, and are the only way to do
so: "posts with no replies", "nodes carrying a relationship of this kind". Without them the caller
fetched everything with its children and counted client-side. An empty clause means "any", so
{ responses: { some: {} } } is "has at least one". They nest — the clause inside one may itself
contain a quantifier — and they run natively in a $query, so nothing is fetched to count.

A key is read as a quantifier because it carries "some" or "none", not because the model says it is
a relation. So a scalar property can never be compared with those two words, and everything else on
a relation-named key stays an ordinary field compare.

A bare list is the positive counterpart of "not" with a list, and the way to fetch a known set:
{ id: ['id1', 'id2', 'id3'] }. Native in a $query. An empty list matches nothing, which is what
"none of these" should mean.

An ABSENT value matches no comparison, in a $query and in filter() and find() alike.

A record that never had a field written has no value for it, and neither does one whose field was
cleared. No comparison matches a missing value, the way none matches NULL in SQL:

  { field: 'x' }               — does NOT match a record with no value
  { field: { not: 'x' } }      — does NOT match it either: "not x" is a claim about a value
  { field: ['a', 'b'] }        — nor does a list, or "not" with a list
  { field: { contains: … } }   — nor a text match, even one whose text is empty; nor a range
  { field: { exists: false } } — the one operator that asks about absence (see below for where)

So a task nobody is assigned to is not found by { assignee: { not: 'Ann' } }. To include it, say so:
{ OR: [{ assignee: { not: 'Ann' } }, { assignee: { exists: false } }] } inside filter(). And a search
box that filters a list should leave the where empty while nothing is typed, or every row without the
field drops out of the list before anybody searches:
{ "$": "filter(local.rows, local.search ? { name: { contains: local.search } } : {})" }

A declared "default" is what a record reads back with, and what a form shows, when it has no value —
it is not a value a query can match unless one was written. A default other than '' is written when a
record is created normally, so those records carry it; a field added to an entity after some records
already existed has no value on any of them.

CLEARING is writing '' (or null). '' always means the field has no value: written at creation, as a
declared default of '', or as an edit, it is never stored, and the record behaves as if the field had
never been written — no { field: '' } matches it, and no { field: { not: 'x' } } does. To find the
records with nothing in a field, ask { field: { exists: false } } inside filter(). A required field
cannot be cleared; the write is refused.

"exists" IS NOT AVAILABLE IN A $query — only inside filter() and find(), where it is evaluated
client-side. The backend has no such operator, so a $query using one is refused rather than run.

That rules out the obvious idiom for "absent counts as the default":

  { OR: [ { retired: false }, { retired: { exists: false } } ] }   ← NOT usable in a $query

The ways to say it are: give the field a default other than '' and write the plain comparison; fetch
the candidates and filter() client-side, where "exists" works; or, where the field is a relation
rather than a scalar, ask { relation: { none: {} } }, which IS native.

startsWith/endsWith are case-sensitive where contains is not: they match structured strings against
a known prefix (an ISO date, an id out of a URI). They are NOT native to the backend either, so a
$query using one is refused — use contains there; inside filter() they are evaluated client-side.

lt/lte/gt/gte compare a number with a number, and a string with a string as text. Text order is
what makes dates work: WE writes a day as YYYY-MM-DD and a moment as YYYY-MM-DDTHH:mm, and those sort
in time order, so { dueDate: { gte: '2026-09-15', lt: '2026-10-01' } } is "due in the second half of
September" — including a task due '2026-09-30T18:00'. A mixed pair never matches: a number bound
against a field holding the string '12' answers false, rather than guessing which you meant.

In a $query a NUMBER bound is native and a STRING bound is refused — the backend compares numbers
only. So a date range in a $query does not run yet; fetch the candidates and filter() client-side,
where it works, or bound the query by something numeric. A numeric range (a price, a count, a
rating) runs natively either way.

OR/AND/NOT cost a query nothing in sort pushdown: a filter with an OR and a sort behaves like any
other.

Examples:
{ "$": "filter(local.tasks, { status: 'done' })" }
{ "$": "filter(identity.profiles, { location: { exists: true }, handle: { contains: local.searchText } })" }
{ "$": "filter(local.dayEvents, { startDate: { startsWith: cell.date } }, 2)" }        — the first two only
{ "$": "filter(local.tasks, { dueDate: { gte: local.weekStart, lt: local.weekEnd } })" }
{ "$": "find(local.signalTypes, { slug: 'like' }).id" }                                — undefined when nothing matches
{ "$": "count(local.rows) > 0 && local.searchText != ''" }
{ "$": "item.author in identity.ownDids ? 'mine' : 'theirs'" }
{ "$": "\`\${count(identity.memberDids)} \${plural(count(identity.memberDids), 'Member', 'Members')}\`" }
{ "$": "identity.memberDids.map(d, find(identity.profiles, { did: d })).filter(m, m && !(m.did in identity.ownDids)).map(m, m.handle).join(', ')" }
{ "$": "post.author in identity.mutedDids" }

Rules:
- An expression naming event/arg/result at the TOP LEVEL of an $invoke's args, or as a $setLocal
  "value", is evaluated when the handler fires. Nested inside another token it is evaluated at render
  time against no event and becomes a constant — the validator rejects that.
- The validator reports every mistake with a column: an unknown name (with "did you mean"), an unknown
  store member, an undeclared local, an unknown function, a wrong argument count, prototype access.
- No new value operators will be added and no new syntax. Computation the library lacks is a function
  a host lends, in one of the catalogs under "Host functions" above, or one a module lends.

Query (data retrieval):
{ "$query": { "entity": "EntityName", "where": { "field": "value" }, "limit": 10, "order": { "field": "asc" } } }
Queries the current dataset for entity instances. Always returns an array.
Options: entity (required), where, order, limit, offset, include, scope, dataset, subscribe.
select names the fields each row carries — properties, and relations as their target ids — and
\`id\` always comes: { "select": ["title", "createdAt", "participants"] }. Without it a row carries
every field, relation id lists included, and a container's children is the id of everything in it.
A list of containers (CollectionBlock) names what its rows draw; a single-record read need not.
A field left out reads as absent, so select what every expression on the row reads.
subscribe defaults to true — reactive live updates. Set subscribe: false to do a one-time fetch.
subscribe may also be an EXPRESSION, which is how a surface follows its subject only while the
subject is still changing: { "subscribe": { "$": "modules.transcribe.callOnScreenLive" } } reads a
finished call's transcript with no subscription at all, and follows a live one. Reach for it on
anything whose record settles — a past call, an archived thread — where a live query would have the
backend re-running it for an answer that cannot change. Turning falsy releases the subscription
rather than merely ignoring it; an expression that has not resolved yet counts as not live, so the
worst case is one fetch and a re-ask rather than a subscription nobody wanted.
By default $query targets the current dataset. Use dataset to query a different dataset — required
when reading entities from an external app (e.g. Flux) that is open as a WE space:
{ "$query": { "entity": "Channel", "dataset": "$currentDataset" } }

entity may be an expression rather than a literal name — what lets a list render records of a type
the template was not written for. Put the query inside an $each over a list of model names and read
the row:
{
  "type": "$each",
  "props": { "items": { "$": "recordTypes.interpretable" }, "as": "target" },
  "children": [{
    "type": "Column",
    "$queries": { "found": { "entity": { "$": "target" }, "order": { "createdAt": "asc" } } },
    "children": ["…one group per model, each with its own subscription…"]
  }]
}
Pair it with recordTypes.displays[target] to draw the rows, and the group renders a model a
community defined this morning with no template change (see "A record of any type" in Common Patterns).
USE A LITERAL WHEREVER THE TYPE IS KNOWN. The validator cannot check a name it only sees at
runtime, so a typo fails as a silently empty list rather than as an error — and a name that has not
resolved yet reads as "not ready", so the query simply waits. Note the counts of such a set cannot
be totalled: each group is its own subscription and a schema cannot sum a list of queries whose
length it does not know, so put a count inside each group rather than above them.

entity may also be a LIST of names — literal, or an expression answering with one — which asks the
same question of every entity in it and answers with ONE list. Reach for it when the rows belong
together rather than in a group per model: a mixed feed, "what did this call produce", "which kinds
are on this canvas", or anything whose total or emptiness you need to read above the rows.
{
  "$queries": {
    "produced": {
      "entity": { "$": "recordTypes.interpretable" },
      "scope": { "anchor": "CollectionBlock", "via": "children", "anchorId": { "$": "local.callId" } },
      "order": { "createdAt": "desc" },
      "limit": 50
    }
  }
}
- Every row carries the entity it came from as __subjectClass — { "$": "row.__subjectClass" } — the
  same key a polymorphic include already sets, so recordTypes.displays[row.__subjectClass] draws it.
- order and limit apply to the WHOLE list, not to each entity. offset is refused.
- A record two entities both answer with (an abstract model and a concrete one) is listed once, as
  the first entity in the list.
- Nothing is shown, and local.<name>Status reads loading, until every entity has answered once.
- An EMPTY list is an answer: loaded, no rows. So { "$": "answered(local.producedStatus) && !count(local.produced)" }
  is a sound empty-state condition even when the list of kinds is computed.
- One entity that cannot be read is reported and counts as having no rows; the others still show.
- A literal list is checked name by name, like a literal name.
To read the distinct kinds out of it, or merge them with kinds from another list, use distinct():
{ "$": "distinct(local.produced.map(r, r.__subjectClass), local.placements.map(p, p.nodeType))" }

Backend-neutral identity & dataset refs — prefer these over backend-store paths inside $query and conditions:
- currentDataset — the currently active dataset: the backend's own handle. Use it only as a value — a dataset, a
  component prop that takes one ({ "dataset": { "$": "currentDataset" } }), or a condition. A $query's own dataset
  key is different: it takes a store path as a string, "dataset": "$currentDataset". Never read a field off it
  (currentDataset.id): what fields a handle has differs by backend, and the validator rejects it. The space on screen
  is spaceSettings.currentSpace.
  A host store's dataset accessor (e.g. \`dataset: 'weApp.spaces.marketplaceDataset'\`) works as a dataset value too.
- me — the current agent's identity object, as this device: me.did is the DID this device writes under, what a record it makes carries as author; me.handle / me.avatar for profile fields once loaded. A person may write from several devices, so ownership checks never compare with me.did: "is this mine" is { "$": "post.author in identity.ownDids" }, and an author filter for "my posts" is { "author": { "$": "identity.ownDids" } }.

Eager-loading relations with include (most common relational pattern):
include hydrates related model instances in the same query — no extra fetches needed.
Relation names come from the HasMany relations listed for each of the dataset's own entities (externalEntities in the in-app AI's message).

Simple include — hydrate all related instances:
{ "$query": { "entity": "Channel", "dataset": "$currentDataset", "include": { "conversations": true } } }
Each item in the result will have a conversations array of hydrated Conversation objects.

An included relation is the RECORD, not its id — and without the include the same field is the id.
So a comparison written for one breaks silently against the other: with include: { item: true },
row.item == x never matches and a where-object { item: x } finds nothing. Compare row.item.id, or
in a where-object over included rows, use a comprehension: local.loans.find(l, l.item.id == x).
The validator warns about both.

Sub-query include — filter, sort, or limit the related records:
{ "$query": { "entity": "Channel", "dataset": "$currentDataset", "include": { "conversations": { "order": { "createdAt": "desc" }, "limit": 10 } } } }

Nested include — hydrate relations of relations:
{ "$query": { "entity": "Channel", "dataset": "$currentDataset", "include": { "conversations": { "include": { "messages": true } } } } }
Nesting can go as deep as needed. Each level adds one batched fetch (not N+1).
A $-prefixed projection (below) works at any level, so a count rides on each included record:
{ "include": { "conversations": { "include": { "$messageCount": { "from": "messages", "count": true } } } } }
Below an UNTYPED relation each member answers it for its own type, and a member whose type has no
such relation simply carries no count.
One limit, silent rather than refused, so keep clear of it: below an UNTYPED relation (see "include
works with an UNTYPED relation" below), only a TYPED relation can be nested. Nesting another untyped
one fails the whole query the moment any member has something in it — so it works on an empty board
and breaks on the first card.

Count projection — add a derived numeric field:
{ "$query": { "entity": "CollectionBlock", "include": { "$signalCount": { "from": "signals", "count": true } } } }
The $-prefixed key becomes a new field on each result item (e.g. item.$signalCount = 42).

Sorting by a count projection — order can reference a $-prefixed count key directly, sorting by the aggregate:
{
  "$query": {
    "entity": "CollectionBlock",
    "limit": 20,
    "order": { "$signalCount": "desc" },
    "include": { "$signalCount": { "from": "signals", "count": true } }
  }
}
Requirements: only a single order key is supported when it targets a projection (mixing it with a second sort key falls back
to a plain property sort), and the query must also specify limit or offset — without one the count isn't computed yet at
sort time and the order silently has no effect. Always pair count-projection ordering with a limit.
Combine with a ternary for a user-togglable sort field (e.g. "newest" vs "most reactions"):
{
  "order": { "$": "local.sortField == 'signals' ? { $signalCount: local.sortDirection } : { createdAt: local.sortDirection }" }
}

Sorting by a related model property — order can reference a dotted "relation.property" path for a HasOne/HasMany
relation declared on the model, sorting by a scalar property on the related instance:
{
  "$query": {
    "entity": "Space",
    "limit": 20,
    "order": { "location.country": "asc" },
    "include": { "location": true }
  }
}
Same requirements as count-projection ordering above: only a single order key, and pair with limit/offset — without
one the relation data isn't attached yet at sort time and the order silently has no effect. include isn't required
for the sort itself (the relation is resolved from the model's declared shape), but you'll usually want it anyway to
read the field in the UI (e.g. { "$": "space.location.country" }).
Combine with a ternary the same way as count-projection ordering to let the user toggle between sort fields.

Single-item projection — add a derived field that resolves to one instance or null:
{ "$query": { "entity": "CollectionBlock", "include": { "$mySignal": { "from": "signals", "where": { "author": { "$": "identity.ownDids" } }, "limit": 1 } } } }
With limit: 1 the field unwraps to T | null instead of an array.

include works with an UNTYPED relation too — one whose target model class is not declared, like a
collection's children. Each member is read as the class it actually is, so one query returns a
post's text blocks, images and tasks together, each with its own fields. Every member carries its
type, so a card can pick a display per row rather than assuming one.

That makes include the right tool for a FEED, where the alternative is one drill-down per parent:
{ "$query": { "entity": "CollectionBlock", "where": { "kind": "post" }, "include": { "children": true } } }

A scope drill-down is still right on a DETAIL route, where the parent is fixed and its children are
the whole subject — it is a narrower question, not a worse one. For external models, check the
externalEntities listing: relations marked "→ EntityName" name their target, and untyped ones are
read polymorphically.

An ORDERED collection comes back in the order somebody arranged it — CollectionBlock.children is the
one that matters, since the blocks of a post are a sequence its author chose rather than the order
they happened to be typed in. Nothing to write in the query; the model declares it.

Relational queries — fetch a parent record's children (drill-down navigation):
{ "$query": { "entity": "Conversation", "dataset": "$currentDataset", "scope": { "anchor": "Channel", "via": "conversations", "anchorId": { "$": "channel.id" } } } }
scope.anchor is the parent entity type; scope.via is its relation whose targets are this query's entity (the
HasMany relation listed for that entity in externalEntities); scope.anchorId is the parent record's id (typically
from a $each context variable or a route segment). The adapter resolves the relation to a backend handle —
no protocol details live in the template.
Use this pattern when navigating to a detail route and loading only that record's children.
For another app's entities, always add "dataset": "$currentDataset": it says where they are, and it tells the
validator not to look for them among WE's own. The alternative is to declare the type in meta.requires.recordTypes.

Reading a TREE rather than one record's children — the same scope, with one more key:

  anchorId may be a LIST, which asks the same question of every anchor at once. One query for a
  whole level of a tree rather than one per parent, which also means one subscription instead of
  one per parent.
  { "scope": { "anchor": "CollectionBlock", "via": "responses", "anchorId": { "$": "local.replies.map(r, r.id)" } } }

  "levels": [10, 5, 3] walks the relation depth by depth — ten children, five under each of those,
  three under each of THOSE — and the backend answers once. This is how to read a comment thread, a
  knowledge map's neighbourhood, or any nested containment: bounded at every depth and one request,
  where asking level by level from the template costs a round trip each and draws the tree a layer
  at a time.
  { "scope": { "anchor": "CollectionBlock", "via": "responses", "anchorId": { "$": "card.id" }, "levels": [10, 5, 3] } }

  "transitive": true is the same walk with no bound — every descendant, however deep. Right for a
  count, and for a small tree you mean to draw whole; wrong as a default, since it fetches a subtree
  to draw part of one.

  "limitPerAnchor": 5 caps results per anchor for a single level. Note it is NOT a substitute for
  "levels": a walk from one anchor has one group, so it would cap the total instead of the breadth
  at each depth.

  "direction": "in" searches among the records that point AT the anchor, rather than the ones it
  points at.

A walked or transitive result is FLAT and does not describe its own shape — a row says it is under
the anchor, never where. Include the inverse relation to rebuild the tree: every WeNode carries
respondsTo, the reverse of responses, so a row names its own parent.
  "include": { "respondsTo": true }
Then each level is a filter over the one result:
  { "$": "local.threadRows.filter(r, r.respondsTo.id == (card.id))" }
PARENTHESISE the anchor when it is anything but a plain path — \`==\` binds tighter than \`?:\`, so a
ternary spliced in bare turns the predicate into its own result, which is truthy for every row.

Responses and threads. Everything made in response to a record — a reply, a call about it, a channel
spun off from it — is in its "responses" (direct ones only), and each names what it answers through
"respondsTo". A record ALSO carries "thread": every response under it at any depth, flattened, one
link each — so the whole discussion under a post, and its total, are one read with no walk:
  "include": { "$replies": { "from": "thread", "count": true, "where": { "kind": "reply" } } }
FILTER BY WHAT A RESPONSE IS. A call held about a post is in its responses and its thread too, so a
reply count or a thread list says which responses it means — a reply is a CollectionBlock of kind
'reply'. A thread lives on its SUBJECT, the first record above that is not
itself a response, so a reply's own "thread" is empty; to count under a reply, walk it:
  "include": { "$descendants": { "from": "responses", "count": true, "transitive": true } }
— where count(row.responses) is the direct responses only and would say 3.

A response is NEVER a child of anything. A reply to a line in a call is in the line's thread, not
the call's children; a comment on a post is in the post's thread, not the channel's. Where it was
said is derived — its thread's subject, and the container that subject is part of. So everything
said in a room is its children PLUS THEIR THREADS: read the children with
  "include": { "thread": true }
and draw each row's thread beside it (transcribeThreadLines does this for a transcript). Children
alone are the top-level items, with no filter needed. The same three links — child, response,
thread — hold for a single chat feed and for a forum of channels; only the arrangement differs.

Local state (scoped ephemeral state):
Declare on any node: "$localState": { "name": { "type": "string", "initial": "" } }
Supported types: "string", "boolean", "number", "function", "object", "array".
"array" is a set of values — the type $toggleLocalIn writes and \`in\` reads. Use it for per-row state
(which rows are open, which are selected) where the rows come from data.
Two opt-in persistence tiers (see docs/architecture/routing-and-view-state.md for the full rules):
- "syncParam": "<param>" mirrors the field into a URL query parameter — for VIEW STATE (selected
  content type, sort, filters, search): what a shared link's recipient should see exactly as the
  sender does. Object form { "name": "type", "push": true } adds a Back entry on change (use for
  content-type switches; sort/filter changes keep the default replace). A field back at its
  declared initial removes its param, keeping URLs clean.
  Example: { "type": "string", "initial": "posts", "syncParam": { "name": "type", "push": true } }
- "persist": "<key>" keeps the field on the device (localStorage) — for PREFERENCES (display
  density, collapsed rails): things a shared link must NOT impose on its recipient. The key is
  explicit (namespace it, e.g. "cards.displayMode"); the host keeps it per signed-in agent, so two
  accounts on one device do not share it.
Precedence on mount: URL param > persisted value > declared "initial"; $resetLocal clears both.
Neither applies to "file"/"function" fields. Open-modal and in-flight flags stay plain (ephemeral).
The deciding question: "if I sent this URL to someone, should they see the effect?" — yes: syncParam;
no but future-me should: persist; no one: plain.
Links may also carry ?template=<id> and ?theme=<id> — the shell applies them when the recipient has
them and warns (toast) when not. Templates never handle these params themselves.
Read:  { "$": "local.name" } — the signal value (reactive).
       { "$": "local.name.nested.path" } — dot paths read into object-typed fields (reactive).
Write: { "$setLocal": "name", "value": { "$": "event.target.value" } } — event handler that sets what the expression computes when it fires, with event in scope.
       { "$setLocal": "name", "value": "literal" } — sets to a literal value (string, number, boolean, null, object).
       { "$setLocal": "name", "merge": { "field": { "$": "event.detail" } } } — shallow-merges fields into an object-typed signal; each field is a literal or an expression. Use for partial updates to object state.
       { "$setLocal": "name", "value": { "$": "local.name + 20" } } — arithmetic on the current value, for paging and counters.
Note "value" is a LITERAL unless it is an expression: any other token object inside it is stored as the object, not as what it would resolve to.
Toggle: { "$toggleLocal": "fieldName" } — toggles a boolean field (equivalent to setting it to !current). Use for show/hide, open/close, expand/collapse patterns.
Toggle one of many: { "$toggleLocalIn": "fieldName", "value": { "$": "group.id" } } — adds the value to an
  array-typed field, or removes it if already there. Read it back with \`in\`:
  { "$": "group.id in local.collapsedGroups" }.
  This is how PER-ROW state works when the rows come from data. $localState field names are fixed
  when the template is written, so "expanded?" cannot be a boolean per row for rows that come from a
  $query or a store — there is no name to give them. Hold the ids instead:
    "$localState": { "collapsedGroups": { "type": "array", "initial": [] } }
  A fixed, known-in-advance set of sections is still better served by one boolean each.
Call function: { "$callLocal": "fieldName" } — event handler that calls the function stored in a function-typed local field.
  Used when a child component needs to trigger a callback passed in via $localState.
  The field must be declared as type: 'function' and set via $setLocal.
  Example: { "onClick": { "$callLocal": "onConfirm" } }
  With "args", the function is called with those instead of the event, each evaluated as the handler fires (event in scope):
  { "onClick": { "$callLocal": "insert", "args": ["ImageBlock", { "$": "{ src: event.detail }" }] } }
State is created on mount and destroyed on unmount. Nested $localState declarations merge, inner fields shadow outer.
Scope is where a node is WRITTEN, not where it is drawn: a route sees the $localState and $queries of
the node that lists it and every node above it (the template root's included), and a panel's node in
meta.panels sees the root's. A field written in a route or a panel is the same field the root reads.
Nothing declared between a node and its { "type": "$routes" } outlet reaches the routes.
Local values can be used in $invoke args: { "$invoke": "store.method", "args": [{ "$": "local.name" }] }

Keeping a half-typed form across a route change (leaveGuard):
Because local state dies with its node, following a link away from a route drops a draft held there,
silently. Put "leaveGuard" on the node that holds the draft, beside its $localState:
  "leaveGuard": { "when": { "$": "local.draft != ''" }, "message": "Your note is not saved." }
While any mounted node's "when" is truthy, the host asks before a navigation or Back leaves the page,
with its own prompt (Stay / Leave) that the template cannot draw, restyle or answer. "when" is read in
the node's scope, so it may read the node's own locals; "message" is optional text. Make "when" true
only while there is work to lose, as a modal's discard guard (discardWhen) is: a question asked about
an empty form teaches people to click through it. A guard asks about every navigation while it is
true, even one that keeps its node mounted.

Object-typed local state (consolidating related scalar fields):
When several related fields share a common condition on their initial values (e.g. all null/empty when a store value is absent), prefer a single "object" field seeded from the store, then read sub-fields with dot-notation and write with merge.
Example — location object (replaces 5 separate scalar fields with conditional initials):
  "$localState": { "location": { "type": "object", "initial": { "$": "spaceSettings.currentSpace.location" } } }
  Read:  { "$": "local.location.latitude" }, { "$": "local.location.city" }
  Write (picker confirm): { "$setLocal": "location", "value": { "$": "event.detail" } }
  Write (partial edit):   { "$setLocal": "location", "merge": { "city": { "$": "event.detail" } } }
  Write (clear):          { "$setLocal": "location", "value": null }
  Condition (has location): { "$": "local.location" }
Use "object" whenever you would otherwise write 3+ related scalar fields each needing a conditional initial value.

Hoisted query state ($queries):
Declare on any node to run reactive subscriptions at the node root and expose results under local.
Solves two problems: avoids N duplicate subscriptions inside $each loops, and makes query results available to conditions.
"$queries": { "signalTypes": { "entity": "SignalType", "subscribe": true } }
Results are injected into local as read-only reactive arrays, read as { "$": "local.signalTypes" }.
Query options are identical to $each's $query prop (entity, where, order, limit, include, dataset, subscribe).
Each entry also exposes its read status, local.<name>Status: { state, why? }, where state is 'loading'
(no answer yet), 'ready', 'stale' (asked again over the rows it holds, which stand until the new ones
arrive) or 'error' (the first read failed; why says why). Every contract state member has one too,
by the same rule: recordTypes.declaredStatus, workflows.listStatus. answered(status) is true for any state
but 'loading'. Gate a loading skeleton on it so the empty state only ever asserts "answered and
empty", never "not answered yet":
{ "type": "$if", "props": { "condition": { "$": "answered(local.signalTypesStatus)" }, "then": <list-or-empty>, "else": <skeleton> } }
$queries and $localState share the same local namespace — avoid duplicate names across both.
$setLocal will warn and no-op on $queries entries (they are read-only).
A query's where or scope may read a sibling declared on the same node — { "anchorId": { "$":
"first(local.board).gathers" } } — and re-runs when that sibling answers. The order the entries are
written in does not matter.
An operand that has not resolved yet is PRUNED rather than sent, and pruning WIDENS: a where loses
the condition, a scope is dropped and the query is space-wide. Right for an optional filter; wrong
for a query whose scope is about to exist, which would draw everything for a frame and then narrow.
Give such a query "when": { "$": "answered(local.boardStatus)" } and it is not asked until the condition is
truthy — the result stays empty and local.<name>Status reads loading, so a loading state can hold.
A BOUND is the exception, and the only one: an unresolved "limit" or "offset" does NOT widen — the
query is not asked at all, exactly as a falsy "when" leaves it unasked, and it runs once the bound
arrives. Widening a filter answers a broader question, which is visible; widening a bound asks the
backend for everything there is, which is not. So an expression-valued limit costs at worst one
empty frame, never an unbounded fetch.
A $query cannot be read inside an expression — a question for the backend is hoisted here and read
back through local. Use count() for conditional visibility:
{ "condition": { "$": "count(local.signalTypes)" } }
Example:
{
  "$queries": { "signalTypes": { "entity": "SignalType", "subscribe": true } },
  "type": "Column",
  "children": [
    {
      "type": "$each",
      "props": { "items": { "$": "local.signalTypes" }, "as": "sig" },
      "children": [...]
    }
  ]
}

Boolean toggle pattern (show/hide comments, expand/collapse sections, etc.):
{
  "$localState": { "showComments": { "type": "boolean", "initial": false } },
  "children": [
    {
      "type": "we-button",
      "props": {
        "variant": "ghost",
        "onClick": { "$toggleLocal": "showComments" }
      },
      "children": [{ "type": "we-icon", "props": { "name": "chat-circle" } }]
    },
    {
      "type": "$if",
      "props": {
        "condition": { "$": "local.showComments" },
        "then": { "type": "Column", "children": [{ "type": "we-text", "children": ["Comments visible"] }] }
      }
    }
  ]
}

Form validation (extends $localState):
Declare validation rules on fields:
"$localState": {
  "email": {
    "type": "string",
    "initial": "",
    "validate": [
      { "rule": "required", "message": "Email is required" },
      { "rule": "pattern", "value": "^[^@]+@[^@]+$", "message": "Invalid email" }
    ]
  }
}

Built-in rules: required, minLength (value: N), maxLength (value: N), min (value: N), max (value: N), pattern (value: regex string), match (field: otherFieldName). All accept optional "message" override.

Read functions (in an expression):
{ "$": "error('fieldName')" } — first validation error message (only shown after field is touched), or "".
{ "$": "valid('fieldName')" } — true if all rules pass (regardless of touched state).
{ "$": "touched('fieldName')" } — true after the field has been blurred/touched.
{ "$": "formValid()" } — true if ALL validated fields in the current $localState scope pass.
{ "$": "error('values', row.name, row.rules)" } / { "$": "valid('values', row.name, row.rules)" } — with a
  key, judge ONE KEY of an object field by the rules passed (none: valid). For a form whose fields come
  from data and live in one object local, where the keys cannot each declare "validate". error() still
  waits for the field's own touch, so { "$touch": "values" } on save shows every key's message.

Action tokens:
{ "$touch": "fieldName" } — marks a single field as touched (in onBlur; opt-in, see below).
{ "$touch": "$all" } — marks all fields in scope as touched (use before submit guard).
{ "$resetLocal": "$scope" } — resets all fields to initial values and clears touched state.
{ "$resetLocal": "fieldName" } — resets that one field (its touched flag, stored copy and URL parameter too) and
  leaves the scope's other fields alone: the way to close a form held on a view root that also syncs filters.

Handler arrays (compose multiple actions on one event):
{ "onClick": [{ "$touch": "$all" }, { "$if": { "condition": { "$": "formValid()" }, "then": { "$invoke": "store.submit", "onSuccess": [{ "$setLocal": "modalOpen", "value": false }] } } }] }
Array entries execute sequentially. { "$if": { "condition", "then", "else" } } in a handler position runs one side or the
other when the event fires — its condition may read event. It is the one place $if is a token rather than a node.
Prefer onSuccess over a bare $setLocal before the $invoke — the bare form closes the modal immediately (losing the loading spinner); onSuccess waits for the Promise to resolve.

Typical form pattern — validate on submit:
{
  "$localState": {
    "name": { "type": "string", "initial": "", "validate": [{ "rule": "required" }] },
    "submitting": { "type": "boolean", "initial": false },
    "submitDone": { "type": "boolean", "initial": false }
  },
  "children": [
    {
      "type": "we-form-field",
      "props": { "label": "Name", "error": { "$": "error('name')" } },
      "children": [{
        "type": "we-input",
        "props": {
          "value": { "$": "local.name" },
          "onInput": { "$setLocal": "name", "value": { "$": "event.detail" } }
        }
      }]
    },
    {
      "type": "we-button",
      "props": {
        "loading": { "$": "local.submitting" },
        "disabled": { "$": "local.submitting" },
        "onClick": [
          { "$touch": "$all" },
          { "$if": { "condition": { "$": "formValid()" }, "then": [
            { "$setLocal": "submitting", "value": true },
            {
              "$invoke": "store.save",
              "args": [{ "$": "local.name" }],
              "onSuccess": [{ "$setLocal": "submitDone", "value": true }],
              "onFinally": [{ "$setLocal": "submitting", "value": false }]
            }
          ] } }
        ]
      },
      "children": ["Submit"]
    }
  ]
}

The submit button is disabled only while the request is in flight — NOT on { "$": "!formValid()" }.
Those two are mutually exclusive. A button disabled while the form is invalid can never be clicked in the one
state where { "$touch": "$all" } would reveal something, so the guard chain becomes dead code and blur is left
as the user's only feedback path. Choose one shape:
  - Validate on submit (above). The button is always clickable and the errors appear on the click that was
    refused, which is where the user asked the question.
  - Hard gate: "disabled": { "$": "!formValid()" }, and then drop { "$touch": "$all" } as dead
    and wire "onBlur": { "$touch": "fieldName" } per field — otherwise no error is ever reachable.

"onBlur": { "$touch": "fieldName" } is an opt-in, not boilerplate. It earns its place on long multi-field forms
where a field is worth judging the moment it is left — a "match" rule on a confirm-password field, say. On a
short form it fires an error at someone who merely clicked through a field they had not filled in yet.

No validation, just a precondition (sign-in, search, any single-field submit):
When nothing about the value is locally judgeable — a password is only wrong once the backend says so — skip the
validation machinery and gate on the value itself:
{
  "$localState": { "password": { "type": "string", "initial": "" } },
  ...
  "disabled": { "$": "!local.password" }
}
A "required" rule here would exist only to drive "disabled", and its message is then one stray { "$touch": … }
away from telling the user "Password is required" about a field they simply have not typed into yet.

## Block-level Dynamic Structures

Block-level structures use "type" starting with "$" for dynamic rendering of schema nodes.

Each loop:
{ "type": "$each", "props": { "items": { "$": "storeName.arrayProperty" }, "as": "itemName" }, "children": [ ... ] }
Renders all of its children once for each item, in order — a row may be several nodes, and needs no box around them unless the layout wants one. The "as" name becomes a name expressions read — { "$": "itemName.title" }. Defaults to "item" — omit "as" unless you need a different name.

Each row also gets two names describing its position in the list:
- index — the 0-based position.
- prev — the previous item, absent on the first row. Read fields off it like any name: { "$": "prev.author" }.

prev is what makes **grouping** expressible — collapsing consecutive rows by the same author so
a run of messages shows one avatar and byline instead of repeating them. Without it a row can only
ask about itself, and the compact form is unreachable by any prop or theme:
{
  "type": "$if",
  "props": {
    "condition": { "$": "message.author == prev.author" },
    "then": { "...": "compact row — no avatar, no byline" },
    "else": { "...": "full row" }
  }
}
The first row has no prev at all, so the condition is false there and it keeps its byline —
which is what a feed wants, and why absent must not read as "same as the last item".

Both shadow in a nested $each, exactly as the item does: the inner index restarts at 0.

**Give a row an "id" and it keeps its place.** When every item of a store's list is a plain object
with an id of its own, a row whose record changes is updated where it is: its $localState, whatever
is typed into it and the page's scroll position all survive. A row is drawn afresh only when it
moves, since its index and prev are handed to it when it is drawn. Items without ids, or with an id
two of them share, are matched by identity instead, so a list that is rebuilt as new objects redraws
every row on every change. A store that derives a list should give each row an id. A $query's rows
are kept by id already.

Conditional rendering:
{ "type": "$if", "props": { "condition": ..., "then": { ... }, "else": { ... } } }
Renders "then" node if condition is truthy, else renders "else" node. It takes no children — they
would never be drawn, so the validator refuses them; several nodes go in "then" as one node with no
type holding them.
Supports enterTransition / exitTransition for CSS animations when the node mounts/unmounts.
TransitionConfig = TransitionEffect | TransitionEffect[]
TransitionEffect = { type: 'fade'|'slide'|'scale'|'reveal'|'pulse', duration?: ms, easing?: string, delay?: ms, direction?: 'left'|'right'|'up'|'down', distance?: string, axis?: 'block'|'inline' }
fade controls opacity only; slide/scale control transform only. pulse is a persistent looping animation (not a one-shot transition) — starts once entered, stops on exit; direction/distance don't apply (default duration 1200ms, easing 'ease-in-out'). Compose fade/slide/scale together in an array; pulse is typically used alone.
Example: enterTransition: [{ type: 'fade', duration: 300 }, { type: 'slide', direction: 'up', distance: '40px', duration: 400 }]
Example (pulse): enterTransition: { type: 'pulse', duration: 1500 }

reveal — opening and closing in place:
reveal is the size axis the others lack: it eases the element open to the size its content actually
wants, and closed again. Use it for anything that opens in place — a disclosure, an accordion
section, a "show more", a sidebar label appearing as the rail expands. axis: 'block' (the default)
opens downward; axis: 'inline' opens sideways.
Example (disclosure): enterTransition: [{ "type": "reveal", "duration": 300 }, { "type": "fade", "duration": 180 }]
Example (label beside an icon): enterTransition: { "type": "reveal", "axis": "inline", "duration": 250 }
Do NOT hand-roll this with maxHeight and a transition string. A guessed maxHeight applies the easing
curve to the guess rather than to the real height, so most of the duration is spent crossing space
that isn't there, and it breaks silently the day the content grows past the guess.
reveal composes with fade exactly as slide does. Pair them: opening a box that is fully opaque from
the first frame reads as a jump, however smooth the size change is.
A reveal in an exitTransition also decides when the node unmounts — the node stays mounted for the
longest effect in the config, so the collapse finishes before the content is removed.

Viewport / mount / condition animation (children always in DOM):
{ "type": "$animate", "props": { "condition"?: SchemaProp, "scrollReveal"?: true | number, "scrollLeave"?: true | number, "scrollPast"?: string, "enterTransition"?: TransitionConfig, "exitTransition"?: TransitionConfig }, "children": [<node>, …] }
The children are always mounted, and move as one. fade/slide/scale are CSS transitions (opacity/transform); reveal animates the element's own size; pulse is a real CSS @keyframes loop — use this for scroll-reveal effects.
Do NOT use $animate when the child should be absent from the DOM. Use $if for conditional DOM presence.
For an open/close that must NOT destroy what is inside it — a section holding a scroll position, a
half-typed field, or a live subscription a collapsed row shouldn't tear down — use $animate with
condition rather than $if, which unmounts the content when closed.
condition works like $if's condition (an expression), except the child
is never unmounted: only enterTransition/exitTransition replay as it changes. The initial render
already matches whatever the condition is at mount — a node that starts open does not flash
closed-then-open, and one that starts closed does not briefly show its content first.
When exitTransition is omitted, closing reuses enterTransition (mirrored), the same fallback $if uses.
A reveal clips a closed section to zero size, so it is already unreachable; without one (a plain fade),
the wrapper's pointer-events follow the condition too, so a fully transparent closed section can't be
clicked through.
condition is mutually exclusive with the scroll triggers below and, when present, takes over as the
sole trigger — scrollReveal/scrollLeave/scrollPast are ignored on that node.
scrollReveal: true fires enterTransition when the element enters the viewport.
scrollReveal: -100 fires 100px before the element would enter (negative = earlier reveal).
scrollLeave fires exitTransition when the element leaves the viewport.
scrollPast: "element-id" watches a sentinel element (by DOM id) go past the $animate element itself.
  enterTransition fires once the sentinel has scrolled above the $animate element's top edge (or out of
  the viewport) — so a sentinel sliding under a sticky bar counts as gone the moment it does.
  exitTransition fires when the sentinel comes back below it (user scrolled back up).
  The sentinel may mount later than the $animate node; it is picked up when it appears.
  Use this for sticky headers: place a zero-height sentinel div at the bottom of the non-sticky header section,
  then wrap the mini-profile in $animate with scrollPast pointing to that sentinel's id.
  scrollPast is mutually exclusive with scrollReveal/scrollLeave.
Without condition or a scroll trigger, the enterTransition runs once on mount.
Every child is drawn, inside the one animated wrapper.
Example (condition-driven disclosure — a collapsible group whose rows hold live store bindings and
must not resubscribe every time it opens):
{
  "type": "$animate",
  "props": {
    "condition": { "$": "!local.sectionCollapsed" },
    "enterTransition": { "type": "reveal", "duration": 250 }
  },
  "children": [{ "type": "$each", "props": { "items": { "$": "listStore.items" }, "as": "item" },
    "children": [{ "type": "we-text", "children": [{ "$": "item.name" }] }] }]
}
Example (scroll-reveal):
{
  "type": "$animate",
  "props": {
    "scrollReveal": -100,
    "enterTransition": [
      { "type": "fade", "duration": 600, "easing": "ease-in-out" },
      { "type": "slide", "direction": "left", "distance": "200px", "duration": 1000, "easing": "ease-in-out" }
    ]
  },
  "children": [{ "type": "SomeCard", "children": [] }]
}
Example (sticky header mini-profile):
Place a sentinel at the bottom of the header, reference it in the sticky nav:
{ "type": "div", "props": { "id": "header-sentinel" }, "styles": { "height": "0px", "pointerEvents": "none" } }
{
  "type": "$animate",
  "props": {
    "scrollPast": "header-sentinel",
    "enterTransition": { "type": "fade", "duration": 250 },
    "exitTransition": { "type": "fade", "duration": 200 }
  },
  "children": [{ "type": "Row", "props": { "ay": "center", "gap": "300" }, "children": [
    { "type": "we-avatar", "props": { "image": { "$": "space.avatar" }, "size": "sm" } },
    { "type": "we-text", "props": { "fontWeight": "600" }, "children": [{ "$": "space.name" }] }
  ]}]
}

Following the reader: onInView / onOutOfView, on any node.
They fire when the node reaches the reading line (two-fifths down the viewport) and when it leaves it,
so of a run of stacked sections exactly one is in view at a time. Handlers like any other:
  { "type": "Column",
    "props": { "id": "networks", "onInView": { "$setLocal": "chapter", "value": "networks" } }, "children": [...] }
and an index that lights the one being read:
  { "type": "we-text", "props": { "fontWeight": { "$": "local.chapter == 'networks' ? '700' : '400'" },
    "onClick": { "$invoke": "viewState.scrollToId", "args": ["networks"] } }, "children": ["Grow in networks"] }
On transitions only (a node already on the line when it appears is told once). The address is never touched.
For something to appear as it scrolls in, use $animate's scrollReveal instead.

Single model item (load one record, render children with it in context):
{
  "type": "$single",
  "props": {
    "item": { "$query": { "entity": "TaskBlock", "where": { "id": { "$": "navigation.params.id" } }, "subscribe": true } },
    "as": "task"
  },
  "children": [{ "type": "we-text", "children": [{ "$": "task.title" }] }]
}
as is the name the children read it by; it defaults to "item".
Renders nothing until a matching record is found. Like $each but for a single result.
The options are $query's own: where, order, include, scope, dataset, subscribe.

item may instead be an expression, for one value the page already has — the record its address
names, out of a store's list — so the children read it by name rather than repeating the lookup:
{ "type": "$single", "props": { "item": { "$": "find(weApp.bundles.exampleDetails, { id: navigation.params.id })" }, "as": "example" },
  "children": [{ "type": "we-text", "children": [{ "$": "example.name" }] }] }
Nothing is drawn while it answers no object; the children keep their state as it changes.

Route outlet:
{ "type": "$routes" }
Indicates where nested routes should render within a layout.

Responsive boundary:
{ "type": "$surface", "props": { "as": "pane" }, "children": [ ... ] }
A box the content inside it measures itself against. Everything inside it — \`*UpProps\` on any
descendant, and \`surface.tier\` read in an expression — is answered by THIS box rather than by the
window or the page.

The host already puts one wherever it mounts a schema tree (the template area, the shell overlays,
every docked module panel), so an ordinary template needs none: \`mdUpProps\` works out of the box.
Declare one when a *part* of your layout should adapt to itself — a two-pane workspace whose right
pane is narrow while the page is wide. Nesting works; the innermost surface wins.

\`as\` names the context key (default \`surface\`), so a nested one can be addressed separately.
Read it with \`surface.tier\` (\`base\` | \`sm\` | \`md\` | \`lg\`) or \`surface.width\` (px):

{ "type": "$if", "props": { "condition": { "$": "surface.tier == 'base'" }, "then": <drawer>, "else": <sidebar> } }

USE THIS SPARINGLY, and only for a genuinely different tree. \`$if\` unmounts and rebuilds its
subtree when the condition changes, which loses scroll position, half-typed input and any live
resource inside it. For different *values* — padding, gap, width, font size — use \`*UpProps\`, which
is pure CSS and remounts nothing. See "Which mechanism to reach for" in the Design System Props
section.

Module slot outlet:
{ "type": "$slot", "props": { "anchor": "call-controls" } }
Renders whatever other feature modules have contributed to that anchor, in order. Only meaningful
inside a module's own chrome: the module declares the anchor name in its \`anchors\` list and marks
where contributions land with this. Resolves to nothing when no module has contributed — no empty
container, no gap. A template may not write one: chrome is the host's and the modules', not a
template's, so in a template it has nothing to resolve it — the validator refuses it, and the page
would draw an "Unknown component" marker. Place the module's part with $part instead.
`;
}
