# Many apps, many backends: why WE stays backend-neutral

There is a simpler arrangement than the one on this map: make WE an AD4M app and nothing else, and let AD4M's specs be the specs for everything. One runtime, one data model, one set of specs, and less to keep in step. This page sets out why the map proposes something else, and why it is better for AD4M as well as for WE.

In short: AD4M is a place many apps can connect to, and WE is a place many backends can connect to. The neutral core specs, Records and Query, are the narrow waist between the two. Data written through one path reads the same through the other, so a project can come in through whichever path suits it, and move later without starting again.

## The shape: an hourglass

```
   apps      WE   AD4M apps   a semantic browser   …
               \       |          |               /
   waist        Records · Query  (+ shared specs)
               /       |          |               \
   backends  AD4M   a SQL store   Holochain   NextGraph …
```

The internet works this way: many applications and many networks, with one small protocol in the middle that both sides speak. So does the web, with many browsers and many servers meeting in HTTP and HTML, and code editors, which meet many programming languages in one protocol (LSP). In each case a small shared middle turns N times M pairs of integrations into N plus M implementations, and lets either side grow without asking the other.

Two things follow for us:

- **AD4M is a backend under the waist,** and the one that does the most: identity, signed data, peer-to-peer sync, neighbourhoods, social DNA. Apps built for AD4M keep talking to it through its own client, which is richer than the waist and always will be.
- **WE is an app above the waist,** and the one that does the most there: templates, themes, modules, bundles, spaces and the tools to build them. Backends connect to it through its backend contract, which every backend proves against the same conformance suite.

The waist is deliberately thin. It holds only what every app and every backend means the same way: what a record and a record type are, and how data is asked for. Everything else stays where it is richest.

## Two valid paths

A project that wants to join this ecosystem has two ways in. Neither is a fallback.

### Through AD4M

The project builds an AD4M app, or connects its storage or network as an AD4M Language.

What it gains:

- agent identity, keys and signed provenance on every write, without building any of it;
- peer-to-peer neighbourhoods, kept in sync without a server;
- social DNA: shapes, flows and, once built, governance judged by every peer;
- every other AD4M app, working on the same data;
- WE as well, since WE runs on AD4M.

What it costs:

- every user needs an AD4M executor, their own or a hosted one: a separate runtime with its own install and upgrades;
- its data takes AD4M's form: links in perspectives, with AD4M's encoding;
- a system that already has its own storage, identity or network has to be wrapped as a Language, and its own guarantees sit underneath AD4M's rather than beside them.

### Directly into WE

The project implements WE's backend contract, which for its data means Records and Query, and passes the conformance suite.

What it gains:

- WE's whole app layer on its existing storage: spaces, templates, themes, modules, bundles and AI tools;
- no new runtime: its database, service or network stays as it is, with its own hosting, identity and operations;
- a small, testable contract: a SQL backend and a Holochain backend each pass the suite today;
- data that already means what AD4M's data means, through the same core specs, so it can be bridged or moved later.

What it costs:

- AD4M's agent-centric guarantees, unless its own system has them: no signed provenance, no peer-to-peer neighbourhoods, and, once AD4M's governance is built, no policy judged on every replica;
- WE's rules are only as strong as the backend under them; where a backend cannot enforce a policy, WE checks it in its own client, which holds only while every writer runs WE;
- other AD4M apps do not see its data unless it is bridged in.

### Who would choose which

| A project that…                                                    | Would likely choose      |
| ------------------------------------------------------------------ | ------------------------ |
| wants communities to own their data with no server in the middle   | AD4M                     |
| wants signed, attributable data and peer-to-peer sync from day one | AD4M                     |
| wants its data shared with other agent-centric apps                | AD4M                     |
| already runs a database or a hosted service its users trust        | WE directly              |
| has a network of its own (Holochain, NextGraph, Solid, ATProto)    | WE directly, or a bridge |
| must keep data in one place for legal or institutional reasons     | WE directly              |
| wants a quick local or in-browser start, with no install           | WE directly, then AD4M   |

The last row matters most. Many communities will not start with a peer-to-peer runtime: they start where they are. A neutral WE lets them start there and still be on the path to AD4M.

## How the two paths help each other

**WE is an on-ramp to AD4M.** A community that starts on a hosted database uses the same record types, queries and templates it would use on AD4M. Moving to AD4M later is a move of data, not a rewrite of its app. If WE only ran on AD4M, the executor would be the price of trying WE at all, and many would never try.

**Two implementations make the specs real.** A spec with one implementation describes that implementation, quirks included. W3C asks for two independent implementations before a specification becomes a standard for exactly this reason. Every backend that passes WE's suite tests the same core AD4M implements, so ambiguities show up as failing tests rather than as surprises years later.

**AD4M gains apps it would not otherwise reach.** Through the waist, any app that speaks Records and Query can use an AD4M node, not only apps written against AD4M's client. A semantic browser, an analytics tool or another project's app could read and write AD4M neighbourhoods without learning AD4M.

**Each side feeds the core what it does best.** AD4M brings provenance, signatures and agent identity, which is what Verifiable authorship is about, and its Signed Expression already meets it. WE brings record types, operations and policy as people author them. The core grows from both, and neither project's quirks become everyone's.

**A connector is written once.** Bridges map another system's data into records. A bridge written for ATProto, a database or a Holochain app runs on both sides, instead of each project connecting the same system its own way.

**Neither blocks the other.** WE can ship a feature without waiting for an AD4M release, and AD4M can change its internals without breaking WE, as long as both still pass the core's tests. Today WE pins AD4M by exact commit, so changes on the two sides have to be paired by hand.

**The living web stays a web.** Partners who will not adopt the AD4M runtime, such as funded European stacks built on NextGraph or communities on ATProto, can still adopt the specs and WE. Every one of them that does is a step towards the ideas AD4M stands for, rather than a competitor to them.

## The case for merging, and the answer to it

The case for making WE an AD4M app is real:

- **Fewer layers.** One runtime and one data model are simpler to build, explain and maintain, and the team is small.
- **AD4M already varies what sits underneath.** Languages let AD4M run over Holochain, IPFS and others, so WE gets that variety through AD4M without a second layer.
- **A neutral layer can sink to the lowest common denominator,** giving up what makes AD4M distinctive.

The answers:

- **Languages vary the storage and transport, not the node.** Every path still runs through one executor, one perspective model and one rule engine. A web that depends on a single implementation of its runtime is a platform, not a web.
- **The cost is mostly paid.** WE's backend contract exists, AD4M is one backend behind it, and other backends already pass the suite. Merging would undo a separation that works.
- **The waist is thin on purpose.** It holds only what both mean the same way. Everything distinctive about AD4M stays in AD4M, and the shared specs are levels a backend says it supports, not a floor everyone sinks to.
- **AD4M stays first.** It is WE's default and best-supported backend, and the one the core is most closely modelled on. Being neutral is about who can implement the specs, not about WE preferring anyone else.

## What this asks of each project

- **Of the specs:** keep the waist thin, give it test vectors both sides run, and have a home both projects own, rather than one project's repository.
- **Of AD4M:** make its model query a binding of Query and its subject classes a binding of Records, and run the core's tests. AD4M's own richer client stays as it is.
- **Of WE:** keep the backend contract the only way WE reaches a backend, say for every feature how strong it is with each backend, and keep AD4M as the backend everything is tried on first.
