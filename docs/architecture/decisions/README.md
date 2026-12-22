# Decisions

The choices every later change has to respect, one file each. A record says what was decided, why,
what lost, and what would make it worth reopening — so the next person to propose the alternative
finds the argument already made, instead of making it again.

Architecture docs describe how the system works; a record says why it is not some other way. Reasoning
local to one package stays where it is: that package's README, its `CONVENTIONS.md`, and its comments.

## The records

Newest first.

| Date       | Decision                                                                                                                                                      | Status                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 2026-12-22 | [Connect runs in the web app's own page and origin](2026-12-22-connect-runs-in-the-apps-own-page.md)                                                          | Accepted                                    |
| 2026-12-15 | [WE holds people to a space's rules only where the backend enforces them](2026-12-15-rules-are-held-only-where-the-backend-enforces-them.md)                  | Accepted                                    |
| 2026-11-30 | [Agent context is AGENTS.md only, split by folder](2026-11-30-agent-context-is-agents-md-split-by-folder.md)                                                  | Accepted                                    |
| 2026-11-23 | [A write of several records is a declared operation, not store code](2026-11-23-compound-writes-are-declared-operations.md)                                   | Accepted                                    |
| 2026-10-25 | [A space's policy is an allow-list held in the space, and judged where every write passes](2026-10-25-a-space-policy-is-an-allow-list-judged-at-the-write.md) | Accepted; narrowed by the 2026-12-15 record |
| 2026-10-25 | [A space's own model is stored once, in the form its backend uses, and read back as a manifest](2026-10-25-a-space-model-is-stored-once.md)                   | Accepted                                    |
| 2026-10-23 | [A theme is three tiers over three registries, and a person's display needs win over it](2026-10-23-theme-tiers-registries-and-modes.md)                      | Accepted                                    |
| 2026-10-20 | [A template is stored whole, and addressed by node id, with no section index](2026-10-20-templates-stored-without-a-section-index.md)                         | Accepted                                    |
| 2026-10-12 | [Working notes are kept outside the repo](2026-10-12-working-notes-outside-the-repo.md)                                                                       | Accepted                                    |
| 2026-04-15 | [AI features run through the node](2026-04-15-ai-through-the-node.md)                                                                                         | Accepted                                    |
| 2026-04-10 | [How agent context is discovered](2026-04-10-ai-context-discovery.md)                                                                                         | Accepted; output since split by folder      |
| 2026-04-02 | [Template storage: one blob and a stored index](2026-04-02-template-storage.md)                                                                               | Superseded by the 2026-10-20 record         |
| 2026-03-26 | [JSON schemas as the app definition layer](2026-03-26-json-schemas-as-the-app-layer.md)                                                                       | Accepted; operators since replaced          |

## When a decision gets a record

All three:

1. **It constrains more than one package**, or the shape of the whole system.
2. **It rejected a tempting alternative** — one somebody would reasonably propose again. If nobody would
   suggest the opposite, it is a description, not a decision.
3. **The reasoning is not visible from the code.** The code says what; a record says why not.

Most PRs make no such decision. A few a month is the expected rate; many more means the bar has
slipped. A PR that does make one adds the record in the same PR — the template's "Docs kept in sync"
list asks.

## Format

`YYYY-MM-DD-slug.md`, dated the day it was decided. Short — most fit on one screen — and linking to
the doc or code that carries the detail rather than repeating it:

```markdown
# <the decision, as a statement>

**Status:** Accepted | Superseded by [<record>](file) — <date>

**Decision.** One or two sentences.

**Why.** The reasoning.

**Rejected.** Each alternative, and why it lost.

**Revisit when.** What would make this worth reopening.
```

A decision that is overturned keeps its file: change its status to name the record that replaced it,
so the history reads in order. One that a later record narrows says so in its status too. Add every
new record to the table above.

The four records dated before 2026-10 predate this format; they are longer, and kept as they were
written, with a status note where the code has moved on.
