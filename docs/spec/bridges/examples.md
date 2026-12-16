# Bridges: examples

_Informative._ Four bridges of the two kinds, written against this spec to test it: two systems with
data of their own (ATProto, a Holochain application), a store choosing its own layout (SQL), and a
graph store whose layout is the records' RDF reading. Nothing here is normative; where an example and the rules disagree, the
rules win.

## ATProto: a given schema

ATProto keeps each person's records in their own repository, as JSON documents in collections named
by NSID, validated by lexicons. A record is addressed `at://{did}/{collection}/{rkey}`, and refers to
another by that URI. Only a repository's owner can write to it.

The driver presents each record as an item: `container` its collection, `key` its record key,
`author` the repository's DID, `body` the record's JSON. It hears changes from a relay's event stream.

```json
{
  "bridge": "1",
  "id": "https://example.org/bridges/microblog",
  "driver": "atproto",
  "namespace": "https://example.org/microblog#",
  "entities": {
    "Post": {
      "properties": {
        "text": { "type": "string", "required": true },
        "langs": { "type": "json" }
      },
      "relations": {
        "replyTo": { "target": "Post", "cardinality": "one" },
        "replies": { "target": "Post", "cardinality": "many", "reverseOf": "replyTo" },
        "likes": { "target": "Like", "cardinality": "many", "reverseOf": "subject" }
      }
    },
    "Like": {
      "properties": {},
      "relations": { "subject": { "target": "Post", "cardinality": "one" } }
    }
  },
  "map": [
    {
      "type": "Post",
      "from": { "container": "app.bsky.feed.post" },
      "id": { "template": "at://{author}/{container}/{key}" },
      "createdAt": { "path": ["createdAt"] },
      "fields": {
        "text": { "path": ["text"] },
        "langs": { "path": ["langs"] },
        "replyTo": { "path": ["reply", "parent", "uri"] }
      }
    },
    {
      "type": "Like",
      "from": { "container": "app.bsky.feed.like" },
      "id": { "template": "at://{author}/{container}/{key}" },
      "createdAt": { "path": ["createdAt"] },
      "fields": { "subject": { "path": ["subject", "uri"] } },
      "writes": { "update": false }
    }
  ]
}
```

What it shows:

- **Relations held by their members.** A post's replies and likes are not on the post: each reply and
  each like names the post. Declared as reverse relations in the record types, they are read without
  the post's author writing anything, and liking someone's post writes only the liker's own item.
- **Ids are the system's own.** The id template gives the AT URI, so a record's id is the same in
  every engine and in every other ATProto application.
- **What it cannot do.** ATProto's reply reference also carries the root of the thread and a content
  hash (`reply.root`, `cid`). This mapping writes only `reply.parent.uri`, so a reply written through
  it is refused by readers that require the rest. A complete bridge reads the root through a driver
  function, or declares its writes as an operation ([Open question 2](README.md#open-for-the-shared-version)).

Guarantees it declares: `ownership: author`; `enforcement` of writes `reader` (a repository accepts
any record its owner writes; readers decide what counts); `atomicity: author` (one repository's
writes); `sequencer: false`; `merge: item`; `liveness: synced`; `deletion: request`;
`visibility: public`.

## SQL: a chosen layout

A bridge that stores records in a SQL database it owns chooses the layout itself: one table per
record type, one column per property, a column holding the member's key for a to-one relation, and a
join table per to-many relation.

```json
{
  "bridge": "1",
  "id": "https://example.org/bridges/sql-store",
  "driver": "sql",
  "map": [],
  "layout": {
    "from": { "container": "{type}" },
    "id": { "template": "urn:example:sql:{container}:{key}" },
    "fields": {
      "*property": { "path": ["{field}"] },
      "*one": { "path": ["{field}"], "ref": "key" },
      "*many": {
        "join": {
          "container": "{type}__{field}",
          "from": ["owner"],
          "to": ["member"],
          "ref": "key",
          "order": ["position"]
        }
      }
    }
  }
}
```

The driver's `install` makes the tables a new record type needs. Because the layout pushes every
field straight to a column, every query the driver's SQL compiler runs is answered natively.

Guarantees: `ownership: any`; `enforcement` `server` for everything (the database refuses);
`atomicity: system`; `sequencer: true`; `merge: lww`; `liveness: all`; `deletion: removal`;
`visibility: members`.

## A Holochain application: entries and links

A Holochain application keeps each person's writes on their own source chain, as **entries** of the
types the application defines, and connects them with **links** (a base, a target, a link type and a
tag), each written by whoever links. Only an entry's author can update or delete it, and every peer
validating the data applies the application's rules.

The driver presents an entry as an item (`container` its zome and entry type, `key` the hash of the
action that created it, `author` the key of the person who wrote it (an "agent key" in Holochain's terms), `body` the entry's fields as JSON, as last
updated) and each link as an item of its own (`container` its zome and link type, `key` the hash of
the action that created it, `body` `{ "base", "target", "tag" }`). For an application whose channels
hold their messages by links:

```json
{
  "bridge": "1",
  "id": "https://example.org/bridges/chat-happ",
  "driver": "holochain",
  "namespace": "https://example.org/chat#",
  "entities": {
    "Channel": {
      "properties": { "name": { "type": "string", "required": true } },
      "relations": { "messages": { "target": "Message", "cardinality": "many" } }
    },
    "Message": {
      "properties": { "content": { "type": "string", "required": true } },
      "relations": { "channel": { "target": "Channel", "cardinality": "one", "reverseOf": "messages" } }
    }
  },
  "map": [
    {
      "type": "Channel",
      "from": { "container": "chat:Channel" },
      "id": { "template": "urn:example:chat:{key}" },
      "fields": {
        "name": { "path": ["name"] },
        "messages": {
          "join": { "container": "chat:ChannelToMessage", "from": ["base"], "to": ["target"], "ref": "key" }
        }
      }
    },
    {
      "type": "Message",
      "from": { "container": "chat:Message" },
      "id": { "template": "urn:example:chat:{key}" },
      "fields": { "content": { "path": ["content"] } }
    }
  ]
}
```

What it shows:

- **A membership belongs to whoever adds it.** Posting in somebody else's channel creates a message
  and a link, both the poster's own; the channel's entry is not touched. A mapping that held
  `messages` on the channel's entry could not be written back by anybody but the channel's author.
- **Ids from keys.** Both types use one template over the creating action's hash, so a link's `base`
  and `target` resolve with `ref: "key"`.

Guarantees: `ownership: author`; `enforcement` `peer` for every write (validators refuse what breaks
the application's rules, and warn others); `atomicity: author` (one call's writes to the writer's
chain); `sequencer: false`; `merge: multi` (two updates of one entry both stand); `liveness: synced`;
`deletion: request`; `visibility: members`.

## A graph store: records as their RDF reading

A graph store holds signed links: `(source, predicate, target)`. Its driver presents each node with
links as an item: `container` the graph, `key` the node's IRI, `body` an object of each predicate it
holds links under to the list of their targets, oldest first.

A graph store that holds records as their [RDF reading](../records/rdf.md) is a bridge with this
layout:

```json
{
  "bridge": "1",
  "id": "https://example.org/bridges/graph",
  "driver": "graph",
  "functions": ["graph-literals"],
  "map": [],
  "layout": {
    "from": {
      "container": "graph",
      "where": { "http://www.w3.org/1999/02/22-rdf-syntax-ns#type": "{typeIri}" }
    },
    "fields": {
      "*property": {
        "path": ["{fieldIri}"],
        "single": "last",
        "read": { "$": "literalValue(value)" },
        "write": { "$": "literal(value)" }
      },
      "*one": { "path": ["{fieldIri}"], "single": "last" },
      "*many": { "path": ["{fieldIri}"] }
    }
  }
}
```

- `single: "last"` reads a property's newest link, the rule a graph store applies when one property
  has been written several times.
- `literalValue` and `literal` are driver functions: a graph store encodes a value as a literal IRI
  its own way, and only its driver knows how.
- Membership is by `rdf:type`. A store that marks each type with a predicate of its own (a flag link)
  maps that type explicitly, with the flag in `from.where`, and the create that writes the flag
  follows from the same condition ([Create](mapping.md#create)).

A store that recognises records with no type link at all, by the shape of their links, maps each type
with a `from.where` of its required predicates (`{ "p": { "exists": true } }` for each), which reads
the records the same way.
