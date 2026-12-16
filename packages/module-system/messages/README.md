# @we/messages

What a line of conversation is, and how one is drawn. The call transcript (`@we/module-transcribe`) and
the Feed (`@we/module-feed`) both show messages, and a module may not depend on a module, so what they
share lives here. It is a library, not a module: it contributes nothing to the app on its own.

## What it exports

| Export                         | What it is                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `messageLine(options)`         | The schema for one line: who, when, the line it answers, the words, Reply and Edit       |
| `threadLines({ rows })`        | Lines and their replies as one list in time order, each reply with a quote of its parent |
| `repliesInclude()`             | The query `include` that brings each line's whole thread with it                         |
| `lineContent(row)`             | A line's text and marks as blocks to draw, with links found                              |
| `SPOKEN`, `TYPED`, `CORRECTED` | How a line arrived, as stored in its `source`                                            |
| `sourceAfterEdit(was)`         | `CORRECTED` for a spoken line that was edited, otherwise `undefined`: leave it as it is  |

A list calls `messageLine` with the name it binds each line to and the store its actions are on:

```ts
messageLine({ as: 'line', actions: 'modules.feed', surface: 'feed', relative: true });
```

## Changing it

- **A fix to how a line looks goes here**, so both lists get it. What differs between them is an option.
- **No store of its own.** Reply and Edit call `startReply` and `editUtterance` on the store named by
  `actions`, so a module that draws lines publishes both.
- **A line with an empty `id` is still being written.** It offers neither Reply nor Edit, because both
  name the line by its id.
- **A call held about a line is not a reply.** `threadLines` leaves it out of the thread.

How a transcript is stored is in [Transcripts](../../../docs/architecture/transcripts.md).

## Testing

```bash
pnpm --filter @we/messages test
pnpm validate:schemas
```

The second checks the modules that draw these lines. The package has no build step: its exports point at
`src/`.
