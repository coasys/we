/**
 * Patterns fragment — the shapes WE's own templates are built from, as JSON to copy.
 *
 * These are the recipes behind `@we/template-kit`. The kit is TypeScript, so a template authored
 * in the browser cannot import it; what it can do is produce the same JSON. That is the whole point
 * of the kit expanding at authoring time — the output is the shared artifact, not the helper.
 *
 * Hand-maintained. When a kit fragment's expansion changes materially, change the recipe with it —
 * they are two renderings of one decision, and a drifted recipe teaches the AI a shape the codebase
 * has stopped using.
 */
export const patterns = `
## Common Patterns (copy these shapes)

These are the shapes WE's own templates use. Prefer them over inventing a new arrangement — they
carry decisions (loading behaviour, empty states, accessibility) that are easy to omit and hard to
notice missing. Copy the JSON and change the words; every one of them is ordinary nodes you can
then edit freely.

### Empty state — what a list shows when it has nothing to show

**A list must always have one.** An empty \`$each\` renders nothing at all, so a page with no content
looks identical to a page still loading, and the reader cannot tell which.

\`\`\`json
{
  "type": "$animate",
  "props": { "enterTransition": { "type": "fade", "duration": 200, "delay": 400 } },
  "children": [
    {
      "type": "Column",
      "props": { "ax": "center", "ay": "center", "gap": "200", "p": "600", "width": "100%" },
      "children": [
        { "type": "we-icon", "props": { "name": "newspaper", "size": "lg", "color": "text-faint" } },
        {
          "type": "we-text",
          "props": { "color": "text-faint", "textAlign": "center" },
          "children": ["This space doesn't have any posts."]
        }
      ]
    }
  ]
}
\`\`\`

The \`$animate\` wrapper is not decoration. A query-backed list is empty on its first frame and fills
a moment later, so without the delayed fade the placeholder blinks on every load and states
something false while it does. Drop the wrapper only when emptiness is known synchronously (a store
array, a missing model).

**If the list filters on a search box**, say so instead of claiming the space is empty:

\`\`\`json
{ "$": "local.searchText ? 'No posts match your search.' : \"This space doesn't have any posts.\"" }
\`\`\`

### A list with its empty state — hoist the query so the count is readable

\`\`\`json
{
  "type": "Column",
  "props": { "width": "100%" },
  "$queries": { "postRows": { "entity": "CollectionBlock", "where": { "kind": "post" }, "limit": 20 } },
  "children": [
    {
      "type": "$if",
      "props": {
        "condition": { "$": "answered(local.postRowsStatus)" },
        "then": {
          "type": "$if",
          "props": {
            "condition": { "$": "count(local.postRows)" },
            "then": {
              "type": "Grid",
              "props": { "columns": 1, "gap": "400", "width": "100%" },
              "children": [
                {
                  "type": "$each",
                  "props": { "items": { "$": "local.postRows" }, "as": "post" },
                  "children": [{ "type": "Card", "children": ["…"] }]
                }
              ]
            },
            "else": { "…": "the empty state above" }
          }
        },
        "else": { "type": "we-skeleton", "props": { "height": "140px", "width": "100%" } }
      }
    }
  ]
}
\`\`\`

Hoisting into \`$queries\` rather than leaving the query on the \`$each\` is what makes the count
readable from outside the loop, and it means one subscription answers both branches — so the
placeholder and the grid can never disagree about how many rows there are. \`answered(local.postRowsStatus)\`
is false until that query answers: the skeleton holds until then, so the empty state only ever says
"answered, and empty".

### Gate / prompt page — an icon, what this is, and what to do about it

\`\`\`json
{
  "type": "Column",
  "props": { "flex": "1", "height": "100%", "ax": "center", "ay": "center", "gap": "400", "p": "600" },
  "children": [
    { "type": "we-icon", "props": { "name": "lock", "size": "xl", "gradient": "accent" } },
    { "type": "we-text", "props": { "variant": "heading-md", "textAlign": "center" }, "children": ["Join this Space"] },
    {
      "type": "we-text",
      "props": { "variant": "body", "textAlign": "center", "maxWidth": "var(--we-layout-xs)" },
      "children": ["You haven't joined this space yet."]
    },
    { "type": "we-button", "props": { "variant": "solid", "onClick": { "$invoke": "…" } }, "children": ["Join"] }
  ]
}
\`\`\`

Use \`gradient\` on the icon when there is something to do, and a flat \`color\` (\`text-faint\`,
or \`warning-text\`) when there is not — the two read apart at a glance, and a dead end that looks
like an invitation is worse than one that looks like a dead end.

A role here rather than a scale position such as \`neutral-300\`, and the reason is sharper than
house style. A scale position is not frozen — it follows the theme's hue, saturation and polarity —
but it cannot follow what a theme *decides* a faint foreground is, and the contrast corrections at
apply time skip it entirely, so nothing ever measures it against what is behind it.

### How wide is a modal — always \`size\`, never a pixel width

\`we-modal\` sizes itself from a \`size\` prop, and **every modal should set one**:

| \`size\` | Measure | For |
|---|---|---|
| \`sm\` | 420px | A confirmation, or one or two fields. |
| \`md\` | 640px | **The default.** A form. |
| \`lg\` | 900px | A workspace — a composer, a wizard, a card opened out to be read. |
| \`fullscreen\` | The viewport, less a gutter | A lightbox, where the content is the size. |

Each keeps a gutter between itself and the edge of the screen, so a modal on a phone is never
edge-to-edge. Do **not** write \`"width": "100%"\` beside a \`"maxWidth"\` — that is what \`size\`
replaced, and \`100%\` of a viewport-wide host is the viewport.

Without a size, \`[part='base']\` shrink-wraps to its widest line of text: a short confirmation comes
out too narrow to read and a wordy one too wide, from the same rule. \`width\`/\`maxWidth\` still
override \`size\` for the rare modal that genuinely needs its own number.

### Confirm dialog

**Use \`confirmModal\` from \`@we/template-kit\`.** Every "are you sure?" in WE goes through it, so
they share an icon, a heading, a width and a button row:

\`\`\`ts
confirmModal({
  open: { $: 'local.confirmArchiveOpen' },
  close: { $setLocal: 'confirmArchiveOpen', value: false },
  title: 'Archive this workflow?',
  body: 'Its records keep going through it; it is not offered for anything new.',
  confirmLabel: 'Archive',
  confirm: { $invoke: 'ops.core.setWorkflowArchived', args: [{ workflow: { $: 'workflow.name' }, archived: true }] },
})
\`\`\`

**Never in front of a delete.** The host asks before a destructive action a space template runs
— \`record.delete\`, \`recordStore.deleteRecords\`, \`ops.core.deleteRecords\` and the rest —
in its own words, saying what goes with it. It does not ask before a delete of the space's content
alone (cards, lines, notes, posts): a template may rewrite that content with no question already.
Call one straight from the button. A dialog of your own
in front of it is a second question about one click, and the validator warns about it.

It returns the \`$if\` as well as the modal, and clears \`open\` from all three exits — the backdrop,
Cancel, and the action's \`onSuccess\`.

- \`open\` and \`close\` are **expressions**, so a dialog gated on a store flag
  (\`{ $: 'weApp.recordTypes.confirmDiscard' }\`) or on a string id works the same way.
- \`cancel\` for a cancel button that does more than close — "Keep editing" dismisses the question
  and leaves the wizard behind it open.
- \`tone: 'accent'\` for a question with no casualty; the default \`danger\` picks a warning icon and
  a danger confirm button.
- \`detail\` for a quieter second line, \`children\` for a \`we-alert\` naming a surprising consequence.
- \`busyLocal\` if the action is not instant — a write that walks a board or a thread takes a while, and
  without a spinner the button absorbs the click and invites a second one. \`busy\` instead when a
  store already owns the flag.

The flag must be declared by an ancestor of **the button that opens it**, not merely of the modal.
Undeclared, \`$setLocal\` warns and no-ops: the button renders, takes the click, and does nothing.

### A form in a modal

**Use \`formModal\` from \`@we/template-kit\`** — title, fields, Cancel and Save:

\`\`\`ts
formModal({
  open: { $: 'local.composerOpen' },
  close: { $setLocal: 'composerOpen', value: false },
  title: 'New task',
  size: 'sm',
  localState: { draftTitle: { type: 'string', initial: '' } },
  children: [field({ name: 'draftTitle', label: 'What needs doing?', placeholder: 'Ship the docs' })],
  disabled: { $: '!local.draftTitle' },
  submitLabel: 'Add task',
  submit: { $invoke: 'record.create', args: ['TaskBlock', { title: { $: 'local.draftTitle' } }] },
})
\`\`\`

- **Declare the draft in \`localState\`, not on the page.** The modal is mounted only while open, so
  the draft resets when it closes — for free. A draft declared higher up has to be cleared by hand
  in \`onSuccess\`, and the field somebody forgets is the one that re-opens holding last time's value.
- \`disabled\` is the **precondition** only ("a task needs a title"); the in-flight flag is OR-ed
  in for you, so the Save button cannot start a second save.
- It uses the header and footer slots, so a long form scrolls its fields and never its Save button.

Reach past it only for a form with real \`validate\` rules and a \`{ "$touch": "$all" }\` submit guard
— that shape deliberately keeps the button clickable, and is written out by hand.

### Don't lose what somebody typed — the discard guard

A modal closes on a backdrop click and on Escape. Both are easy to hit by accident, and neither is
recoverable: the modal is \`$if\`-mounted, so closing unmounts the draft with it. **Any modal a
person can type into must ask before throwing that away.**

| Writing | How |
|---|---|
| \`formModal\` | \`discardWhen: <expression>\` |
| \`composerModal\` | Nothing — on by default (\`guardDraft: false\` turns it off) |
| A hand-written \`we-modal\` | \`discardGuard({ dirty, close })\` |

\`discardGuard\` returns three pieces, because a modal cannot be guarded from outside it:

\`\`\`ts
const guard = discardGuard({
  dirty: { $: 'local.name || local.description' },
  close: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] },
  title: 'Discard this space?',
  body: 'The name, description and images you have entered will be lost.',
});

{ type: 'we-modal',
  props: { size: 'md', close: guard.close },
  $localState: { ...myFields, ...guard.localState },
  children: [ …the form…, guard.node ] }
\`\`\`

Wire the Cancel button to \`guard.close\` as well — one way out of a modal, not two that disagree.

**Writing \`dirty\` is the part that goes wrong**, and always in one direction: a guard that fires
when there is nothing to lose. A dialog people learn to click through is worse than no dialog.

- **Test only what the person typed.** A field with a default and a picker — a status, a mode, a
  colour — is set from the first frame, so including it makes the guard fire on an untouched form.
- **A form seeded from a record asks whether it _changed_**, not whether it is filled in:
  \`{ "$": "local.titleDraft != call.title" }\`, not \`{ "$": "local.titleDraft" }\`.
- **Where the fields are not known in advance, a function answers** — a record form's values are one
  object local, and \`recordFormChanged(…)\` over them is the guard's \`dirty\`.
- **Leave it off a single-field form** ("name this board"). The guard costs more attention than one
  word is worth.

**Tall modals — pin the title and buttons.** A modal whose content can outgrow the viewport (a
long form, a settings editor) scrolls its *content*, never its own title or its action buttons.
Give the title node \`"slot": "header"\` and the button row \`"slot": "footer"\`: both are pinned
outside the scroll region, sharing the modal's padding and gap, while the default slot scrolls.
\`confirmModal\` and \`formModal\` already do this; write it out only for a modal that is neither.

### Composing a post — the BlockComposer save handshake

\`BlockComposer\` **writes the post itself.** Say what it is writing and it plans the post's block
ids, reads what a reply threads under, and saves it as the person signed in:

- a new post: \`kind\` (\`"post"\`, \`"reply"\`, \`"message"\`) and where it goes — \`container\` (a
  channel, or the space's own collection, \`{ "$": "spaceSettings.currentSpace.root" }\`) or
  \`respondsTo\` (the record a reply answers);
- an edit: \`post\`, the post's id, with \`editorState\` to open on.

\`onSaved\` runs once it has landed, with the post's id as \`arg\`; \`onSaveFailed\` runs when it did
not, after the person has been told why. A template never writes a post with an action of its own.

The save is **pull-based**: it does *not* happen when the user types or when a modal closes — it
happens when somebody calls the composer's own \`save()\`, which it hands out exactly once through
\`onReady\`. So the sequence is: \`onReady\` stores that function in a **\`function\`-typed**
\`$localState\` field, and the button calls it with \`$callLocal\`.

\`\`\`json
{
  "type": "we-modal",
  "props": { "size": "lg", "close": { "$setLocal": "composeOpen", "value": false } },
  "$localState": {
    "savePost": { "type": "function", "initial": null },
    "submitting": { "type": "boolean", "initial": false }
  },
  "children": [
    {
      "type": "BlockComposer",
      "props": {
        "kind": "post",
        "container": { "$": "spaceSettings.currentSpace.root" },
        "onReady": { "$setLocal": "savePost", "value": { "$": "event.save" } },
        "onSaved": [
          { "$setLocal": "submitting", "value": false },
          { "$setLocal": "composeOpen", "value": false }
        ],
        "onSaveFailed": { "$setLocal": "submitting", "value": false }
      }
    },
    {
      "type": "we-button",
      "props": {
        "variant": "solid",
        "loading": { "$": "local.submitting" },
        "disabled": { "$": "local.submitting" },
        "onClick": [{ "$setLocal": "submitting", "value": true }, { "$callLocal": "savePost" }]
      },
      "children": ["Post"]
    }
  ]
}
\`\`\`

**Do not** wire the button straight to an action against a \`draft\` local the composer was expected
to fill in: the document is inside the editor, and nothing outside it can read it. And because
\`onReady\` is optional, omitting it makes the composer render a floppy-disk save button of its own,
so the screen ends up with two buttons. A composer whose document is not a post on its own — a card
composed onto a canvas with its place — hands the tree to \`onSave\` as \`arg\` instead
(\`we-validate-schemas\` rejects \`onSave\` without \`onReady\`).

**Taking a post back** is \`ops.core.deletePost\` with the post and its blocks, which needs no
question: it removes only what the person wrote. It is refused (\`result.code\` is
\`othersBuiltOnIt\`) when somebody else has replied to it, is on it, or reacted to something in it —
then a moderator may delete it with \`ops.core.deleteRecords\`, which the host asks about. The kit's
\`deletePost\` handler does both.

**Prefer \`composerModal\` from \`@we/template-kit\`**, which owns all of the above; write it out by
hand only when the modal itself needs a different shape.

### Form field

\`\`\`json
{
  "type": "we-form-field",
  "props": { "label": "Name", "error": { "$": "error('name')" } },
  "children": [
    {
      "type": "we-input",
      "props": {
        "placeholder": "Space name…",
        "value": { "$": "local.name" },
        "onInput": { "$setLocal": "name", "value": { "$": "event.detail" } }
      }
    }
  ]
}
\`\`\`

\`error()\` is already empty until the field is touched, so it needs no condition around it. Which event
carries the value depends on the control: \`we-input\`/\`we-textarea\` emit \`onInput\` with
\`event.detail\`, \`we-select\` emits \`onChange\` with \`event.detail\`, and \`Search\` calls back
with the value itself as \`arg\`.

### Author byline

\`\`\`json
{
  "type": "$agent",
  "props": { "did": { "$": "post.author" }, "as": "author" },
  "children": [
    {
      "type": "Row",
      "props": { "ay": "center", "gap": "300" },
      "children": [
        { "type": "we-avatar", "props": { "size": "sm", "image": { "$": "author.avatar" }, "hash": { "$": "author.did" } } },
        { "type": "we-text", "props": { "fontWeight": "semibold" }, "children": [{ "$": "author.name" }] },
        { "type": "we-timestamp", "props": { "value": { "$": "post.createdAt" }, "relative": true, "color": "text-muted" } }
      ]
    }
  ]
}
\`\`\`

Always set \`hash\` as well as \`image\`, never as a fallback for it — and seed it with an **id**, never
a name. \`hash\` is the stable thing a row *is*: a DID for a person, a uuid for a space. It does two
jobs. It colours the generated initials, so the colour survives a rename; and it draws an identicon
when there are no initials to draw, which is the case it exists for — somebody whose profile has not
arrived has no name yet, and two unresolved peers must not be two identical blank discs.

What \`we-avatar\` draws, in order: **a picture, else letters, else a generated pattern, else a
glyph.** Letters outrank the pattern, so a row that has both shows its initials on a colour seeded
from the hash. Seeding \`hash\` with a *name* is the mistake to avoid: it makes the colour change when
somebody renames the thing, which is identity art contradicting the identity.

### A record of any type — rendering from the declaration

A community can define a model this morning and record one this afternoon; the feed that lists it
was written before either. So a card cannot name the fields. It reads how the model asks to be
shown — \`recordTypes.displays\`, derived from the same declaration the form comes from — and draws
whatever is there:

\`\`\`json
{
  "type": "$each",
  "props": { "items": { "$query": { "entity": "Sighting" } }, "as": "row" },
  "children": [
    {
      "type": "Card",
      "$localState": { "display": { "type": "object", "initial": { "$": "recordTypes.displays['Sighting']" } } },
      "children": [
        {
          "type": "$if",
          "props": {
            "condition": { "$": "local.display.media" },
            "then": { "type": "we-image", "props": { "src": { "$": "row[local.display.media]" }, "fit": "cover", "r": "media" } }
          }
        },
        { "type": "we-text", "props": { "variant": "heading-sm" }, "children": [{ "$": "row[local.display.title]" }] },
        { "type": "we-text", "props": { "color": "text-muted" }, "children": [{ "$": "row[local.display.summary]" }] },
        {
          "type": "$each",
          "props": { "items": { "$": "local.display.fields.filter(f, f.role == 'detail')" }, "as": "field" },
          "children": [
            {
              "type": "Row",
              "props": { "gap": "300", "ay": "center" },
              "children": [
                { "type": "we-text", "props": { "variant": "label", "color": "text-muted" }, "children": [{ "$": "field.label" }] },
                {
                  "type": "$if",
                  "props": {
                    "condition": { "$": "field.kind == 'datetime' || field.kind == 'date'" },
                    "then": { "type": "we-timestamp", "props": { "value": { "$": "row[field.name]" }, "relative": true } },
                    "else": {
                      "type": "$if",
                      "props": {
                        "condition": { "$": "field.kind == 'boolean'" },
                        "then": { "type": "we-badge", "children": [{ "$": "row[field.name] ? 'Yes' : 'No'" }] },
                        "else": { "type": "we-text", "children": [{ "$": "row[field.name]" }] }
                      }
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
\`\`\`

Nothing here names a property of \`Sighting\`. \`row[local.display.title]\` reads whichever property the
declaration (or the derivation) says is the title; the detail rows switch on \`field.kind\`, which is
resolved once in the store so a template switches on one word. Add branches for \`image\`, \`url\`,
\`color\` and \`longText\` as a layout needs them — the kinds are listed under \`recordTypes.displays\`.

The \`$localState\` holding the display is a convenience: \`recordTypes.displays['Sighting']\` could be
read in place each time. For a feed of *mixed* types, index by the row instead —
\`recordTypes.displays[row.__subjectClass]\` — and the same card draws every kind of record the space holds.

**A picture held by relation.** A community model carries its photo as a relation to an
\`ImageBlock\` rather than as a string, so \`display.media\` is empty and \`display.mediaRelation\`
names the relation. The row holds ids, not a URL — look the image up, and gate the query so an
unresolved id does not widen it to every image in the space:

\`\`\`json
{
  "type": "$if",
  "props": {
    "condition": { "$": "local.display.mediaRelation && row[local.display.mediaRelation]" },
    "then": {
      "type": "Column",
      "$queries": {
        "pictures": {
          "entity": "ImageBlock",
          "where": { "id": { "$": "row[local.display.mediaRelation]" } },
          "when": { "$": "row[local.display.mediaRelation]" },
          "limit": 1
        }
      },
      "children": [
        { "type": "$if", "props": { "condition": { "$": "count(local.pictures)" },
          "then": { "type": "we-image", "props": { "src": { "$": "first(local.pictures).src" }, "fit": "cover", "r": "media" } } } }
      ]
    }
  }
}
\`\`\`

### A group of faces with a count

\`\`\`json
{
  "type": "Row",
  "props": { "gap": "300", "ay": "center", "minHeight": "32px" },
  "children": [
    {
      "type": "AvatarStack",
      "props": {
        "avatars": { "$": "identity.memberDids.map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d })" },
        "max": 5, "size": "sm", "ring": "0 0 0 2px var(--we-ring-color)"
      }
    },
    {
      "type": "Row",
      "props": { "gap": "100", "ay": "center" },
      "children": [
        { "type": "we-number", "props": { "value": { "$": "count(identity.memberDids)" }, "shorten": true } },
        { "type": "we-text", "children": [{ "$": "plural(count(identity.memberDids), 'Member', 'Members')" }] }
      ]
    }
  ]
}
\`\`\`

**When the items are bare DIDs rather than profiles**, join each to its profile inside the
comprehension — the variable is the DID itself:

\`\`\`json
"avatars": { "$": "identity.memberDids.map(did, { image: find(identity.profiles, { did: did }).avatar, hash: did })" }
\`\`\`

\`minHeight\` on the row is worth keeping: \`AvatarStack\` has no height with no avatars, and people
resolve later than the record they belong to, so without a floor the row collapses and then pushes
everything below it down a second time.

### Page shell — a route's outer box

\`\`\`json
{
  "type": "Column",
  "props": { "width": "100%", "ax": "center" },
  "children": [
    {
      "type": "Column",
      "props": { "width": "100%", "maxWidth": "var(--we-layout-lg)", "gap": "500", "px": "400", "py": "500" },
      "children": ["…"]
    }
  ]
}
\`\`\`

Two Columns, because centring and constraining are different jobs: the outer spans the viewport so
the route's background reaches the edges, the inner holds the measure.

### A composition placed by hand — Canvas and an artboard

For anything where the author means a specific geometry: a scrapbook, a poster, a diagram, a title
card. \`Canvas\` declares the coordinate space its children's \`x\` / \`y\` are in, and scales that
space to whatever box it lands in — so one authored layout is never *broken*, only smaller.

\`\`\`json
{
  "type": "Canvas",
  "props": { "artboard": { "width": 1200, "height": 1600 } },
  "children": [
    {
      "type": "we-image",
      "props": { "src": "…", "x": 90, "y": 120, "rotate": -4, "width": "420px", "shadow": "lg", "r": "200" }
    },
    {
      "type": "we-text",
      "props": { "x": 560, "y": 320, "rotate": 2, "variant": "heading-lg", "maxWidth": "380px" },
      "children": ["The summer we moved"]
    }
  ]
}
\`\`\`

- **\`artboard\` is the point.** Without it a pixel resolves against whatever positioned ancestor
  happens to be there — a docked panel, an editor preview pane, a phone — and nothing downstream can
  scale it. \`{ "width": 1200, "height": 1600 }\` says what those numbers *mean*.
- **Children are placed, not flowed.** Every direct child starts at the artboard's origin, so
  \`x\`/\`y\` are coordinates and not offsets from whatever precedes them. Content that should flow
  goes inside a placed \`Column\`, not loose on the canvas.
- **Place with \`x\` / \`y\` / \`rotate\`, never \`top\` / \`left\`.** Offsets do not respond to a
  breakpoint (see the Layout props) and do not compose with rotation; these do both.
- **Stack with \`zIndex\`.** A raw number is legal there, not only the named layers — overlap is the
  entire point of a scrapbook, and on a canvas it should be chosen rather than inherited from
  document order.
- **A tall artboard scrolls like a page.** At the default \`fit: "scale"\` the canvas takes the
  height the scaled artboard needs, so a composition several screens long behaves like ordinary
  content. Pair sections of it with \`$animate\` and \`scrollReveal\` to bring them in as they arrive.
- **Reach for \`fit: "contain"\` only where the canvas has a height of its own** — a fixed panel, a
  slide. In document flow there is no second axis to fit against and it scales by width anyway.

**Do not use a Canvas for a layout that is merely arranged.** A dashboard of cards is a \`Grid\`, and
a page is a \`Column\`. The test is whether the coordinates carry meaning the author chose: two
photos overlapping at an angle, yes; three cards in a row, no.

### A living drawing behind a section — we-field

\`we-field\` draws a slow generative pattern in hairlines and answers the pointer: a backdrop for a
hero, a chapter opener, a landing page. It fills its box, so it goes behind content like this:

\`\`\`json
{
  "type": "Column",
  "props": { "position": "relative", "minHeight": "480px", "p": "600" },
  "children": [
    {
      "type": "we-field",
      "props": { "pattern": "filings", "position": "absolute", "top": "0", "right": "0", "bottom": "0", "left": "0" }
    },
    { "type": "Column", "props": { "position": "relative", "gap": "400" }, "children": ["…"] }
  ]
}
\`\`\`

- **Patterns**, named for what is drawn: \`network\` (clusters of nodes; activity spreads, new nodes
  bud toward the pointer), \`mend\` (a maze of short lines that wears away and is repaired),
  \`play\` (soft outlined shapes that drift, merge and split), \`filings\` (dashes in a flow, like
  iron filings; the one under the pointer turns and the turn spreads), \`cycles\` (dandelions that
  grow, seed and sink; the pointer is wind). \`seed\` changes the layout; the same seed always
  draws the same picture.
- **Colour comes from the theme.** Strokes are shades of the field's \`color\` (default
  \`text-muted\`) and of the accent, so \`color\`, \`tone\` and the theme all reach it, light or dark.
  Do not try to colour it any other way.
- **The content after it needs \`position: "relative"\`.** The field is positioned, so it paints over
  anything that is not; the parent needs \`position: "relative"\` and a height for the field to fill.
- **It takes no pointer events.** It reads the pointer from its section (or its parent), so it
  answers a hand over the text in front of it without taking clicks from that text.
- **\`interactive\` makes the field itself the thing:** it takes the pointer, becomes a labelled
  button (a click acts where it lands; Enter acts near the middle), and in \`play\` shapes can be
  grabbed and thrown. Only where nothing in front of it needs the clicks.
- **Reduced motion is handled:** for somebody who asked for less motion it draws one still frame
  and moves only in answer to input. It also stops while off-screen.

### A drawn mark — we-shape

\`we-shape\` draws paths, circles and rectangles in its own coordinates (\`viewBox\`, default
\`0 0 100 100\`), scaled to its box: a logo mark, a seal, a badge, a corner glyph. Colours are
roles or palette positions, so the theme reaches it.

\`\`\`json
{
  "type": "we-shape",
  "props": {
    "width": "48px",
    "aspectRatio": "1",
    "label": "Circle with a dot",
    "marks": [
      { "cx": 50, "cy": 50, "r": 48, "stroke": "text", "strokeWidth": 4 },
      { "cx": 50, "cy": 50, "r": 4, "fill": "text" }
    ]
  }
}
\`\`\`

- **A mark is a circle (\`r\`), a rectangle (\`width\` + \`height\`) or a path (\`d\`).** Unset fill
  is the element's \`color\`; a mark with only a stroke is not filled.
- **Give it a size.** \`width\` with \`aspectRatio\` matching the viewBox.
- **\`marks\` can be an expression**, so the drawing can follow data — a choice by \`hash(name, n)\`,
  a list filtered by a count — but every coordinate is written out: nothing computes geometry.
- No \`label\`, and it is decoration, hidden from screen readers.

### Sized in its own width — containerUnits

\`containerUnits: true\` makes a box the one \`cqw\` measures inside it. Then a card's corner marks, its
type and its padding can be written as shares of the card (\`"width": "25cqw"\`, \`"fontSize": "8.4cqw"\`)
and the whole card scales as one piece; a smaller copy nested inside lays itself out by the same
rule. The box's width must come from outside (a grid track, \`width\`).

### One at a time, or all at once — Deck

A \`Deck\` holds a finite set of items (each top-level child is one): a **spread** lays them in a
grid to scan, a **stack** shows one at a time to swipe, arrow-key or step through, with "n of N".
It stops at the last item and says \`endText\` — a deck always ends.

\`\`\`json
{
  "type": "Deck",
  "props": { "view": "stack", "endText": "That's all of them.", "label": "Your cards" },
  "children": [
    { "type": "$each", "props": { "items": { "$": "local.cards" }, "as": "card" }, "children": ["…one item…"] }
  ]
}
\`\`\`

- Without \`view\` it has its own Spread / One at a time control; with \`view\` and \`showViewToggle: false\`
  the template owns the switch (a link, a segmented control).
- \`onMove\` and \`onEnd\` receive \`{ index, count, atEnd }\`. Moving on pauses any recording or film
  playing in the item left behind.
- A card face for its items: the kit's \`cardFace\` (an A-series index card with four corner slots,
  face down, a header rule for unread) and \`stampFrame\` (a perforated frame for a card drawn small).

### Write, speak, film or attach — CaptureBar and the capture module

A \`CaptureBar\` is one bar like a messaging app's composer: a paperclip, a field and one button. Hold
the button to speak and let go to send, flick up to lock (then the arrow or Cancel), slide left to
cancel, tap to film; typing turns it into the arrow that sends words. It records nothing: it emits
events and draws what it is given. The capture module (\`modules.capture.*\`) is the recorder and the
offline outbox — wire one to the other, and say with \`submit\` what record each capture becomes.

\`\`\`json
{
  "type": "CaptureBar",
  "props": {
    "placeholder": "Message",
    "maxMs": 90000,
    "momentMs": 90000,
    "recording": { "$": "modules.capture.recording" },
    "locked": { "$": "modules.capture.locked" },
    "elapsedMs": { "$": "modules.capture.elapsedMs" },
    "levels": { "$": "modules.capture.levels" },
    "notice": { "$": "modules.capture.error" },
    "onVoiceStart": { "$invoke": "modules.capture.start", "args": [{ "maxMs": 90000, "momentMs": 90000, "submit": { "parent": { "id": { "$": "record.id" }, "relation": "children" } } }] },
    "onVoiceLock": { "$invoke": "modules.capture.lock" },
    "onVoiceSend": { "$invoke": "modules.capture.send" },
    "onVoiceCancel": { "$invoke": "modules.capture.cancel" },
    "onFiles": { "$invoke": "modules.capture.attach", "args": [{ "$": "event" }, { "submit": { "parent": { "id": { "$": "record.id" }, "relation": "children" } } }] },
    "onWords": { "$invoke": "record.create", "args": ["TextBlock", { "text": { "$": "event.text" } }] }
  }
}
\`\`\`

- \`kinds\` limits what the bar takes: \`text\`, \`voice\`, \`video\`, \`photo\`, \`file\` (default all). A comment
  box that forbids media is \`["text"]\`; a photo logger is \`["photo"]\` (the paperclip opens the camera
  on a phone, a file chooser on a laptop); a voice-only answer is \`["voice"]\`.
- \`onWords\` receives \`{ text }\`, \`onFiles\` \`{ files, kind }\`; the voice events receive nothing. The bar
  writes no record — the template does, for words directly and for media through \`submit\`.
- \`submit\` (on \`start\` and \`attach\`): \`entity\` and \`fields\` (default \`AudioBlock\` for voice,
  \`ImageBlock\` for a photo, \`FileBlock\` for a film or file), \`fileField\` (where the address goes),
  \`parent\`, \`topLevel\`, or \`update: { entity, id, field }\` to put the file in a record that exists.
- Every capture waits in \`modules.capture.items\` (\`status\`: draft, queued, uploading, landed, failed;
  \`progress\`, \`takenAt\`, \`place\` from a photo's EXIF) until it lands, across reloads. An interrupted
  recording comes back as a draft; \`retry(id)\` sends it, \`discard(id)\` lets it go. The module's
  Outbox panel lists them.
- Children are drawn before the paperclip and hidden while recording — a switch, a picker.
- Give \`maxMs\` to \`start\` as well as to the bar: the store stops the recording at its length itself,
  while the bar's own send at the length comes from no press and is refused by the gesture gate.
- \`CapturePad\` is the bar's button at any size, drawn by its children: a large sign to hold and speak.
  It takes \`kinds\` (\`voice\`, \`video\`, \`photo\`, \`file\`), \`recording\`, and the same voice events and
  \`onFiles\`. A tap does the first kind that is not \`voice\`. Never draw a large microphone that is not
  a pad: people press it.
- \`modules.capture.laps\` and \`lapProgress\` count the moments a recording has filled, for a sign that
  fills as somebody speaks.

### Titled section on a card

\`\`\`json
{
  "type": "Card",
  "props": { "bg": "surface", "border": "1px solid border" },
  "children": [
    {
      "type": "Column",
      "props": { "gap": "100" },
      "children": [
        { "type": "we-text", "props": { "variant": "heading-md" }, "children": ["About this space"] },
        { "type": "we-text", "children": ["Manage how this space appears to others."] }
      ]
    },
    "…"
  ]
}
\`\`\`

### Labelled attribute with an optional control

\`\`\`json
{
  "type": "Row",
  "props": { "ay": "center", "ax": "between", "wrap": true },
  "children": [
    {
      "type": "Row",
      "props": { "ay": "center", "gap": "400", "py": "100" },
      "children": [
        { "type": "we-icon", "props": { "name": "globe", "color": "accent-text" } },
        {
          "type": "Column",
          "props": { "gap": "100" },
          "children": [
            {
              "type": "Row",
              "props": { "gap": "300" },
              "children": [
                { "type": "we-text", "props": { "fontWeight": "bold", "color": "text" }, "children": ["Discovery:"] },
                { "type": "we-text", "props": { "fontWeight": "bold" }, "children": ["Listed"] }
              ]
            },
            { "type": "we-text", "props": { "variant": "body" }, "children": ["Appears on the WE discovery globe"] }
          ]
        }
      ]
    },
    { "type": "we-switch", "props": { "checked": true, "onChange": { "$invoke": "…" } } }
  ]
}
\`\`\`

Drop the outer \`Row\` and the control for the read-only form.

### A rail that opens on hover — collapsed navigation

The shape of WE's shell sidebar: a narrow strip of icons that widens when pointed at, with the
labels opening sideways beside them.

Three pieces of state do all of it, and none of it needs a component. The shell owns \`expanded\`
and writes it from \`onMouseEnter\`/\`onMouseLeave\`; every label reads it. Groups hold their
collapsed ids in one \`array\` field rather than a boolean each, which is what lets the groups
themselves come from a \`$query\`.

\`\`\`json
{
  "type": "Column",
  "$localState": {
    "expanded": { "type": "boolean", "initial": false, "persist": "shell.sidebarExpanded" },
    "collapsedGroups": { "type": "array", "initial": [] }
  },
  "props": {
    "width": { "$": "local.expanded ? '240px' : '80px'" },
    "transition": "width 300 ease-in-out",
    "height": "100%",
    "overflow": "hidden",
    "position": "fixed",
    "bg": "page",
    "onMouseEnter": { "$setLocal": "expanded", "value": true },
    "onMouseLeave": { "$setLocal": "expanded", "value": false }
  },
  "children": [
    {
      "type": "we-button",
      "props": { "variant": "ghost", "width": "100%", "ax": "start", "gap": "300", "p": "300" },
      "children": [
        { "type": "we-icon", "props": { "name": "user" } },
        {
          "type": "$if",
          "props": {
            "condition": { "$": "local.expanded" },
            "enterTransition": [{ "type": "reveal", "axis": "inline", "duration": 250 }, { "type": "fade", "duration": 150 }],
            "exitTransition": [{ "type": "reveal", "axis": "inline", "duration": 250 }, { "type": "fade", "duration": 150 }],
            "then": { "type": "we-text", "props": { "truncate": true }, "children": ["Profile"] }
          }
        }
      ]
    }
  ]
}
\`\`\`

The label is mounted only while the rail is open rather than narrowed to nothing: at collapsed width
there is no room for it, and a hidden-but-present label is still in the accessibility tree and still
found by find-in-page.

On a phone there is no hover: a tap reports the pointer arriving and nothing reports it leaving.
Below \`sm\` (\`weApp.layout.narrowWindow\`) WE's rail is a bar across the top instead — the kit's
\`railShell({ compact })\` draws it — whose mark is a \`we-button\` labelled "Menu"
(\`{ "$toggleLocal": "expanded" }\`, \`expanded\` bound to \`local.expanded\`) that opens the rail over
the whole window. \`onMouseEnter\` is gated on \`!weApp.layout.narrowWindow\`, and every row that goes
somewhere also shuts the rail (\`closeWhenCompact\`), so the place chosen is what shows. The app's
\`meta.frame.narrow\` gives the page the band under the bar rather than the column beside it.

A group heading toggles its own id in the set, and its body reveals on the block axis:

\`\`\`json
{
  "type": "we-button",
  "props": { "variant": "ghost", "onClick": { "$toggleLocalIn": "collapsedGroups", "value": "spaces" } },
  "children": [
    {
      "type": "we-icon",
      "props": { "name": { "$": "'spaces' in local.collapsedGroups ? 'caret-right' : 'caret-down'" } }
    },
    { "type": "we-text", "children": ["Spaces"] }
  ]
}
\`\`\`

**Prefer \`railShell\` / \`railGroup\` / \`railItem\` from \`@we/template-kit\`**, which own all
of the above. \`railItem\` and \`railGroup\` read \`expanded\` from the shell above them, so they
are only valid inside a \`railShell\`.

For drag-to-reorder, wrap a group's items in \`we-sortable\` and give each row a \`data-we-id\` on
a **native element** — a web component's props are assigned as DOM properties, so the attribute
\`we-sortable\` looks for would never exist on a \`we-button\`. Listen with \`onReorder\` and read
the new order from \`{ "$": "arg.detail" }\`.
`;
