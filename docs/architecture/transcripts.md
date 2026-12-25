# Transcripts

What a call's transcript **is**, as data — written down because several packages read this shape and
nothing enforces any of it.

## The shape

```
CollectionBlock                    ← one call's transcript
  kind: 'call'                     ← what sort of collection this is
  mode: 'feed'                     ← many agents append here; never reconcile
  children:  [TextBlock, …]        ← the utterances, in order
                each carries: text, author (who said it), createdAt
                and `thread`: every reply typed to it, at any depth
  participants: [did, …]           ← who was present, including people who never spoke
  ↑ a response to the node the call was about, through `we://response` (WeNode.responses), and in
    that node's thread — or, for a call about nothing, a child of the space collection
```

A reply to a line is a child of nothing: it answers the line and is in the line's `thread`. So the
whole transcript is the call's children plus their threads, read as one page with
`include: { thread: true }` — the transcript panel, the Feed, the interpretation gather and the watch's
SPARQL all read it that way. See `docs/architecture/relations.md`.

Created by `@we/module-call`, which owns `CALL_KIND` in its `protocol.ts`; the utterances inside it are
written by `@we/module-transcribe`.

## The three behaviours that are not in the shape

- **The record is created when the call starts**, and it _is_ the call's identity: the call id is
  `call:<recordId>`, published on the call's presence activity. That is what lets a space hold
  several calls at once, and what gives a live call somewhere to keep its interpretation targets before
  anybody has spoken.
- **Nothing deletes an empty one.** A call somebody opened and closed leaves a record behind, and
  that is deliberate: telling "nobody spoke" from "I cannot see what they said" needs a view of the
  whole call, which under a partition no agent has. The Cards route folds them away instead
  (`showEmptyCalls`), which is a display decision and reversible.
- **Utterances are batched at roughly 1000 characters**, not one block per sentence. One block per
  utterance would be truer to the source and writes a record per breath.

There used to be a fourth, and its absence is the point: the record was created by whoever spoke
first, so two agents speaking at once made two transcripts of one meeting. That race was fought with
an election among the recorders and a timeout for an elected creator who might never speak, and it
still had a documented partition failure. Creating the record before the call is announced removes
the thing there was to disagree about.

## Attribution needs no diarization

Each agent transcribes **only their own microphone**, so a block's `author` _is_ the speaker. That
is why the shape carries no speaker field: the one it would hold is already on every record.

The limit that follows: attribution is per _agent_, so two people sharing one laptop's microphone
land under one name. Real diarization is a different problem and this shape does not pretend to
solve it.

`participants` exists because attribution alone cannot say who was _there_. A transcript showing
that somebody was present and silent is a different and more honest artefact than one that simply
omits them.

## `mode: 'feed'` is load-bearing

A machine-written collection with no `mode` reads as legacy, which makes `reconcileBlocks` willing
to delete children it did not author — **other agents' utterances**. Any new transcript-shaped
collection must set it.

## Who reads this shape

None of the readers can import the constant from the module that writes it: `templates → modules` and
`modules → modules` are both sideways edges (see `package-conventions.md`), so each spells `'call'`
itself.

| Reader                                         | What it does                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@we/module-transcribe`'s panel                | the live transcript, drilled down from the collection                                                                                                                                               |
| `CardsView/CallsList`                          | a finished meeting, with its findings                                                                                                                                                               |
| `CardsView/Header`                             | starts a call, which creates the collection                                                                                                                                                         |
| `@we/module-feed`                              | calls in the feed, with their lines                                                                                                                                                                 |
| the host's `interpretation/transcriptTurns.ts` | the lines and their threads, as turns for an interpretation pass                                                                                                                                    |
| `views/RecordPage`                             | one call's own page, at `/record/CollectionBlock?kind=call&id=<id>`                                                                                                                                 |
| Coasys call page's Transcript pane             | the Feed on the call, with Export in its own header; a side pane beside the page's main view (the call's media or its canvas; over the canvas the call's floating stage shows people in its corner) |
| `@we/module-graph`'s fragments                 | styles a call node on a graph                                                                                                                                                                       |
| `modules.transcribe.exportTranscript`          | writes a `.txt` with real speaker names                                                                                                                                                             |

Other code only recognises a call, by its `kind`: the graph view and its canvas, the canvas expander, the
workshop template, the Coasys cartridge, and the host's evidence subjects and record links. A change to
the kind's name reaches those too. Find them all by searching for `kind: 'call'`, `kind == 'call'` and
`'data.kind': 'call'`.

That duplication is deliberate rather than tolerated. The alternative — a shared kind registry — is the
wrong shape: a free-text `kind` on a generic container is a symptom, and the answer is a declared content
type (a manifest plus fragments), not a lookup table of magic strings. Until then, this page is the
contract, and a change to the shape means changing every reader above.

## Reading it

Drill down from the collection, and include each line's thread — the replies are there, not among
the children:

```ts
{
  $query: {
    entity: 'TextBlock',
    scope: { anchor: 'CollectionBlock', via: 'children', anchorId: <collection id> },
    order: { createdAt: 'desc' },  // the newest page, turned back the right way up when drawn
    limit: <window>,
    include: { thread: true },     // every reply to each line, at any depth
  }
}
```

Then `threadLines({ rows, newestFirst })` (lent to templates as `transcribeThreadLines`) flattens the threads in, sorts by when each line was said,
and gives each reply the quote of what it answers. The transcript panel reads exactly this, windowed
by `modules.transcribe.transcriptShown`; see `Panel.schema.ts`.
