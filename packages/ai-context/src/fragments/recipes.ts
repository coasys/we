/**
 * Recipes fragment — the few shapes most first pages are made of, whole and short.
 *
 * What an assistant reads before it writes a page: one worked page, then each thing people ask of it
 * next (filter it, count it, sign up for it, put it on a phone). The full account of expressions and
 * the other patterns is many times longer and answers questions a first page does not ask.
 *
 * Every example here is put through the validator by this package's tests. Keep it short enough to
 * read whole: a shape that is needed rarely belongs in `patterns.ts`.
 */
export const recipes = `
## Page Recipes (read these first)

The shapes most pages are made of, whole. Copy one and change the words and names. Only go to
\`core/expressions\` or \`core/design-props\` for something not shown here.

### A list people add to

The query is on the page, so its rows can be counted, filtered and listed without reading them twice.
A list says something while it is empty, and only once it has been read (\`answered\`).

\`\`\`json
{
  "type": "Column",
  "$queries": { "books": { "entity": "Book", "order": { "createdAt": "desc" } } },
  "$localState": { "adding": { "type": "boolean", "initial": false } },
  "props": { "width": "100%", "maxWidth": "960px", "mx": "auto", "p": "400", "gap": "400", "mdUpProps": { "p": "700" } },
  "children": [
    { "type": "Row", "props": { "ax": "between", "ay": "center", "gap": "300", "wrap": true }, "children": [
      { "type": "we-text", "props": { "tag": "h1", "variant": "heading-lg" }, "children": ["Books"] },
      { "type": "we-button", "props": { "variant": "solid", "onClick": { "$setLocal": "adding", "value": true } }, "children": ["Add a book"] }
    ] },
    { "type": "Grid", "props": { "width": "100%", "columns": 1, "gap": "300", "mdUpProps": { "columns": 3 } }, "children": [
      { "type": "$each", "props": { "items": { "$": "local.books" }, "as": "book" }, "children": [
        { "type": "Column", "props": { "bg": "surface", "border": "1px solid border", "r": "surface", "p": "400", "gap": "200" }, "children": [
          { "type": "we-text", "props": { "variant": "heading-sm" }, "children": [{ "$": "book.title" }] },
          { "type": "we-text", "props": { "color": "text-muted" }, "children": [{ "$": "find(identity.profiles, { did: book.author }).name ?? 'A member'" }] }
        ] }
      ] }
    ] },
    { "type": "$if", "props": {
      "condition": { "$": "answered(local.booksStatus) && count(local.books) == 0" },
      "then": { "type": "we-text", "props": { "color": "text-muted" }, "children": ["No books yet. Add the first."] }
    } },
    { "type": "$if", "props": {
      "condition": { "$": "local.adding" },
      "then": { "type": "RecordForm", "props": { "entity": "Book", "modal": true,
        "onSaved": [{ "$setLocal": "adding", "value": false }], "onCancel": [{ "$setLocal": "adding", "value": false }] } }
    } }
  ]
}
\`\`\`

- Put the space's own kind where this says \`Book\`, and its fields where it says \`title\`.
- **RecordForm draws every field and every link of the kind by itself**: a select as a list, a date as a
  date picker, a link to \`ImageBlock\` as a photo to choose, a link to another kind as a list of those
  records to pick from or make. (\`link\` on it is for canvases.)
- \`fields\` draws only those, in that order. \`values\` is what it opens holding, and what it was given is
  saved even where it is not drawn: on a book's own page, \`"fields": ["text", "photo"]\` with
  \`"values": { "$": "{ book: book.id }" }\` asks for the thought and knows the book.
- \`record\` is the id of a record to change instead of making one: it opens as the record stands and saves
  what was changed. \`title\` and \`saveLabel\` are its words.
- Every row has \`id\`, \`author\` (who made it) and \`createdAt\`.
- The \`meta.requires\` lists are filled in for you when the template is saved. Leave them out.

### Change a record with a button

\`\`\`json
{ "type": "we-button", "props": { "size": "sm", "variant": "outline",
  "onClick": { "$invoke": "record.update", "args": ["TaskBlock", { "$": "task.id" }, { "$": "{ status: 'done', dueDate: today() }" }] } },
  "children": ["Mark done"] }
\`\`\`

\`record.create\` takes the kind and its fields; \`record.delete\` the kind and the id, and asks first. A
button's words are its children. \`label\` is only what is read aloud for a button that is just an icon.

### One record on a page of its own, which can be edited

The list's button opens it, \`{ "$invoke": "navigation.navigate", "args": ["~/book", { "$": "{ query: { id: book.id } }" }] }\`,
and the page reads the id back from the address.

\`\`\`json
{ "type": "Column",
  "$localState": { "editing": { "type": "boolean", "initial": false } },
  "$queries": { "found": { "entity": "Book", "where": { "id": { "$": "navigation.params.id" } }, "include": { "photo": true } } },
  "props": { "width": "100%", "maxWidth": "720px", "mx": "auto", "p": "400", "gap": "300" },
  "children": [
    { "type": "$each", "props": { "items": { "$": "local.found" }, "as": "book" }, "children": [
      { "type": "we-image", "props": { "src": { "$": "book.photo.src" }, "alt": { "$": "book.title" }, "fit": "cover", "width": "100%", "aspectRatio": "3 / 2", "r": "surface" } },
      { "type": "we-text", "props": { "tag": "h1", "variant": "heading-lg" }, "children": [{ "$": "book.title" }] },
      { "type": "$if", "props": { "condition": { "$": "book.author in identity.ownDids" },
        "then": { "type": "we-button", "props": { "variant": "outline", "onClick": { "$setLocal": "editing", "value": true } }, "children": ["Edit"] } } },
      { "type": "$if", "props": { "condition": { "$": "local.editing" },
        "then": { "type": "RecordForm", "props": { "entity": "Book", "record": { "$": "book.id" }, "modal": true,
          "onSaved": [{ "$setLocal": "editing", "value": false }], "onCancel": [{ "$setLocal": "editing", "value": false }] } } } }
    ] },
    { "type": "$if", "props": { "condition": { "$": "answered(local.foundStatus) && count(local.found) == 0" },
      "then": { "type": "we-text", "props": { "color": "text-muted" }, "children": ["That book is not here any more."] } } }
  ]
}
\`\`\`

### Colour says something

\`\`\`json
{ "type": "we-badge", "props": { "tone": { "$": "task.dueDate < today() ? 'danger' : 'success'" } },
  "children": [{ "$": "task.dueDate < today() ? 'Late' : 'On time'" }] }
\`\`\`

### Dates

A \`date\` field holds \`YYYY-MM-DD\`, which compares and sorts as text: \`task.dueDate < today()\`,
\`today({ days: 7 })\` for a week from now. \`EventBlock.startDate\` holds a day and a time, so compare it
with \`iso(time(today()))\`. Show one with words, never as it is stored:

\`\`\`json
{ "type": "we-timestamp", "props": { "value": { "$": "task.dueDate" }, "weekday": "short", "day": "numeric", "month": "short" } }
\`\`\`

\`Calendar\` draws a month from \`events\` of \`{ date, label }\` (\`date\` may be either form). For a week,
list \`calendarWeek({ weekStartsOn: 1 })\`, whose rows are \`{ date, day, label, isToday }\`:

\`\`\`json
{ "type": "Grid", "props": { "width": "100%", "columns": 1, "gap": "200", "mdUpProps": { "columns": 7 } },
  "$queries": { "bookings": { "entity": "EventBlock" } },
  "children": [
    { "type": "$each", "props": { "items": { "$": "calendarWeek({ weekStartsOn: 1 })" }, "as": "day" }, "children": [
      { "type": "Column", "props": { "gap": "200", "p": "300", "r": "surface", "bg": { "$": "day.isToday ? 'accent-soft' : 'surface'" } }, "children": [
        { "type": "we-text", "props": { "variant": "label" }, "children": [{ "$": "\`\${day.label} \${day.day}\`" }] },
        { "type": "$each", "props": { "items": { "$": "local.bookings.filter(b, first(split(b.startDate, 'T')) == day.date)" }, "as": "booking" }, "children": [
          { "type": "we-text", "props": {}, "children": [{ "$": "booking.title" }] }
        ] },
        { "type": "$if", "props": { "condition": { "$": "count(local.bookings.filter(b, first(split(b.startDate, 'T')) == day.date)) == 0" },
          "then": { "type": "we-text", "props": { "color": "text-faint" }, "children": ["Free"] } } }
      ] }
    ] }
  ]
}
\`\`\`

### Numbers at the top, worked out from the records

\`\`\`json
{ "type": "Grid", "props": { "width": "100%", "columns": 2, "gap": "300", "mdUpProps": { "columns": 4 } },
  "$queries": { "jobs": { "entity": "TaskBlock" } },
  "children": [
    { "type": "Column", "props": { "gap": "100" }, "children": [
      { "type": "we-text", "props": { "variant": "heading-lg" }, "children": [{ "$": "count(local.jobs.filter(j, j.status != 'done' && j.dueDate && j.dueDate < today()))" }] },
      { "type": "we-text", "props": { "color": "text-muted" }, "children": ["overdue"] }
    ] }
  ]
}
\`\`\`

\`sum(local.gifts.map(g, g.amount))\` adds up. Draw a figure with \`we-number\`
(\`value\`) so thousands are marked, with the currency as text before it, and progress with \`we-progress-bar\` (\`value\`, \`max\`, \`label\`).

### Filter and search

\`\`\`json
{ "type": "Column", "props": { "width": "100%", "gap": "300" },
  "$queries": { "jobs": { "entity": "TaskBlock" } },
  "$localState": { "find": { "type": "string", "initial": "" }, "only": { "type": "string", "initial": "" } },
  "children": [
    { "type": "we-input", "props": { "placeholder": "Search", "value": { "$": "local.find" }, "onInput": { "$setLocal": "find", "value": { "$": "event.detail" } } } },
    { "type": "Row", "props": { "gap": "200", "wrap": true }, "children": [
      { "type": "$each", "props": { "items": { "$": "distinct(local.jobs.map(j, j.status))" }, "as": "status" }, "children": [
        { "type": "we-button", "props": { "size": "sm", "variant": { "$": "local.only == status ? 'solid' : 'outline'" },
          "onClick": { "$setLocal": "only", "value": { "$": "local.only == status ? '' : status" } } },
          "children": [{ "$": "\`\${status} (\${count(local.jobs.filter(j, j.status == status))})\`" }] }
      ] }
    ] },
    { "type": "$each", "props": { "items": { "$": "local.jobs.filter(j, (local.only == '' || j.status == local.only) && contains(lower(j.title), lower(local.find)))" }, "as": "job" },
      "children": [{ "type": "we-text", "props": {}, "children": [{ "$": "job.title" }] }] }
  ]
}
\`\`\`

### Records of one kind about a record of another

Give the second kind a **link** to the first (\`define_model\`'s \`links\`), never a text field holding an
id. Read both once on the page and pick out the ones for each row; a link holds the other record's id:

\`\`\`jsonc
// beside each book, with $queries { books: …, thoughts: { entity: 'Thought' } } on the page
{ "type": "we-text", "props": {}, "children": [{ "$": "\`\${count(local.thoughts.filter(t, t.book == book.id))} thoughts\`" }] }
\`\`\`

A button that makes one sets the link by id:

\`\`\`jsonc
{ "$invoke": "record.create", "args": ["Thought", { "$": "{ text: local.thought, book: book.id }" }] }
\`\`\`

To read a linked record's own fields, ask for it with the query: \`"include": { "photo": true }\`, then
\`book.photo.src\`. A link that is included is the record, so compare \`t.book.id\`.

### Who is on it: sign up, take a shift, RSVP

People taking part in a record are \`Involvement\` records, which any kind can have. Nobody types their
name: a press adds or removes the person pressing.

\`\`\`json
{ "type": "Column", "props": { "gap": "300" },
  "$queries": { "jobs": { "entity": "TaskBlock" }, "people": { "entity": "Involvement", "where": { "kind": "assignee" } } },
  "children": [
    { "type": "$each", "props": { "items": { "$": "local.jobs" }, "as": "job" }, "children": [
      { "type": "Row", "props": { "gap": "300", "ay": "center", "wrap": true }, "children": [
        { "type": "we-text", "props": {}, "children": [{ "$": "job.title" }] },
        { "type": "AvatarStack", "props": { "avatars": { "$": "local.people.filter(i, i.node == job.id).map(i, { image: find(identity.profiles, { did: i.agent }).avatar, hash: i.agent })" } } },
        { "type": "we-button", "props": { "size": "sm", "onClick": { "$invoke": "ops.core.setOwnInvolvement",
          "args": [{ "$": "{ node: job.id, kind: 'assignee', on: !(job.id in local.people.filter(i, i.agent in identity.ownDids).map(i, i.node)) }" }] } },
          "children": [{ "$": "job.id in local.people.filter(i, i.agent in identity.ownDids).map(i, i.node) ? 'Step back' : 'I’ll do it'" }] }
      ] }
    ] }
  ]
}
\`\`\`

**Votes** are the same thing with another \`kind\`. To put the most wanted first, count beside each record
and sort on the count:

\`\`\`jsonc
// with $queries { ideas: { entity: 'Idea' }, votes: { entity: 'Involvement', where: { kind: 'wants' } } }
{ "$": "sortBy(local.ideas.map(one, { idea: one, votes: count(local.votes.filter(v, v.node == one.id)) }), 'votes', 'desc')" }
\`\`\`

Each row is then \`{ idea, votes }\`. Give the two names different letters, as here: an inner \`filter(i, …)\`
inside \`map(i, …)\` hides the outer \`i\`. The examples have this whole as a part, **Suggest and vote**.

\`kind\` is one the space has: \`find_records\` with \`InvolvementType\` lists them, by \`slug\`, and
\`create_record\` adds one. How many places are left is the record's own number less the count of people.

### Deciding together

Make the rule with \`flow_save\`, then let people move a record through it. Agreeing and objecting are
votes, and the record moves by itself once the rule is met, so nothing here writes a status.

\`\`\`jsonc
// for each proposal, with a flow called Consent whose last step is Agreed
{ "type": "Row", "props": { "gap": "200" }, "children": [
  { "type": "we-button", "props": { "onClick": { "$invoke": "workflows.move", "args": ["Consent", { "$": "proposal.id" }, "Agreed"] } }, "children": ["I agree"] },
  { "type": "we-button", "props": { "variant": "outline", "onClick": { "$invoke": "workflows.reject", "args": ["Consent", { "$": "proposal.id" }, "Agreed"] } }, "children": ["I object"] }
] }
\`\`\`

\`workflows.byRecord[proposal.id]\` is a list, one row per flow the record is in: \`state\`, and \`asks\`, whose
rows say who is for (\`approvers\`), who is against (\`rejecters\`) and what is still needed (\`needs\`).
Past decisions are \`local.proposals.filter(p, find(workflows.byRecord[p.id], { workflow: 'Consent' }).state == 'Agreed')\`.
A record is in a flow from its first move, or from \`workflows.start\` with the flow and the record.

### On a phone

Write the phone first: the plain props are the phone's, and \`mdUpProps\` says what changes on a wide page
(\`"columns": 1\` with \`"mdUpProps": { "columns": 3 }\`, a smaller \`p\` and \`gap\`, a smaller heading). Give
a row of several things \`"wrap": true\`. Something that must stay wide, a timetable say, goes in a box with
\`"overflowX": "auto"\` and \`"width": "100%"\`, so it scrolls and the page does not.
`;
