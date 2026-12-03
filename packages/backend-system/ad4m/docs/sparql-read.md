# The SPARQL read

Each read of a WE record on ADAM is plain SPARQL through `perspective.querySparql`. This includes
the one-time read, the live read, the read of several classes and the read of a model class
(`findAll`, `findOne`, `query`). The model query of ADAM answers only the classes of the SDK.

The model classes of `@coasys/ad4m` still give the shape of each entity, make the instances from the
rows (`parseModelResult`) and do the writes.

| File                     | Job                                                            |
| ------------------------ | -------------------------------------------------------------- |
| `src/modelReads.ts`      | The reads of the model classes                                 |
| `src/sparqlRead.ts`      | The steps of a read, the walk from a parent, and the live read |
| `src/sparqlWhere.ts`     | The id query: `where`, `order`, page, parent, counts           |
| `src/sparqlRows.ts`      | The rows: fields, included records, counts, getters, content   |
| `src/readShape.ts`       | What a model class says about each field                       |
| `src/collectionOrder.ts` | The order of an ordered relation                               |
| `src/sparqlText.ts`      | The terms of a query                                           |
| `src/iris.ts`            | The IRIs and the prefixes. It is the only place with full IRIs |

The queries use `PREFIX` declarations and prefixed names (`rdf:`, `xsd:`, `ad4m:` for
`ad4m://ontology/`, `derived:` for `ad4m://derived/`).

## What ADAM gives

`querySparql` runs with the dataset rules of ADAM:

- The default graph holds only the admitted links: the proof is valid and the caller can see the
  link. A query adds no guard of its own.
- A link is a triple and a reifier: `?r rdf:reifies <<( s p o )>>`. The reifier holds `ad4m:author`
  (an IRI), `ad4m:timestamp` (`xsd:dateTime`), `ad4m:proofValid` and `ad4m:status`.
- A value is a typed literal: a simple string, `xsd:integer`, `xsd:decimal`, `xsd:double`,
  `xsd:boolean` or `rdf:JSON`. A link to another record is an IRI.
- `GRAPH derived:all { ?s a <Class> }` is the type index. The class IRI is the `targetClass` of the
  shape. An abstract class has its own entries.
- `derived:current` holds the value that wins for each single-valued field: the latest link.

A perspective with more than one owner uses `derived:shared` and `derived:current-shared`.

## The steps of a read

1. **The id query** selects `?s` from the type index. It adds:
   - the parent: one triple, or a property path (`+`) for a walk;
   - one `FILTER` with the `where` as a boolean expression, one `EXISTS` for each comparison;
   - one `OPTIONAL` for each sort key, with `GROUP BY ?s` and `MIN` or `MAX` of the key;
   - `?s` as the last order key, `LIMIT` and `OFFSET`.
2. **The hydration** reads the links of the selected ids, with the time and author of each link. It
   reads the type of each related record from the type index. Each `include` is one more hydration,
   for the members of that relation.
3. **The model class** of each row makes the instance.

### Newest and oldest first

A read of one class that is ordered by `createdAt` only has the form that an ordered index can
answer: the class marker with its time, and `ORDER BY DESC(MIN(?t))` or `ASC(MIN(?t))`. A read with
no `order` is oldest first.

### A limit for each anchor

`limitPerAnchor` and `levels` use `LATERAL`: the query of one anchor runs for each anchor. A walk
with levels goes breadth first. The bounds choose among all the records that the walk reaches. Then
the `where`, the `order` and the page apply to the records that it reached.

### Several classes

A read of several classes is a `UNION` of one pattern for each class. The order and the page apply
to the whole result. Each row says its class in `__subjectClass`.

### Counts and projections

A count of the members of a relation is `COUNT` with `GROUP BY` when SPARQL can express it: a walk,
or a `where` over a relation that names the class of its members. Other counts use the ids of the
members. A `where` over a relation with members of several classes asks each class that declares the
fields of the `where`.

The `where` and the `order` of an included relation are one id query over the members. The window
of each parent is cut from that result in the adapter.

## What the values mean

- **An absent value matches no comparison.** An empty string is absent. `exists` is the one operator
  that asks about absence. A `ne` or `nin` also requires that the field has a value.
- **`author`** of a record is the author of the reifier of the link that made it: the link of the
  class marker. For a class with no marker, it is the earliest link of the record. The `where`, the
  `order` and the row use this rule.
- **`createdAt`** (and `timestamp`) is the time of that link. **`updatedAt`** is the time of the latest
  link of the record.
- **A relation that a class does not declare** (for example `extractedFrom`) is read from the side
  that owns the link (`reverseReadsOf`).
- **An ordered relation** follows the `ad4m://collection_order` entries (`collectionOrder.ts`).
- **A field with a getter** is computed by one query with the `<Base>` of the getter bound to all the
  ids.
- **A field with a language** (`resolveLanguage`) asks the language for the content of each address.
  An address that the language cannot answer stays as it is until the next read.

## Live reads

A live read runs the same steps. It opens `perspective.liveSparql` for each query that it asks, and
uses it only as the signal of a change. The rows come from `querySparql`, because the updates of a
live query do not keep the order of its rows. A change starts the whole read again. The watches of
queries that the new read did not ask are disposed.

## Reads of the model classes

The app and its modules call the model classes through `@we/entities`: `findAll`, `findOne`,
`count`, `findAllAndCount`, `paginate` and `query`. The SDK reads in the same way from `get()`, from
`update` and after a `save()`. All of these end in two statics of `Ad4mModel`: `executeModelQuery`
and `query`. When the host makes the backend ports, `installSparqlReads` replaces the two with the
SPARQL reader. Thus the callers do not change.

- The two replaced statics are private to the SDK. A new version of the SDK must keep them. The test
  `tests/modelReads.test.ts` fails if it does not.
- `this` can be the stand-in of `@we/entities`. The replacement takes the class from the prototype,
  so it reads the metadata of the correct class.
- The read before a write uses the same path: the record of a write check (`writeChecks.ts`) and
  the record of a relation write (`relationWrites.ts`).
- `properties` is the same as `select`. The reader computes the getters and reads an untyped
  relation as polymorphic in each read, so `deepQuery` and `polymorphic` change nothing.
- `where: { author }` compares the author of the record only, also when the `where` names a property.
  The model query of ADAM also required that this author wrote the link of the property.
- A read by class name, a page cursor, a live count, `page`, `findAllOf` and `queryOf` are refused.
  WE does not call them.

### What stays on the SDK

The classes that the SDK declares keep the model query. WE reads two of them, in `workflowPort.ts`:
`FlowInstance` (through the record class of the SDK) and `FlowTransitionProposal`. The state of a
flow run is not in the links. ADAM computes it for each agent and gives it through `flowStates` and
`flowFired`.

## What the adapter refuses

A refused read fails with `ad4m SPARQL read: <reason>`. Nothing else answers it.

| Query                                                          | Reason                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| A comparison or a quantifier on a field that a getter computes | No link holds the value.                                     |
| A comparison, but not `exists`, on a `resolveLanguage` field   | The link holds an address. The language holds the content.   |
| A sort by one of those fields                                  | The same.                                                    |
| A `some` or `none` with a `where` over an untyped relation     | The class of the members, and so their fields, is not known. |
| A filtered count in a sort, over an untyped relation           | The same.                                                    |
| A sort by a path through an untyped relation                   | The same.                                                    |
| `sum`, `min`, `max`, `avg`                                     | WE does not offer them on this backend.                      |
| A relation with a filter and no getter                         | There is no query for the filter.                            |
| A field with a custom transform                                | The adapter cannot run it.                                   |
| A query option that the reader does not know                   | It would be ignored.                                         |

## Capabilities

`ad4mCapabilities` has all the comparison operators, boolean combinators, relation filters, scope
walks, `count`, sorts by several keys, relation paths and counts, offset pages and live reads. It
has no cursor pages. The conformance vectors of `@we/backend-conformance`
(`vectors/query/query.json`) run against an in-process SPARQL engine in `tests/sparqlRead.test.ts`,
the live ones included.

## Limits

- The hydration is `SELECT`, not `CONSTRUCT`: a constructed triple cannot also give the time and the
  author of its link.
- A read costs one query for the ids, one or two for the rows, and the same for each included
  relation. A getter field costs one more.
- A read on a model class costs the same queries as a read through the adapter. The model query of
  ADAM was one request.
- The feed scale test of the web app (`apps/we-web/e2e/feed-scale`) times the
  `perspective.modelQuery` calls of the page. The Feed no longer makes them, so the test cannot
  measure the Feed until it reads the SPARQL calls.
