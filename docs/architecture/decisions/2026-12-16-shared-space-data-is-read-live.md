# Anything another member or device can change in a space is read live

**Status:** Accepted

**Decision.** A store that shows data a space shares — its record types, the classes its apps
brought, its workflows, which roles fill an app's slots — follows that data for as long as the space is
open. A read made once, when the space opens, is for what only this agent writes.

**Why.** A bundle set up by one member reaches every other member as links. A store that read at open
showed the other member nothing until they reloaded: no record types, no workflows, no sections of
the app. Which reads were once-only was an accident of how each store was first written.

**How.** Through the mechanism a store already has for a collection of records — a live query,
followed with `followLive` (`shared/followLive.ts`) — where the shared data is records (`PolicyStore`'s
wirings). Where it is the shape of a model or a workflow, which no record query reads, the backend
ports announce the change (`SchemaPort.watchSchemas`, `WorkflowPort.watchDefinitions`; in AD4M one
live SPARQL question per predicate the install writes — for a workflow, the register's two and every
predicate `SHACLFlow` stores a definition with, taken from the engine's own lists, so an edit of a
rule alone is heard) and the store reads again
(`shared/watchSchemas.ts`): reads never overlap, a read for a space that was left is dropped, and the
watch is released with the space. A watch hears only what changes after it opens, so it reads once as it
opens (through the same serialized path) for a change that landed between the store's own read and
that; it is started whether or not the store's first read succeeded. The AD4M workflow port drops its
kept definitions before it announces, so the read that follows is not answered from them. `WorkflowStore` reads each workflow's definition without waiting on the others, so the newest read
started for a name is the one it holds: an older read of the same workflow that finishes later is
dropped. A backend with one writer omits the method; the in-memory backend
has one writer and carries neither watch (a test that needs one wraps the port).

A space's schemas are watched once: by `DatasetStore`, which reads the classes again and counts each
re-read in `schemasRevision`. `ShapeStore` does not watch; it reloads its models, quietly, when that
revision changes. A changed class list and the revision are written in one batch, so a dependent
reads once per announced change.

**Rejected.** Polling on a timer: it reads when nothing changed and is late when something did.
Re-running the whole space open on a change: it flashes the loading state and replaces the class
registry the adopted shapes hang on.

**Revisit when.** The executor offers a single subscription for "this perspective's schema changed",
which would replace the question-per-predicate.
