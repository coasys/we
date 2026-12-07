# One connector, and the choice of AD4M's layer: why WE stays backend-neutral

There is a simpler arrangement than the one on this map: make WE an AD4M app and nothing else, and let AD4M's specs be the specs for everything. One runtime, one data model, one set of specs, and less to keep in step. This page sets out why the map proposes something else.

In short: AD4M and WE connect to outside systems in almost the same way. An AD4M Language and a WE backend are both connectors: something that takes a system's data and answers for it. Written once against the shared specs (Records, Query and Bridges), one connector can work under both. So the real question for a community is not "WE or AD4M", but whether it wants **AD4M's layer**: one identity across apps, signed provenance and a local copy of its data. Some communities will want that layer, and some already have their own. WE stays backend-neutral so that this remains a choice rather than a requirement.

## The shape: an hourglass

```
   apps      WE   AD4M apps   a semantic browser   …
               \       |          |               /
   waist      Records · Query · Bridges  (+ shared specs)
               /       |          |               \
   systems   AD4M   a database   NextGraph   ATProto …
```

The internet works this way: many applications and many networks, with one small protocol in the middle that both sides speak. So does the web, with many browsers and many servers meeting in HTTP and HTML, and code editors, which meet many programming languages in one protocol (LSP). In each case a small shared middle turns N times M pairs of integrations into N plus M implementations, and lets either side grow without asking the other.

The waist is deliberately thin. It holds only what every app and every backend means the same way: what a record and a record type are, how data is asked for, and how another system's data maps into records. Everything else stays where it is richest: AD4M's agent layer in AD4M, WE's templates, themes and spaces in WE.

## Two plug points that do the same job

Each project has a place where outside systems plug in.

**AD4M's Language interface.** A Language gives AD4M access to a system's data. It can:

- sync a shared perspective, as link diffs, through any transport;
- mount a system's records as a perspective, from the record shapes and a snapshot of the records;
- answer queries itself, "without requiring a full local replica", from a remote store. This one is specified but is not yet how model queries run: today they run against AD4M's local store.

**WE's backend contract.** A backend gives WE a system's data. It answers Records and Query natively (an in-memory store evaluates a query directly, and a SQL store compiles it to SQL), and it runs the same conformance suite as every other backend. A backend's known gaps are listed with it and expected to fail, so a green run means its answers match apart from those (AD4M's live run still lists a few).

These are the same job. Today each is written separately, so connecting a database, NextGraph or ATProto would mean writing the connector twice, once for each project, each in its own way. The **Bridges** spec removes that duplication: a mapping from a system's data to records, written as data, plus a small driver. A bridge written once can be loaded as an AD4M Language or as a WE backend.

What that needs:

- **from AD4M:** model queries that can be handed to a Language and answered there, through the query capability its Language spec already describes, instead of always copying the data in first;
- **from WE:** a backend contract that can load a bridge, so a backend for another system is a mapping plus a driver rather than a full adapter.

## AD4M's layer: what it adds

Going through AD4M adds a layer between an app and the systems underneath. That layer is what AD4M is for, and for many communities it is exactly what they need:

- **One identity across apps and devices.** An agent's DID and keys go with them into every AD4M app.
- **Signed provenance.** Every link carries its author, a timestamp and a signature made with the agent's key, so who wrote what survives any transport, server or copy.
- **A local copy.** A neighbourhood is held locally, so it works offline and answers queries fast.
- **Neighbourhoods.** Shared perspectives kept in sync through any link language.
- **Social DNA.** Shapes, flows and, once built, governance that every peer judges for itself.
- **Every other AD4M app on the same data.**

There are three ways to run that layer:

| Way to run AD4M                | What it takes                                     | What it gives                                                                                                                                      |
| ------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed                      | an executor on the user's device                  | everything, with peer-to-peer sync over Holochain                                                                                                  |
| Hosted                         | an account on someone's node                      | everything, with the host holding the agent's node                                                                                                 |
| In the browser tab (in review) | nothing to install: it runs inside the app's page | a lighter layer: neighbourhoods sync through a link server rather than Holochain, there is no Prolog or AI yet, and storage depends on the browser |

Running in the browser removes what used to be the main cost of AD4M: having to install or host anything at all. It does not change what the layer is.

## When a community would not want it

AD4M's layer is the right default for a community with no system of its own, and the common ground for one spread across several. It is a poor fit for one that already has the same things in another form, because the layer is then added on top of them rather than instead of them:

- **a second identity,** beside the one the system already has;
- **a second layer of signatures,** where the system already signs what is written;
- **a second copy of the data,** in AD4M's store, beside the system's own;
- **AD4M's model over the system's own,** with its structures turned into links and its sync into link diffs.

The second identity and the second copy are what the people in a community feel: another login and set of words to keep, and the question of which copy is true. The extra signatures and the change of model fall on its developers. Linking identities, which AD4M plans, would take away the second login, provided the identity a person already has stays first and AD4M recognises it rather than replacing it. It would not take away the second copy.

Five cases:

| Community                            | AD4M's layer?                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| A new community with no system yet   | **Yes**                                                                               |
| A community across several systems   | **Yes**: the most complete common ground across them                                  |
| A NextGraph group                    | **Mostly no**                                                                         |
| A Bluesky (ATProto) community        | **No**: a bridge, or with Spaces a backend; AD4M beside it for encrypted private work |
| An institution with its own database | **Usually no**                                                                        |

- **A new community with no system yet** gets identity, provenance, sync and a local copy all at once, and, once the browser executor (in review) lands, with nothing to install.
- **A community across several systems,** with some members on Bluesky, its shared files on NextGraph and a partner's database, has no one identity or record of who wrote what that covers all of them. AD4M's layer is one way to that common ground, and the most complete: one identity for each person across every system, and the same signed provenance whichever system the data came from, with sync and shared rules on top. A community can also assemble part of it itself, with identity proofs that link each person's accounts (as Keyoxide does) and bridges between the systems, but without a shared copy, sync or rules. Either way, here the second identity and copy are not duplicates of something the community has, but the one thing it lacks.
- **A NextGraph group** already has a local-first RDF store with SPARQL, signed commits, end-to-end encryption, capability-based permissions and its own identity. NextGraph is a peer of AD4M: a different answer to the same problem. Through AD4M its data would sit in two stores, under two identities and two layers of signatures, with its CRDT documents flattened into link diffs. Directly under WE, records become NextGraph documents and queries run as SPARQL on NextGraph's own store.
- **A Bluesky (ATProto) community** already has `did:plc` identities, signed repositories, Lexicon-typed records, and index services (AppViews) for queries, at a scale no local copy could hold. Its public data fits a bridge, which reads posts and follows in as records and writes the person's own records back to their repository. With ATProto Spaces (in beta), a group can also keep its own records, and that makes it a backend candidate too. Each record still has one writer, so shared records such as a task anyone can move are built from each member's writes, as AD4M builds them from links. AD4M's layer would duplicate what it has, except where ATProto stops: Spaces are access control only, so a group whose private work must stay unreadable to its hosts could keep that work in an AD4M neighbourhood beside its ATProto data.
- **An institution with its own database** has a system of record it must keep, often in one place for legal reasons. A copy in AD4M would be a second source of truth. Directly under WE, queries run on its database.

The direct path's demand is still mostly unproven: the SQL and Holochain backends that pass WE's suite today are our own experiments, and no outside project has asked for one yet. The case for it rests on communities like the last three, and on not tying everything to one implementation.

## Why WE stays neutral, then

If WE ran only on AD4M, the communities in the last three rows could use WE only by taking on AD4M's layer as well, whether or not they want it. Keeping WE backend-neutral keeps that a choice:

- **A community decides about AD4M's layer on its merits,** not because the app it wants requires it. Many will choose it; those that already have its equivalent need not duplicate it.
- **No single implementation everything depends on.** With WE on AD4M only, every WE user depends on one executor, one team's capacity and one release cycle, and that executor signs as the agent with full authority. The backend contract is the insurance, and most of its cost is already paid: the contract exists, and other backends pass its suite.
- **The specs get a second implementation.** A spec with one implementation describes that implementation, quirks included. W3C asks for two independent implementations before a specification becomes a standard for exactly this reason. Every backend that passes WE's suite tests the same core AD4M implements.

## How the two help each other

- **Connectors are written once.** A bridge to a database, NextGraph or ATProto serves both projects, instead of each connecting the same system its own way.
- **A community can start where its data is.** It can use WE on the system it already has, and take on AD4M's layer later, as a move of data rather than a rewrite of its app, because the record types, queries and templates are the same.
- **AD4M gains apps it would not otherwise reach.** Any app that speaks Records and Query can use an AD4M node, not only apps written for AD4M's client.
- **Each feeds the core what it does best.** AD4M brings provenance, signatures and agent identity, which is what Verifiable authorship is about, and its Signed Expression already meets it. WE brings record types, operations and policy as people author them.
- **Neither blocks the other.** WE can ship without waiting for an AD4M release, and AD4M can change its internals without breaking WE, as long as both pass the core's tests. Today WE pins AD4M by exact commit, so changes on the two sides have to be paired by hand.
- **Partners who will not adopt AD4M can still adopt the specs and WE,** such as funded European stacks built on NextGraph. Every one that does is a step towards the ideas AD4M stands for.

## The case for merging, and the answer to it

The case for making WE an AD4M app is real, and running AD4M in the browser makes it stronger:

- **Fewer layers.** One runtime and one data model are simpler to build, explain and maintain, and the team is small.
- **AD4M is about to be as easy to try as anything else.** Once the executor runs in the browser tab (in review), there is nothing to install, so the cost of AD4M no longer keeps anyone away from WE.
- **AD4M already varies what sits underneath.** Languages let it run over many transports, and now on several targets, so WE gets that variety through AD4M.
- **Neutrality puts a translation between WE and AD4M.** WE writes policy and workflows in its own form, and its AD4M adapter turns them into AD4M's, where a WE built only on AD4M would write AD4M's form directly. Each translation has to keep up when either side's format changes.

The answers:

- **The layer, not the install, is the question.** Running in the browser makes AD4M cheap to run. It does not make its identity, signatures and copy of the data right for a community that already has its own.
- **Languages and targets vary where AD4M runs, not who implements the specs.** The browser executor is the same code built for another target. A web that depends on a single implementation of its runtime is a platform, not a web.
- **The waist is thin on purpose,** and the shared specs are levels a backend says it supports, not a floor everyone sinks to.
- **The translation connects; it doesn't duplicate.** Policy written in WE is stored as AD4M's own rules, and AD4M enforces it once its governance lands, as it already runs flows. WE's own check is the enforcement for backends that have none, and for AD4M until then: it refuses a denied write before the write reaches AD4M, though only in WE, since other clients writing to the same neighbourhood are not held to it. Once AD4M enforces the rules itself, WE's check only previews what the network would refuse, and the Policy spec's test vectors keep the two in agreement.
- **AD4M stays first.** It is WE's default and best-supported backend, and the one everything is tried on first.

## What this asks of each project

- **Of the specs:** a thin waist with test vectors both sides run; Bridges written as the one way to connect another system; and a home both projects own, rather than one project's repository.
- **Of AD4M:** its model query as a binding of Query; queries that can be answered by a Language rather than always from a local copy; and Languages that can load bridges.
- **Of WE:** the backend contract as the only way WE reaches a backend, able to load bridges; a plain statement, for every feature, of how strong it is with each backend; and AD4M's own features used wherever AD4M is the backend.
