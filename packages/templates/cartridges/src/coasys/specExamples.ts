/**
 * A short example of each spec, for the map's panel: what the thing the spec defines looks like when
 * written down. Taken from the spec's own text and cut to fit the panel; the spec is where the whole of
 * it is. A JSON example must parse (`specMap.test.ts`), so an edit cannot leave one broken.
 *
 * Laid out for reading, not as a formatter would: a small object stays on one line, a line breaks
 * between members rather than inside one, and no line is longer than {@link EXAMPLE_WIDTH}, which fits
 * the panel at the width it opens at without scrolling sideways (also held by the test).
 *
 * Keyed as the map keys a spec: `<family>:<id>`.
 */
export interface SpecExample {
  /** What the example shows, as a line above it. */
  label: string;
  language: 'json' | 'turtle' | 'sparql' | 'typescript';
  code: string;
}

/** The longest line an example may have, in characters. */
export const EXAMPLE_WIDTH = 56;

export const SPEC_EXAMPLES: Record<string, SpecExample[]> = {
  'we:records': [
    {
      label: 'A record type',
      language: 'json',
      code: `{
  "version": "1",
  "namespace": "https://example.org/tasks#",
  "entities": {
    "Task": {
      "properties": {
        "title": { "type": "string" },
        "status": {
          "type": "string",
          "options": ["todo", "doing", "done"]
        }
      },
      "relations": {
        "assignee": {
          "target": "Person",
          "cardinality": "one"
        }
      }
    }
  }
}`,
    },
    {
      label: 'A record of it',
      language: 'json',
      code: `{
  "id": "urn:uuid:7b0c…",
  "type": "Task",
  "author": "did:key:z6Mk…",
  "createdAt": "2026-12-01T09:30:00Z",
  "title": "Write the onboarding guide",
  "status": "doing",
  "assignee": "urn:uuid:41d2…"
}`,
    },
    {
      label: 'The same record, read as RDF',
      language: 'turtle',
      code: `<urn:uuid:7b0c…>
  rdf:type        tasks:Task ;
  dcterms:creator <did:key:z6Mk…> ;
  dcterms:created "2026-12-01T09:30:00Z"^^xsd:dateTime ;
  tasks:title     "Write the onboarding guide" ;
  tasks:status    "doing" ;
  tasks:assignee  <urn:uuid:41d2…> .`,
    },
  ],
  'we:query': [
    {
      label: 'Open tasks, newest first, with who is on each',
      language: 'json',
      code: `{
  "entity": "Task",
  "where": { "status": { "not": "done" } },
  "order": { "createdAt": "desc" },
  "limit": 20,
  "include": { "assignee": true }
}`,
    },
    {
      label:
        'In SPARQL: the tasks, each with its assignee’s id (the annex, simplified; the included record is a second read)',
      language: 'sparql',
      code: `SELECT ?r ?assignee WHERE {
  ?r rdf:type/rdfs:subClassOf* tasks:Task .
  OPTIONAL { ?r dcterms:created ?t }
  OPTIONAL { ?r tasks:assignee ?assignee }
  FILTER EXISTS {
    ?r tasks:status ?s FILTER(?s != "done")
  }
}
ORDER BY (!BOUND(?t)) DESC(?t)
LIMIT 20`,
    },
  ],
  'we:operations': [
    {
      label: 'A declared write: a board and its columns',
      language: 'json',
      code: `{
  "description":
    "A board, with a column for each one given.",
  "params": {
    "title": { "type": "string", "required": true },
    "columns": {
      "type": "list",
      "description": "Each { key, title }"
    }
  },
  "steps": [
    { "create": {
      "as": "board",
      "entity": "CollectionBlock",
      "fields": {
        "kind": "board",
        "title": { "$": "title" }
      }
    } },
    { "forEach": {
      "in": { "$": "columns" },
      "as": "col",
      "key": { "$": "col.key" },
      "steps": [
        { "create": {
          "as": "column",
          "entity": "CollectionBlock",
          "fields": {
            "kind": "column",
            "title": { "$": "col.title" }
          }
        } },
        { "link": {
          "entity": "CollectionBlock",
          "id": { "$": "board.id" },
          "relation": "children",
          "target": { "$": "column.id" }
        } }
      ]
    } }
  ],
  "returns": { "$": "board.id" }
}`,
    },
  ],
  'we:bridges': [
    {
      label: "Another system's posts, read as records",
      language: 'json',
      code: `{
  "bridge": "1",
  "driver": "atproto",
  "entities": {
    "Post": {
      "properties": { "text": { "type": "string" } }
    }
  },
  "map": [
    {
      "type": "Post",
      "from": { "container": "app.bsky.feed.post" },
      "id": {
        "template": "at://{author}/{container}/{key}"
      },
      "fields": { "text": { "path": ["text"] } }
    }
  ]
}`,
    },
  ],
  'we:workflows': [
    {
      label: 'A review: a task needs one approval to be done',
      language: 'json',
      code: `{
  "name": "review",
  "entities": ["Task"],
  "states": [
    { "name": "doing" },
    { "name": "in-review" },
    {
      "name": "done",
      "requires": [
        {
          "kind": "approvals",
          "count": 1,
          "from": {
            "entity": "Involvement",
            "agentField": "person",
            "where": { "kind": "reviewer" },
            "recordField": "node"
          }
        }
      ]
    }
  ],
  "transitions": [
    { "from": "doing", "to": "in-review" },
    { "from": "in-review", "to": "done" }
  ]
}`,
    },
  ],
  'we:policy': [
    {
      label: 'Who may do what in a space',
      language: 'json',
      code: `{
  "format": 1,
  "permissions": [
    {
      "action": "*.create",
      "by": ["member"],
      "except": [{ "role": "muted" }]
    },
    {
      "action": "*.delete",
      "by": ["author", { "role": "moderator" }]
    },
    {
      "action": "Task.edit",
      "by": ["member"],
      "when": { "change": { "only": ["status"] } }
    }
  ]
}`,
    },
  ],
  'we:template': [
    {
      label: 'A list of open tasks, drawn from a query',
      language: 'json',
      code: `{
  "type": "Column",
  "props": { "gap": "200" },
  "children": [
    {
      "type": "$each",
      "props": {
        "items": {
          "$query": {
            "entity": "Task",
            "where": { "status": { "not": "done" } }
          }
        },
        "as": "task"
      },
      "children": [
        {
          "type": "we-text",
          "children": [{ "$": "task.title" }]
        }
      ]
    }
  ]
}`,
    },
  ],
  'we:host-contracts': [
    {
      label: 'A template names the contracts it reads…',
      language: 'json',
      code: `"requires": { "contracts": ["navigation"] }`,
    },
    {
      label: '…and reads a member of one',
      language: 'json',
      code: `{
  "type": "we-text",
  "children": [{ "$": "navigation.currentPath" }]
}`,
    },
  ],
  'we:host-functions': [
    {
      label: 'A template names a catalog…',
      language: 'json',
      code: `"requires": { "functions": ["calendar"] }`,
    },
    {
      label: '…and calls its functions by name',
      language: 'json',
      code: `{ "$": "calendarMonth({ month: '2026-12-01' })" }`,
    },
  ],
};

/**
 * Examples for the map's cards by the card's own key (`p:…`), where the card is not a spec of a family
 * (WE's extensions, the contracts, AD4M's new chapters) or says something its family's spec does not:
 * a neutral card shows the neutral form, not WE's. Held to the same rules as {@link SPEC_EXAMPLES}.
 */
export const CARD_EXAMPLES: Record<string, SpecExample[]> = {
  /*
    The neutral specs, written as they would optimally be: the neutral JSON (JSON-LD) first, so the
    form people write is also data any RDF reader can take, then the same thing in each native format
    it maps to (RDF and SHACL, SPARQL, ODRL, RML, an AD4M flow). Record types and fields are named by IRI,
    so two implementations mean the same field, and the words are the family's, not one project's
    ("type", not WE's "entity"). Namespaces are placeholders until the family's shared one is decided.
  */
  'p:records': [
    {
      label: 'A record type',
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/records/v1",
  "@id": "https://example.org/tasks#Task",
  "properties": {
    "title": { "type": "string", "required": true },
    "status": {
      "type": "string",
      "options": ["todo", "doing", "done"]
    }
  },
  "relations": {
    "assignee": {
      "to": "https://example.org/people#Person",
      "cardinality": "one"
    }
  }
}`,
    },
    {
      label: 'A record of it, as every implementation answers',
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/records/v1",
  "id": "urn:uuid:7b0c…",
  "type": "https://example.org/tasks#Task",
  "author": "did:key:z6MkhaX…",
  "createdAt": "2026-12-06T10:00:00Z",
  "title": "Write the brief",
  "status": "doing",
  "assignee": "urn:uuid:41d2…"
}`,
    },
    {
      label: 'The same record type, as RDF and SHACL',
      language: 'turtle',
      code: `tasks:Task a rdfs:Class, sh:NodeShape ;
  sh:property [
    sh:path tasks:title ;
    sh:datatype xsd:string ;
    sh:minCount 1 ; sh:maxCount 1 ] ,
  [ sh:path tasks:status ;
    sh:datatype xsd:string ; sh:maxCount 1 ;
    sh:in ( "todo" "doing" "done" ) ] ,
  [ sh:path tasks:assignee ;
    sh:class people:Person ;
    sh:nodeKind sh:IRI ; sh:maxCount 1 ] .`,
    },
  ],
  'p:query': [
    {
      label: 'Open tasks, newest first, with who is on each',
      language: 'json',
      code: `{
  "type": "https://example.org/tasks#Task",
  "where": { "status": { "not": "done" } },
  "order": { "createdAt": "desc" },
  "limit": 20,
  "include": { "assignee": true }
}`,
    },
    {
      label:
        'In SPARQL: the tasks, each with its assignee’s id (the annex, simplified; the included record is a second read)',
      language: 'sparql',
      code: `SELECT ?r ?assignee WHERE {
  ?r rdf:type/rdfs:subClassOf* tasks:Task .
  OPTIONAL { ?r dcterms:created ?t }
  OPTIONAL { ?r tasks:assignee ?assignee }
  FILTER EXISTS {
    ?r tasks:status ?s FILTER(?s != "done")
  }
}
ORDER BY (!BOUND(?t)) DESC(?t)
LIMIT 20`,
    },
  ],
  'p:operations': [
    {
      label: 'A declared operation: a task, assigned',
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/operations/v1",
  "name": "tasks.assign",
  "params": {
    "title": { "type": "string", "required": true },
    "person": { "type": "id", "required": true }
  },
  "errors": { "untitled": "A task needs a title." },
  "steps": [
    { "check": {
        "condition": { "$": "trim(title) != ''" },
        "error": "untitled" } },
    { "create": {
        "as": "task", "type": "tasks:Task",
        "fields": { "title": { "$": "title" } } } },
    { "link": {
        "id": { "$": "task.id" },
        "relation": "tasks:assignee",
        "target": { "$": "person" } } }
  ],
  "returns": { "$": "task.id" }
}`,
    },

    {
      label: 'The same operation, read as RDF',
      language: 'turtle',
      code: `_:op op:name "tasks.assign" ;
  op:param
    [ sh:path param:title ;
      sh:datatype xsd:string ; sh:minCount 1 ] ,
    [ sh:path param:person ; sh:minCount 1 ] ;
  op:errors [ op:code "untitled" ;
    op:message "A task needs a title." ] ;
  op:writes
    [ op:type tasks:Task ; op:verb op:create ] ,
    [ op:type tasks:Task ; op:verb op:add ;
      op:relation tasks:assignee ] .`,
    },
  ],
  'p:policy': [
    {
      label: 'Members, but not the muted, may create tasks',
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/policy/v1",
  "@id": "urn:uuid:5e1a…",
  "permissions": [
    {
      "action": "create",
      "type": "https://example.org/tasks#Task",
      "by": ["member"],
      "except": [{ "role": "muted" }]
    }
  ]
}`,
    },
    {
      label: 'The same policy, as ODRL',
      language: 'turtle',
      code: `<urn:uuid:5e1a…> a odrl:Set ;
  odrl:profile pol: ;
  odrl:permission [
    odrl:action pol:create ;
    odrl:target [ a odrl:AssetCollection ;
      odrl:source <urn:uuid:dataset…> ;
      odrl:refinement [
        odrl:leftOperand rdf:type ;
        odrl:operator odrl:eq ;
        odrl:rightOperand tasks:Task ] ] ;
    odrl:assignee [ a odrl:PartyCollection ;
      odrl:source pol:members ;
      odrl:refinement [
        odrl:leftOperand pol:actor ;
        odrl:operator odrl:isNoneOf ;
        odrl:rightOperand ( roles:muted ) ] ] ] .`,
    },
  ],
  'p:workflows': [
    {
      label: 'States, the moves between them, and what one needs',
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/workflows/v1",
  "name": "review",
  "types": ["https://example.org/tasks#Task"],
  "states": [
    { "name": "doing" },
    { "name": "in-review" },
    { "name": "done",
      "requires": [
        { "approvals": 1 }
      ] }
  ],
  "moves": [
    { "from": "doing", "to": "in-review" },
    { "from": "in-review", "to": "done" },
    { "from": "in-review", "to": "doing" }
  ]
}`,
    },

    {
      label: 'The same workflow, as an AD4M flow',
      language: 'typescript',
      code: `const flow = new SHACLFlow("review", "tasks://");
flow.inputTypes = ["Task"];

flow.addState({ name: "doing", value: 0 });
flow.addState({ name: "in-review", value: 1 });
flow.addState({
  name: "done", value: 2,
  consensusRule: { n: 1 }, // one approval
});

flow.addTransition({ actionName: "Submit",
  fromState: "doing", toState: "in-review",
  actions: [] });
flow.addTransition({ actionName: "Approve",
  fromState: "in-review", toState: "done",
  actions: [] });
flow.addTransition({ actionName: "Send back",
  fromState: "in-review", toState: "doing",
  actions: [] });`,
    },
  ],
  'p:bridges': [
    {
      label: "Another system's posts, read as records",
      language: 'json',
      code: `{
  "@context": "https://example.org/ns/bridges/v1",
  "name": "bluesky-posts",
  "driver": "atproto",
  "map": [
    {
      "type": "https://example.org/social#Post",
      "from": { "container": "app.bsky.feed.post" },
      "id": {
        "template": "at://{author}/{container}/{key}"
      },
      "fields": { "text": { "path": ["text"] } }
    }
  ]
}`,
    },

    {
      label: 'The same mapping, as RML',
      language: 'turtle',
      code: `<#Posts> a rr:TriplesMap ;
  rml:logicalSource [
    rml:source "app.bsky.feed.post" ;
    rml:referenceFormulation ql:JSONPath ;
    rml:iterator "$" ] ;
  rr:subjectMap [
    rr:template
      "at://{author}/{container}/{key}" ;
    rr:class social:Post ] ;
  rr:predicateObjectMap [
    rr:predicate social:text ;
    rr:objectMap [ rml:reference "text" ] ] .`,
    },
  ],
  'p:authorship': [
    {
      label: 'A write with its proof, as W3C Data Integrity',
      language: 'json',
      code: `{
  "@context": [
    "https://w3id.org/security/data-integrity/v2"
  ],
  "data": { "…": "the write" },
  "proof": {
    "type": "DataIntegrityProof",
    "cryptosuite": "eddsa-jcs-2022",
    "created": "2026-12-06T10:00:00Z",
    "verificationMethod": "did:key:z6Mk…#z6Mk…",
    "proofPurpose": "assertionMethod",
    "proofValue": "z58DAdFfa9SkqZMVPxAQp…"
  }
}`,
    },
  ],
  'p:we:query': [
    {
      label: 'A query in a template: the rows a list draws',
      language: 'json',
      code: `{
  "type": "$each",
  "props": {
    "as": "task",
    "items": {
      "$query": {
        "entity": "Task",
        "where": {
          "assignee": { "$": "local.person" }
        },
        "order": { "createdAt": "desc" },
        "when": { "$": "local.person" }
      }
    }
  }
}`,
    },
  ],
  'p:we:themes': [
    {
      label: 'A theme: settings, not a stylesheet (Coasys, trimmed)',
      language: 'json',
      code: `{
  "id": "coasys-theme",
  "name": "Coasys",
  "overrides": {
    "accentHue": 160,
    "saturation": 60,
    "neutralHue": 278,
    "surfaceRadius": "20px",
    "controlRadius": "999px",
    "polarity": "dark",
    "roles": {
      "page": "oklch(18.5% 0.04 278)",
      "accent": "oklch(85% 0.12 160)"
    }
  }
}`,
    },
    {
      label: 'What a template names instead: roles',
      language: 'json',
      code: `{
  "type": "Column",
  "props": { "bg": "surface", "p": "500" },
  "children": [{
    "type": "we-text",
    "props": { "color": "text-muted" },
    "children": ["Drawn in whatever theme is on"]
  }]
}`,
    },
  ],
  'p:we:modules': [
    {
      label: 'A module: who it is and what it contributes',
      language: 'typescript',
      code: `export const pollsModule = defineModule({
  manifest: {
    id: 'polls',
    name: 'Polls',
    icon: 'chart-bar',
  },
  contributes: {
    entities: { manifest: POLLS_MANIFEST },
    parts: {
      pollCard: {
        node: pollCard,
        label: 'Poll',
        inputs: { block: { /* … */ } },
      },
    },
    blocks: [{ entity: 'Poll', card: 'pollCard' }],
    views: [pollsView],
  },
});`,
    },
    {
      label: 'A template asking for it by name',
      language: 'json',
      code: `{
  "meta": {
    "name": "Polls",
    "requires": { "modules": ["polls"] }
  }
}`,
    },
  ],
  'p:we:bundles': [
    {
      label: 'A bundle: a whole app as data (trimmed)',
      language: 'json',
      code: `{
  "format": "we-bundle",
  "formatVersion": 2,
  "id": "coasys",
  "version": "1.0.0",
  "name": "Coasys",
  "app": { "…": "the frame around every space" },
  "templates": [{ "id": "space", "…": "…" }],
  "themes": [{ "id": "coasys-theme", "…": "…" }],
  "recordTypes": [{ "name": "Task", "…": "…" }],
  "operations": { "core.makeBoard": { "…": "…" } },
  "workflows": [{ "name": "review", "…": "…" }],
  "starters": [{ "…": "how a new space starts" }]
}`,
    },
  ],
  'p:we:backend': [
    {
      label: 'The contract, trimmed to its parts',
      language: 'typescript',
      code: `export interface BackendPorts {
  selfId: () => string | undefined;
  agentSession: AgentSessionPort;
  lifecycle: DatasetLifecyclePort;
  schemas: SchemaPort;
  profiles: ProfileDirectoryPort;
  ephemeral: EphemeralPort;
  livePool: LivePool;
  workflows?: WorkflowPort;
  identity?: IdentityPort;
  languageModel?: LanguageModelPort;
  // … call, transcription, interpretation,
  // agents, models, references, runtime
}`,
    },
  ],
  // AD4M's cards, from the ad4m repository's code, tests and docs.
  'p:coasys:01': [
    {
      label: "A person's profile, signed by one of their devices",
      language: 'json',
      // From the ad4m repository: rust-executor/src/identity/resolver.rs:2906
      code: `{
  "author": "did:scid:coasys:1:QmRr6vq…",
  "timestamp": "2026-11-20T10:14:02.381Z",
  "data": {
    "did": "did:scid:coasys:1:QmRr6vq…",
    "directMessageLanguage": "lang://dm",
    "perspective": { "links": [] }
  },
  "proof": {
    "key": "did:key:z6MkoLDHstjf…",
    "signature": "9f3c…",
    "record": {
      "version": 1763633642381,
      "anchor": 3,
      "sig": "z28xPz1J…"
    }
  }
}`,
    },
  ],
  'p:coasys:02': [
    {
      label: 'A language, addressed by the hash of its code',
      language: 'json',
      // From the ad4m repository: docs-src/pages/jsdoc/README.md:133
      code: `{
  "name": "social-context",
  "address": "QmZ1mkoY8nLvpxY3Mizx…",
  "author": "did:key:zQ3shkkuZLvq…",
  "templated": false,
  "templateSourceLanguageAddress": null,
  "templateAppliedParams": null,
  "possibleTemplateParams": [
    "uuid", "name", "description"
  ],
  "sourceCodeLink": "https://github.com/…"
}`,
    },
    {
      label: 'Same code, new parameters, new hash',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/neighbourhoods.mdx:200
      code: `// The template's code hash stays the source;
// the copy gets its own address.
const linkLanguage =
  await ad4m.languages.applyTemplateAndPublish(
    templates[0].address,
    JSON.stringify({
      uuid: "unique-id-123",
      name: "My Team Sync",
    })
  );
linkLanguage.address; // "Qm…"`,
    },
  ],
  'p:coasys:03': [
    {
      label: "A person's log starts: one master, two devices",
      language: 'json',
      // From the ad4m repository: ad4m-identity-core/vectors/log.json:5
      code: `{
  "format": "coasys/1",
  "scid": "QmRr6vq8rZSbrmxT9tpk…",
  "seq": 0,
  "prev": null,
  "op": "incept",
  "kind": "human",
  "master": "z6Mkpuq56j9kNo4Y…",
  "next": "QmYGaczyoimbrQLj…",
  "add": [
    { "id": "d1", "sign": "z6MkoLD…",
      "enc": "z6LSoKs…" },
    { "id": "d2", "sign": "z6MkkesF…",
      "enc": "z6LSc4s…" }
  ],
  "proof": ["…signed by m0, d1 and d2"]
}`,
    },
  ],
  'p:coasys:04': [
    {
      label: "An app's capability request",
      language: 'json',
      // From the ad4m repository: core/src/agent/Agent.ts:195
      code: `{
  "appName": "My First ADAM App",
  "appDesc": "This is my first app here.",
  "appDomain": "ad4m.dev",
  "capabilities": [
    {
      "with": {
        "domain": "perspective",
        "pointers": ["*"]
      },
      "can": ["READ", "SUBSCRIBE"]
    }
  ]
}`,
    },
    {
      label: "An identity grant: a bot key's scope",
      language: 'json',
      // From the ad4m repository: ad4m-identity-core/vectors/log.json:88
      code: `{
  "format": "coasys/1",
  "scid": "QmRr6vq8rZSbrmxT9tpk…",
  "seq": 2,
  "prev": "QmbtyNNC6sTJRt8j…",
  "op": "scope",
  "key": "d3",
  "can": ["read"],
  "expires": 1900000000,
  "proof": ["…signed by the master, m0"]
}`,
    },
  ],
  'p:coasys:05': [
    {
      label: 'Resolving a DID at a version',
      language: 'typescript',
      // From the ad4m repository: tests/js/tests/identity.test.ts:308
      code: `const did = "did:scid:coasys:1:QmRr6vq…";

// The person as of log seq 1
const v1 = await ad4m.identity.resolve(
  \`\${did}?versionId=1\`
);
v1.didDocumentMetadata.nextVersionId; // "2"

// One key, as it stood at seq 1
const m = await ad4m.identity.resolve(
  \`\${did}?versionId=1#d2\`
);
m.verificationMethod.id; // \`\${did}#d2\``,
    },
    {
      label: 'The DID document it returns (trimmed)',
      language: 'json',
      // From the ad4m repository: docs-src/identity/did-scid-coasys-1.md:310
      code: `{
  "id": "did:scid:coasys:1:QmRr6vq…",
  "verificationMethod": [
    {
      "id": "#d1",
      "type": "Multikey",
      "publicKeyMultibase": "z6MkoLDHstjf…"
    },
    {
      "id": "#d3",
      "type": "Multikey",
      "publicKeyMultibase": "z6Mkmu4QQQaj…",
      "coasys:bot": {
        "can": ["read"], "expires": 1900000000
      }
    }
  ],
  "authentication": ["#d1"],
  "capabilityInvocation": ["#d3"]
}`,
    },
  ],
  'p:coasys:06': [
    {
      label: 'A signed link',
      language: 'json',
      // From the ad4m repository: docs-src/pages/perspectives.mdx:260
      code: `{
  "author": "did:key:zQ3shv5VUAbt…",
  "timestamp": "2023-06-21T14:47:48.935Z",
  "data": {
    "source": "did:key:zQ3shv5VUAbt…",
    "predicate": "sioc://likes",
    "target": "literal:ad4m"
  },
  "proof": {
    "key": "#zQ3shNWd4bg67ktT…",
    "signature": "…"
  }
}`,
    },
    {
      label: 'Links with their author, in SPARQL',
      language: 'sparql',
      // From the ad4m repository: core/src/model/query-sparql.ts:474
      code: `PREFIX rdf:<http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX ad4m:<ad4m://ontology/>

SELECT ?source ?predicate ?target ?author
WHERE {
  ?source ?predicate ?target .
  ?r rdf:reifies <<( ?source ?predicate ?target )>> .
  ?r ad4m:author ?author ;
     ad4m:timestamp ?timestamp .
}
ORDER BY DESC(?timestamp)`,
    },
  ],
  'p:coasys:07': [
    {
      label: 'A subject class, as a model',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/developer-guides/model-classes.mdx:17
      code: `@Model({ name: "Recipe" })
class Recipe extends Ad4mModel {
  @Property({ through: "recipe://name" })
  name: string = "";

  @HasMany({ through: "recipe://ingredient" })
  ingredients: string[] = [];
}

await Recipe.register(perspective);`,
    },
    {
      label: 'The SHACL shape it generates (trimmed)',
      language: 'turtle',
      // From the ad4m repository: core/src/shacl/SHACLShape.ts:411
      code: `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix ad4m: <ad4m://> .

<recipe://RecipeShape>
  a sh:NodeShape ;
  sh:targetClass <recipe://Recipe> ;
  sh:property [
    a sh:PropertyShape ;
    sh:name "name" ;
    sh:path <recipe://name> ;
    sh:datatype xsd:string ;
    sh:maxCount 1 ;
    ad4m:setter "[{\\"action\\":\\"setSingleTarget\\",…}]"
  ] ;
  sh:property [
    a <ad4m://CollectionShape> ;
    sh:name "ingredients" ;
    sh:path <recipe://ingredient> ;
    ad4m:relationKind "hasMany"
  ] .`,
    },
  ],
  'p:ad4m:model-query': [
    {
      label: 'Asking for instances, through Ad4mModel',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/developer-guides/model-classes.mdx:879
      code: `const recipes = await Recipe.findAll(perspective, {
  where: {
    category: "MainCourse",
    rating: { gt: 4 }
  },
  order: { createdAt: "DESC" },
  limit: 5
});`,
    },
    {
      label: 'A model query as the executor reads it',
      language: 'json',
      // The ModelQuery interface of the Coasys spec's Subject Classes, section 7.9.
      code: `{
  "className": "recipe://Recipe",
  "where": {
    "category": "MainCourse",
    "rating": { "gt": 4 },
    "comments": {
      "some": { "author": "did:key:z6Mk…" }
    }
  },
  "include": { "comments": { "limit": 3 } },
  "order": { "createdAt": "DESC" },
  "limit": 5,
  "after": "",
  "count": true
}`,
    },
  ],
  'p:coasys:08': [
    {
      label: 'An expression URL, read through the client: nothing resolves it inside fetch() yet',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/expressions.mdx:85
      code: `// <language address>://<expression address>
const url = await ad4m.expression.create(
  { text: "My first post!" },
  "QmSocialApp123" // the language's hash
);

const expression = await ad4m.expression.get(url);
expression.proof.valid; // checked on the way in`,
    },
  ],
  'p:coasys:09': [
    {
      label: 'A signed signal to one member, by DID',
      language: 'typescript',
      // From the ad4m repository: tests/js/tests/neighbourhood.ts:597
      code: `const nh = perspective.getNeighbourhoodProxy();

const link = new LinkExpression();
link.author = aliceDID;
link.timestamp = new Date().toISOString();
link.data = new Link({
  source: "alice", target: "bob",
  predicate: "signal",
});
link.proof = new ExpressionProof("sig", "key");

await nh.sendSignal(bobDID, new Perspective([link]));`,
    },
  ],
  'p:coasys:10': [
    {
      label: 'A diff a link language syncs',
      language: 'json',
      // From the ad4m repository: bootstrap-languages/server-link-language/tests/integration.test.ts:260
      code: `{
  "additions": [
    {
      "author": "did:key:z6MkhaX…",
      "timestamp": "2026-11-20T10:14:02.381Z",
      "data": {
        "source": "test://first",
        "predicate": "test://p",
        "target": "test://t"
      },
      "proof": {
        "signature": "…",
        "key": "did:key:z6MkhaX…#primary"
      }
    }
  ],
  "removals": []
}`,
    },
    {
      label: 'Sharing a perspective as a neighbourhood',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/tutorial/2-neighbourhood-publish.mdx:76
      code: `const meta = new Perspective();
const url =
  await ad4m.neighbourhood.publishFromPerspective(
    myPerspective.uuid,
    uniqueLinkLanguage.address,
    meta
  );
// => "neighbourhood://Qm123456789abcdef"

await ad4m.neighbourhood.joinFromUrl(url);`,
    },
  ],
  'p:coasys:11': [
    {
      label: 'A signed expression',
      language: 'json',
      // From the ad4m repository: docs-src/pages/expressions.mdx:43
      code: `{
  "author": "did:key:zQ3shv5VUAbt…",
  "timestamp": "2023-06-21T14:47:48.935Z",
  "data": "Hello World!",
  "proof": {
    "key": "#zQ3shNWd4bg67ktT…",
    "signature": "…"
  }
}`,
    },
    {
      label: 'A Data Integrity proof, as log events carry it',
      language: 'json',
      // From the ad4m repository: ad4m-identity-core/vectors/log.json:24
      code: `{
  "type": "DataIntegrityProof",
  "cryptosuite": "eddsa-jcs-2022",
  "verificationMethod":
    "did:scid:coasys:1:QmRr6vq…#m0",
  "proofPurpose": "assertionMethod",
  "domain": "coasys:kel",
  "proofValue": "z28xPz1J552EkkFi…"
}`,
    },
  ],
  'p:ad4m:flows': [
    {
      label: 'A flow definition',
      language: 'typescript',
      // From the ad4m repository: tests/js/tests/model/flow-task-handover.test.ts:178
      code: `const flow = new SHACLFlow("TaskFlow", "handover://");
flow.inputTypes = ["HandoverTask"];
flow.consensusRule = { n: 1 };

flow.addState({ name: "Ready", value: 0 });
flow.addState({ name: "InReview", value: 2 });
flow.addState({
  name: "Done",
  value: 3,
  requires: [{
    className: "HandoverReviewNote",
    linkedTo: "base",
    count: { min: 1 },
  }],
  consensusRule: { n: 2 },
});
flow.addTransition({ actionName: "Accept",
  fromState: "InReview", toState: "Done",
  actions: [] });`,
    },
    {
      label: 'A run moving by two votes',
      language: 'typescript',
      // From the ad4m repository: tests/js/tests/model/flow-task-handover.test.ts:374
      code: `await p.addFlow("TaskFlow", flow);
const run = await FlowInstance.start(
  p, "TaskFlow", task.id
);

// Alice proposes: one vote of two, nothing fires
const a = await run.proposeTransition("Done");
a.derivedState; // "InReview"

// Bob presses the same button: quorum, it fires
const b = await bobRun.proposeTransition("Done");
b.outcomes[0].toState; // "Done"`,
    },
  ],
  'p:ad4m:languages': [
    {
      label: 'What a language implements (trimmed)',
      language: 'typescript',
      // From the ad4m repository: ad4m-ldk/js/src/defineLanguage.ts:135
      code: `interface LanguageSpec {
  name: string;
  init(): Promise<void>;
  interactions?(address: Address): unknown[];

  expression?: ExpressionCapability;
  commit?: PerspectiveCommitCapability;
  sync?: PerspectiveSyncCapability;
  query?: PerspectiveQueryCapability;
  peers?: PeersCapability;
  telepresence?: TelepresenceCapability;
  identity?: IdentitySpec; // agent language only
  // …
}

interface ExpressionCapability {
  get?(address: Address): Promise<Expression | null>;
  create?(content: object): Promise<Address>;
  // …
}`,
    },
  ],
  'p:ad4m:sdna': [
    {
      label: 'An app installs its social DNA',
      language: 'typescript',
      // From the ad4m repository: docs-src/pages/social-dna.mdx:543
      code: `// A model class: generates and stores its SHACL
await Todo.register(perspective);

// Or a SHACL shape written by hand
const shape = new SHACLShape("todo://Todo");
shape.addProperty({
  path: "todo://state",
  datatype: "xsd:string",
  maxCount: 1, minCount: 1,
});
await perspective.registerShapes([shape]);

// And a flow
await perspective.addFlow("Todo", todoFlow);`,
    },
    {
      label: 'What lands in the graph (trimmed)',
      language: 'json',
      // The layout from the ad4m repository's rust-executor/src/perspectives/model_query/shape.rs:980,
      // with the names of the shape registered above.
      code: `[
  { "source": "todo://Todo",
    "predicate":
      "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
    "target": "ad4m://SubjectClass" },
  { "source": "todo://Todo",
    "predicate": "ad4m://shape",
    "target": "todo://TodoShape" },
  { "source": "todo://TodoShape",
    "predicate": "http://www.w3.org/ns/shacl#property",
    "target": "todo://Todo.state" },
  { "source": "todo://Todo.state",
    "predicate": "http://www.w3.org/ns/shacl#path",
    "target": "todo://state" }
]`,
    },
  ],
};
