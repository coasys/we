import { describeEffects } from '@we/entities';

import { formatCatalogFunction } from './fragments/schema-operators.js';
import type {
  AssembledContext,
  ComponentEntry,
  EntityEntry,
  ForeignElementEntry,
  ModuleCatalogEntry,
  OperationEntry,
  PluginCatalog,
  PrimitiveEntry,
  TokenCategory,
} from './types.js';

/**
 * The reference as its separate sections, each formatted and ready to place. The generate script
 * puts each in the file of the folder it describes (`layout.ts`); `assembleReference` joins them
 * into the one text the in-app AI is handed. A section a deployment has nothing for is empty.
 */
export function referenceSections(context: AssembledContext) {
  const { fragments } = context;
  return {
    // Structure, dynamic logic, block structures
    schemaOperators: fragments.schemaOperators.trim(),
    componentRegistry: formatComponentRegistry(context.primitives, context.components),
    foreignElements: context.foreignElements?.length ? formatForeignElements(context.foreignElements) : '',
    // Sub-registries a component resolves by name: the props above are unusable without them, since
    // `layout.type` is documented as a string and the names that string may hold live here.
    pluginRegistryIntro: context.pluginCatalogs?.length ? PLUGIN_REGISTRY_INTRO : '',
    pluginCatalogs: (context.pluginCatalogs ?? []).map((catalog) => ({
      component: catalog.component,
      text: formatPluginCatalog(catalog),
    })),
    designSystemProps: fragments.designSystemProps.trim(),
    tokens: formatTokens(context.tokens),
    models: context.models.length > 0 ? formatEntities(context.models) : '',
    stores: fragments.stores.trim(),
    modules: context.modules?.length ? formatModules(context.modules) : '',
    operations: formatOperations(context.operations ?? []),
    storePatterns: fragments.storePatterns.trim(),
    patterns: fragments.patterns.trim(),
    routing: fragments.routing.trim(),
    panels: fragments.panels.trim(),
    rules: fragments.rules.trim(),
  };
}

/**
 * Assemble a formatted text reference from structured context.
 * Returns facts only — no framing or persona instructions.
 * Consumers add their own intent (in-app AI adds chat framing).
 */
export function assembleReference(context: AssembledContext): string {
  const s = referenceSections(context);
  const pluginRegistries = [s.pluginRegistryIntro, ...s.pluginCatalogs.map((c) => c.text)].filter(Boolean);

  return [
    s.schemaOperators,
    s.componentRegistry,
    s.foreignElements,
    pluginRegistries.join('\n\n'),
    s.designSystemProps,
    s.tokens,
    s.models,
    s.stores,
    // Feature modules — the deployment's, with everything a schema may name of each. After the stores,
    // since `modules.<id>.*` reads like one more store, and before the patterns that place their parts.
    s.modules,
    // Declared operations — after the stores and modules, since an operation is one more thing a
    // handler invokes, and before the patterns that would use one.
    s.operations,
    s.storePatterns,
    // Ready-made shapes. After the stores and their patterns — a recipe names both, so it only reads
    // once the vocabulary underneath it has been introduced — and before the rules, which are the
    // short prohibitions a reader should meet last.
    s.patterns,
    s.routing,
    // Panels. After routing, because a section's own layout is read against the routes it renders at,
    // and before the rules — the panel-versus-flow test is guidance rather than a prohibition.
    s.panels,
    s.rules,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

/**
 * A docblock as a registry entry's description — its own headings demoted out of the way.
 *
 * A primitive's docblock is prose written for whoever opens the file, and several of them use `##`
 * to organise a long explanation. Emitted verbatim into this reference those become **top-level
 * headings of the reference itself**: `we-draggable` and `we-drop-zone` alone contributed fifteen,
 * so the generated reference claimed sections called "Keyboard", "One element, not two" and "It emits intent,
 * it never mutates" between "Component Registry" and "Design System Props". Anything reading the
 * document by heading — a person scanning it, a tool chunking it — reads that as structure.
 *
 * Demoted rather than stripped: the prose is worth keeping and its shape is part of the meaning.
 * Two levels down puts a component's own sections below the registry entry they belong to.
 */
function demoteHeadings(text: string): string {
  return text.replace(/^(#{1,4}) /gm, (_match, hashes: string) => `${'#'.repeat(Math.min(hashes.length + 2, 6))} `);
}

/**
 * The custom elements this deployment's seed allows, from their libraries' own manifests.
 *
 * Its own section rather than folded into the primitives, because two things an author would assume
 * from that list are not true of these: they take no design-system props, and their events are named
 * by their library — so a handler is `on:sl-change`, which camel case cannot spell.
 */
function formatForeignElements(elements: ForeignElementEntry[]): string {
  const lines: string[] = [
    '## Foreign Elements (this deployment)',
    '',
    'Custom elements from libraries this deployment bundles, allowed by its seed. Name them like any',
    'primitive. Two differences: they take NO design-system props (wrap one in a Column or Row for',
    "spacing and colour), and their events keep their library's names — listen with the exact name",
    'after `on:`, e.g. { "on:sl-change": { "$invoke": "…", "args": [{ "$": "event.target.value" }] } }.',
  ];
  const byPackage = new Map<string, ForeignElementEntry[]>();
  for (const element of elements) byPackage.set(element.package, [...(byPackage.get(element.package) ?? []), element]);
  for (const [pkg, list] of byPackage) {
    lines.push('', `${pkg}:`);
    for (const element of list) {
      const desc = element.description ? ` — ${demoteHeadings(element.description)}` : '';
      lines.push(`- ${element.tagName}${desc}`);
      if (element.props.length) {
        lines.push(
          `  Props: ${element.props.map((p) => `${p.name}: ${p.type}${p.default ? ` = ${p.default}` : ''}`).join(', ')}`,
        );
      }
      if (element.events.length) lines.push(`  Events: ${element.events.map((e) => `on:${e}`).join(', ')}`);
    }
  }
  return lines.join('\n');
}

function formatComponentRegistry(primitives: PrimitiveEntry[], components: ComponentEntry[]): string {
  const lines: string[] = [
    '## Component Registry',
    '',
    'Most @we/primitives also accept Design System Props (see Design System Props for details and exceptions).',
  ];

  // Primitives
  if (primitives.length > 0) {
    lines.push('');
    lines.push('@we/primitives:');
    for (const prim of primitives) {
      const propList = prim.ownProps.map((p) => {
        const opt = p.optional ? '?' : '';
        const def = p.default ? ` = ${p.default}` : '';
        return `${p.name}${opt}: ${p.type}${def}`;
      });
      const superHint = prim.superclass ? ` (${prim.superclass})` : '';
      const desc = prim.description ? ` — ${demoteHeadings(prim.description)}` : '';
      lines.push(`- ${prim.tagName}${superHint}${desc}`);
      if (propList.length > 0) {
        lines.push(`  Props: ${propList.join(', ')}`);
      }
    }
  }

  // Components
  const comps = components.filter((c) => c.source === 'components');
  if (comps.length > 0) {
    lines.push('');
    lines.push('@we/components:');
    for (const comp of comps) {
      const desc = comp.description ? ` — ${demoteHeadings(comp.description)}` : '';
      const superHint = comp.superclass ? ` (${comp.superclass})` : '';
      lines.push(`- ${comp.name}${superHint}${desc}`);
      if (comp.props.length > 0) {
        const propList = comp.props.map((p) => {
          const opt = p.optional ? '?' : '';
          return `${p.name}${opt}: ${p.type}`;
        });
        lines.push(`  Props: ${propList.join(', ')}`);
      }
    }
  }

  // Widgets
  const widgets = components.filter((c) => c.source === 'widgets');
  if (widgets.length > 0) {
    lines.push('');
    lines.push('@we/widgets:');
    for (const w of widgets) {
      const desc = w.description ? ` — ${demoteHeadings(w.description)}` : '';
      const superHint = w.superclass ? ` (${w.superclass})` : '';
      lines.push(`- ${w.name}${superHint}${desc}`);
      if (w.props.length > 0) {
        const propList = w.props.map((p) => {
          const opt = p.optional ? '?' : '';
          return `${p.name}${opt}: ${p.type}`;
        });
        lines.push(`  Props: ${propList.join(', ')}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Component plugin registries, grouped by the slot a name plugs into.
 *
 * Grouped by category rather than listed flat because the question an author has is always
 * "what can `layout.type` be?", never "what plugins exist?".
 */
const PLUGIN_REGISTRY_INTRO = [
  '## Component Plugin Registries',
  '',
  'Some components resolve named plugins from their props. These are the names each accepts —',
  'a name not listed here does not exist, and the component will warn rather than render.',
].join('\n');

/**
 * One component's plugin registry, grouped by the slot a name plugs into.
 *
 * Grouped by category rather than listed flat because the question an author has is always
 * "what can `layout.type` be?", never "what plugins exist?".
 */
function formatPluginCatalog(catalog: PluginCatalog): string {
  const lines: string[] = [`### ${catalog.component}`];
  if (catalog.description) lines.push('', catalog.description);

  const categories = [...new Set(catalog.plugins.map((p) => p.category))];
  for (const category of categories) {
    lines.push('', `**${category}**`, '');
    for (const plugin of catalog.plugins.filter((p) => p.category === category)) {
      lines.push(`- \`${plugin.id}\`${plugin.description ? ` — ${plugin.description}` : ''}`);
      for (const option of plugin.options ?? []) {
        const note = option.description ? ` — ${option.description}` : '';
        lines.push(`  - ${option.name}: ${option.type}${note}`);
      }
      if (plugin.example) lines.push(`  - Example: \`${plugin.example}\``);
    }
  }

  return lines.join('\n').trim();
}

function formatTokens(tokens: TokenCategory[]): string {
  const lines: string[] = [
    '## Design Tokens',
    '',
    'Use design tokens for spacing, color, radius, etc. Do not use raw CSS values unless using the styles prop.',
  ];

  for (const cat of tokens) {
    const keys = Object.keys(cat.values);
    lines.push('');
    lines.push(`${cat.name}: ${keys.map((k) => `'${k}'`).join(', ')}`);
  }

  return lines.join('\n');
}

function formatEntities(models: EntityEntry[]): string {
  const lines: string[] = [
    '## Block & Entity Models',
    '',
    'Available data models for $query and store data:',
    '',
    /*
      One field needs a sentence the listing cannot carry.

      The listing emits names, types and predicates — the manifest's own docblocks are prose in the
      source and never reach here — which is fine for `title: string` and leaves `marks: json`
      meaning nothing. It is the field a text block's entire inline structure lives in, so a schema
      author reading this had a name, a type of `json`, and no way to find out what is in it.
    */
    'A `json` field holds a structured value — a list or an object, read and written as one, never as',
    'text to parse — and is not a queryable value. The space settings among them (`Space.enabledViews`,',
    '`Space.moduleSettings`, …) are read through the spaceStore members that resolve them. `TextBlock.marks` is the',
    'one worth knowing: it holds inline structure over `text` as standoff annotations — a list of',
    '`{ start, end, type, ...data }` ranges, offsets in Unicode **code points** — with types `strong`,',
    '`em`, `underline`, `strike`, `code`, `link` (`href`), `nodeLink` and `mention` (`did`). A block',
    'with `text` and no `marks` is one unmarked span, which is why a transcriber can write a',
    'well-formed block without knowing marks exist. Render from it; never filter on it — anything',
    'queryable is written beside it as a relation (a mention is also a `we://mention` link on the root,',
    'which is where "who is named in this post" is answered).',
    '',
    /*
      Names by IRI. Every model below is WE's built-in, the class `we://<Name>`, and a template names
      it with no declaration. A type the space or another app provides is listed in
      `meta.requires.recordTypes`, so the template says what it means before it is installed anywhere.
    */
    'Every model is a class with an IRI: its namespace followed by its name. These built-ins are `we://<Name>`,',
    'and a template names them freely. A type the template expects the space or another app to provide is',
    'listed by the IRI it means: `meta.requires.recordTypes: { "Sighting": "https://birds.example/#Sighting" }`. The',
    "name must be the IRI's last segment, and an install into a space without that type is refused with a",
    'reason. A model a bundle brings needs no entry; give its manifest a `namespace` (an IRI prefix such as',
    '"https://birds.example/#") so its types mean the same thing in every space, and reuse an existing',
    "vocabulary's IRI as a field's `predicate` (`https://schema.org/name`) where the meaning really matches.",
  ];

  for (const model of models) {
    const ext = model.extends ? ` extends ${model.extends}` : '';
    lines.push('');
    lines.push(`${model.name}${ext}:`);

    if (model.fields.length > 0) {
      lines.push('  Fields:');
      for (const f of model.fields) {
        const req = f.required ? ' (required)' : '';
        const def = f.default ? ` = ${f.default}` : '';
        lines.push(`  - ${f.name}: ${f.type}${req}${def} [${f.predicate}]`);
      }
    }

    if (model.relations.length > 0) {
      lines.push('  Relations:');
      for (const r of model.relations) {
        const target = r.target ? ` → ${r.target}` : '';
        lines.push(`  - ${r.name}: ${r.kind}${target} [${r.predicate}]`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * The feature modules, one block each: what it needs, what a template may read and call, what it
 * lets a template place, and what it adds to the vocabulary.
 *
 * Generated from the definitions rather than written, for the reason every catalogue here is: a
 * module's public surface is decided by the module (`deps.state` / `deps.action`, `contributes.*`),
 * and a hand-kept list would be a second source that drifts. Members carry the sentence they were
 * marked with, so a store member reaches an author with its meaning, as host store members do.
 */
/**
 * The declared operations this build registers, from the registry — never written by hand, so what
 * the reference says an operation takes and writes is what its definition says.
 */
function formatOperations(operations: OperationEntry[]): string {
  const lines: string[] = [
    '## Declared Operations',
    '',
    'An operation is a named write of several records, or a read deciding a write, declared as data and',
    'run as one transaction: everything it writes lands together or not at all. Reach for one where it',
    'exists rather than chaining record.create calls through onSuccess — a chain that fails half way',
    'leaves half its records behind.',
    '',
    'Invoke one as ops.<namespace>.<name>, with ONE argument, its params as an object:',
    '{ "$invoke": "ops.core.example", "args": [{ "title": { "$": "local.title" } }] }',
    'A second argument { "dataset": "weApp.spaces.rootDataset" } targets another dataset, exactly as',
    'record.create takes one; without it the operation runs in the space on screen, as the signed-in',
    'person. onSuccess reads what it returns as result. A refusal reaches onRefused with result.message',
    '(said for the person) and result.why (notFound, not-permitted, a check the operation names, …), and',
    'the person is told in a toast either way.',
    '',
    'An operation that writes is a write for the rule above: it runs only when somebody asked for it.',
    'One that deletes or takes records out of a relation is confirmed by the host first, as',
    'record.delete is — do not put a confirmation of your own in front of it. A template reaches an',
    'operation only where it could make the same writes one at a time. One that writes a record of a',
    'type chosen when it is called (any record type, any block type) is judged on each call by the',
    'record it is handed: the same call may delete a post and be refused a task state, failing with',
    'result.code notGranted.',
    '',
    'To show what an operation would write while somebody is still choosing (a colour under the',
    'pointer, a value while a slider moves), PREVIEW it: the same call with { "preview": "<key>" } as',
    "its second argument. Nothing is written; the writes are drawn on this template's own surface and",
    'nowhere else, and it answers with what the operation would answer, or nothing when it would fail.',
    'A preview needs no press and is never confirmed. Another preview under the same key replaces it;',
    '{ "preview": "<key>", "end": true } takes it away (a picker closed without choosing). Commit with',
    'the real call and { "replacesPreview": "<key>" } (or a list of keys): its own drawing takes the',
    "preview's place in one step, so nothing flashes back. The key is yours: give each thing previewed",
    "its own, such as 'colour ' + card.id.",
    'To let the person undo a call, give it { "history": "<key>", "label": "move card" } as its second',
    'argument: the host remembers what undoes it, and history.undo(key) / history.redo(key) put it',
    'back or do it again, whole or not at all; read history.of[key].canUndo ?? false for the button. The',
    "key is the template's own (one per canvas, such as 'canvas:' + canvas.id). Calls with the same",
    '"coalesce" under one key, nothing undone between, are one act.',
    '{ "onInput": { "$invoke": "ops.core.editRecord", "args": [{ "entity": "Placement", "id": { "$": "p.id" }, "fields": { "color": { "$": "event.detail" } } }, { "preview": { "$": "\'colour \' + p.id" } }] } }',
    '',
    'The namespace is who declared it: core for WE, a module id for a module, a bundle id for an app.',
    'An app installed at runtime brings its own, which this list does not show.',
  ];
  if (!operations.length) {
    lines.push('', 'This build registers no operations yet.');
    return lines.join('\n');
  }
  for (const entry of operations) {
    lines.push('', `- ops.${entry.name} — ${entry.description}`);
    const params = Object.entries(entry.params);
    lines.push(
      params.length
        ? `  Params: ${params
            .map(
              ([name, param]) =>
                `${name}: ${param.type}${param.required ? ' (required)' : ''}${param.description ? ` — ${param.description}` : ''}`,
            )
            .join('; ')}`
        : '  Params: none',
    );
    lines.push(`  Returns: ${entry.returns ? 'a value, read in onSuccess as result' : 'nothing'}`);
    lines.push(`  Writes: ${describeEffects(entry.effects as Parameters<typeof describeEffects>[0])}`);
  }
  return lines.join('\n');
}

function formatModules(modules: ModuleCatalogEntry[]): string {
  const lines: string[] = [
    '## Feature Modules',
    '',
    'The modules this deployment ships. A module publishes a store at `modules.<id>` (public members only),',
    'parts a template places with `{ "type": "$part", "props": { "id": "<id>.<part>" } }`, panels a',
    'template places or supplies through `meta.panels` (`{ "module": "<id>", "dock": "<panel>" }`), and',
    'functions expressions call like the host functions above. A template that reaches a module by name',
    'declares it: `meta.requires.modules: ["<id>"]`, or `meta.requires.optionalModules: ["<id>"]` when it does',
    'without the module where it is absent. Reading `{ "$": "modules.<id>" }` bare is how a template asks',
    'whether a module it uses optionally is installed.',
  ];

  for (const mod of modules) {
    lines.push('');
    lines.push(`### ${mod.name} (\`${mod.id}\`)${mod.scope === 'agent' ? ' — the agent’s, not a space’s' : ''}`);
    if (mod.description) lines.push(mod.description);
    const needs: string[] = [];
    if (mod.requires.kernels?.length) needs.push(`kernels ${mod.requires.kernels.join(', ')}`);
    if (mod.requires.permissions?.length) needs.push(`permissions ${mod.requires.permissions.join(', ')}`);
    if (mod.requires.backends?.length) needs.push(`backends ${mod.requires.backends.join(', ')}`);
    if (needs.length) lines.push(`Needs: ${needs.join('; ')}.`);

    if (mod.members.length) {
      const state = mod.members.filter((m) => m.kind === 'state');
      const actions = mod.members.filter((m) => m.kind === 'action');
      if (state.length) {
        lines.push(`- State (read in an expression as \`modules.${mod.id}.<name>\`):`);
        for (const m of state) lines.push(`  - ${m.name} — ${m.doc}`);
      }
      if (actions.length) {
        lines.push(`- Actions (\`{ "$invoke": "modules.${mod.id}.<name>" }\`):`);
        for (const m of actions) lines.push(`  - ${m.name} — ${m.doc}`);
      }
    } else {
      lines.push('- No store: everything this module does is declared.');
    }
    if (mod.parts.length) {
      lines.push(
        `- Parts: ${mod.parts
          .map((p) => {
            const notes = [
              ...(p.subject ? [`subject: ${p.subject}`] : []),
              ...(p.inputs ?? []).map((input) => `needs ${input.name} — ${input.description}`),
            ];
            return `\`${mod.id}.${p.name}\`${notes.length ? ` (${notes.join('; ')})` : ''}`;
          })
          .join(', ')}`,
      );
    }
    if (mod.panels.length) {
      lines.push(
        `- Panels (\`meta.panels[].dock\`): ${mod.panels.map((p) => `\`${p.name}\` "${p.title}"${p.hostOwned ? '' : ' (module-owned openness)'}`).join(', ')}`,
      );
    }
    if (mod.settings.length) {
      lines.push(
        `- Settings: ${mod.settings.map((s) => `\`${s.key}\` (${s.type}; ${s.levels.join(', ')}) — ${s.label}`).join('; ')}`,
      );
    }
    if (Object.keys(mod.activities).length) {
      lines.push(
        `- Presence activities: ${Object.entries(mod.activities)
          .map(
            ([type, shape]) =>
              `\`${type}\` { ${Object.entries(shape)
                .map(([k, v]) => `${k}: ${v}`)
                .join(', ')} }`,
          )
          .join('; ')}`,
      );
    }
    if (mod.components.length) lines.push(`- Components: ${mod.components.join(', ')}`);
    if (mod.functions.length) {
      lines.push('- Functions (a call names this module in meta.requires):');
      for (const fn of mod.functions) lines.push(`  - ${formatCatalogFunction(fn)}`);
    }
    if (mod.views.length) {
      lines.push(
        `- Views (sections a space enables): ${mod.views.map((v) => `\`${v.id}\` "${v.name}"${v.segment ? ` at /${v.segment}` : ''}`).join(', ')}`,
      );
    }
    if (mod.blocks.length) {
      lines.push(
        `- Blocks: ${mod.blocks.map((b) => `${b.entity} (\`_type: "${b.nodeType}"\`, drawn by \`${mod.id}.${b.card}\`)`).join(', ')}`,
      );
    }
    if (mod.entities.length) {
      lines.push('- Entities (queryable with $query):');
      for (const entity of mod.entities) {
        const fields = entity.fields.map((f) => `${f.name}: ${f.type}${f.required ? ' (required)' : ''}`).join(', ');
        const relations = entity.relations
          .map((r) => `${r.name}: ${r.kind}${r.target ? ` → ${r.target}` : ''}`)
          .join(', ');
        lines.push(
          `  - ${entity.name}${entity.extends ? ` extends ${entity.extends}` : ''}: ${fields}${relations ? `; relations ${relations}` : ''}`,
        );
      }
    }
  }
  return lines.join('\n');
}
