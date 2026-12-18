/**
 * Where each section of the reference is written.
 *
 * A section goes in the AGENTS.md of the folder it describes, where an agent working there loads it,
 * or in docs/reference/ when no folder is its own. The root AGENTS.md is loaded by every session, so
 * it holds orientation, rules and an index of the rest, built from the list below.
 */
import { posix } from 'node:path';

import type { referenceSections } from './assembler.js';
import { architecture, packageArchitecture } from './fragments/architecture.js';
import { contributionSurfaces } from './fragments/contribution-surfaces.js';
import * as dev from './fragments/dev-patterns.js';
import { agentFiles, generatedFiles, workingRules } from './fragments/root.js';
import { theming } from './fragments/theming.js';

export interface OutputFile {
  /** Relative to the repository root, with forward slashes. */
  path: string;
  content: string;
}

interface ReferenceFile {
  path: string;
  title: string;
  /** Which half of the root index lists it. */
  audience: 'codebase' | 'authoring';
  about: string;
  /** What its content is built from, as paths from the repository root: its header tells an author to edit these. */
  source: string[];
  /** Other reference files the same work needs, which this folder's loading does not bring in. */
  related?: string[];
  parts: string[];
}

const ROOT = 'AGENTS.md';

/** The root file again, under the names two tools look for. */
const MIRRORS = ['.github/copilot-instructions.md', '.cursor/rules/we-schema.mdc'];

const PACKAGES = 'packages/AGENTS.md';
const SURFACES = 'docs/reference/contribution-surfaces.md';
const DEVELOPMENT = 'docs/reference/development.md';
const SCHEMA = 'packages/schema-system/AGENTS.md';
const COMPONENTS = 'packages/design-system/AGENTS.md';
const DS_PROPS = 'packages/design-system/utils/AGENTS.md';
const TOKENS = 'packages/design-system/1-tokens/AGENTS.md';
const THEMES = 'packages/design-system/2-themes/AGENTS.md';
const GRAPH = 'packages/graph-system/AGENTS.md';
const GLOBE = 'packages/module-system/globe/AGENTS.md';
const ENTITIES = 'packages/entities/AGENTS.md';
const STORES = 'packages/app-shell/src/shared/stores/AGENTS.md';
const APP_SHELL = 'packages/app-shell/AGENTS.md';
const MODULES = 'packages/module-system/AGENTS.md';
const CALL = 'packages/module-system/call/AGENTS.md';
const TEMPLATES = 'packages/templates/AGENTS.md';
const AD4M = 'packages/backend-system/ad4m/AGENTS.md';
const E2E = 'packages/e2e/AGENTS.md';

/** Formats every extracted list and writes the sentences around it. */
const ASSEMBLER = 'packages/ai-context/src/assembler.ts';
const fragment = (name: string) => `packages/ai-context/src/fragments/${name}.ts`;
const DEV_PATTERNS = fragment('dev-patterns');

/** Where a component's plugin registry goes; one not named here stays beside the component registry. */
const CATALOG_HOMES: Record<string, string> = { GraphView: GRAPH, CesiumGlobe: GLOBE };

function referenceFiles(sections: ReturnType<typeof referenceSections>): ReferenceFile[] {
  const catalogs = (path: string) =>
    sections.pluginCatalogs
      .filter(({ component }) => (CATALOG_HOMES[component] ?? COMPONENTS) === path)
      .map(({ text }) => text);
  // The registry's introduction stays with the components; these say where each catalogue it introduces went.
  const elsewhere = sections.pluginCatalogs
    .filter(({ component }) => CATALOG_HOMES[component])
    .map(({ component }) => `- ${component}: ${link(COMPONENTS, CATALOG_HOMES[component])}`)
    .join('\n');

  return [
    {
      path: PACKAGES,
      title: 'Packages',
      audience: 'codebase',
      about: 'What each package is, how they layer, how a schema becomes DOM and where to look.',
      source: [fragment('architecture'), DEV_PATTERNS],
      parts: [packageArchitecture, dev.packageConventions],
    },
    {
      path: SURFACES,
      title: 'Contribution surfaces',
      audience: 'codebase',
      about: 'Read before creating a file: where a change belongs and what registers it.',
      source: [fragment('contribution-surfaces')],
      parts: [contributionSurfaces],
    },
    {
      path: DEVELOPMENT,
      title: 'Development',
      audience: 'codebase',
      about:
        'Working on the repository, whatever the folder: branches and PRs, review rules, the executor, rebuilding.',
      source: [DEV_PATTERNS],
      parts: [dev.gitWorkflow, dev.reviewRules, dev.executor, dev.executorBuild, dev.rebuilding],
    },
    {
      path: APP_SHELL,
      title: 'App shell',
      audience: 'codebase',
      about: 'Writing Solid over the design system and its web components.',
      source: [DEV_PATTERNS],
      related: [STORES, COMPONENTS, DS_PROPS],
      parts: [dev.designSystemInTypeScript, dev.solidAndLit],
    },
    {
      path: AD4M,
      title: 'AD4M backend adapter',
      audience: 'codebase',
      about: 'Reading the graph and its shapes from inside the adapter.',
      source: [DEV_PATTERNS],
      related: [ENTITIES],
      parts: [dev.adapterPatterns],
    },
    {
      path: CALL,
      title: 'Call module',
      audience: 'codebase',
      about: 'How a call’s members find its SFU room, and looking at a call without a second person.',
      source: [DEV_PATTERNS],
      parts: [dev.callRoomHandoff, dev.syntheticParticipants],
    },
    {
      path: E2E,
      title: 'End-to-end tests',
      audience: 'codebase',
      about: 'Which kind of live test to write, and what it runs against.',
      source: [DEV_PATTERNS],
      related: [DEVELOPMENT],
      parts: [dev.endToEndTests],
    },
    {
      path: SCHEMA,
      title: 'Schema system',
      audience: 'authoring',
      about: 'The template format: node structure, expressions, handlers and block-level structures.',
      source: [
        fragment('schema-operators'),
        'packages/schema-system/expressions/src/functions.ts',
        'packages/schema-system/shared/src/rendererFunctions.ts',
        'packages/schema-system/shared/src/catalogs/functions.ts',
        'packages/app-shell/src/shared/sources/index.ts',
        DEV_PATTERNS,
      ],
      related: [COMPONENTS, STORES, TEMPLATES],
      parts: [sections.schemaOperators, dev.closedGrammar],
    },
    {
      path: TEMPLATES,
      title: 'Templates',
      audience: 'authoring',
      about: 'Writing templates, views and fragments: store usage, shapes to copy, routing, panels and rules.',
      source: [...['recipes', 'store-patterns', 'patterns', 'routing', 'panels', 'rules'].map(fragment), DEV_PATTERNS],
      related: [SCHEMA, COMPONENTS, DS_PROPS, TOKENS, STORES, MODULES, ENTITIES],
      parts: [
        sections.recipes,
        sections.storePatterns,
        sections.patterns,
        sections.routing,
        sections.panels,
        sections.rules,
        dev.schemaValidation,
      ],
    },
    {
      path: COMPONENTS,
      title: 'Design system',
      audience: 'authoring',
      about: 'Every element and component a template may name, with its props.',
      source: [
        'packages/design-system/3-primitives/src',
        'packages/design-system/4-components/src',
        'packages/design-system/5-widgets/src',
        'packages/block-system/frameworks/solid/src',
        'packages/graph-system/frameworks/solid/src',
        'packages/app-shell/src/frameworks/solid/registries/componentRegistry.tsx',
        'packages/ai-context/src/extractors/cem.ts',
        'we-seed.json',
        ASSEMBLER,
      ],
      related: [DS_PROPS, TOKENS, THEMES],
      parts: [
        sections.componentRegistry,
        sections.foreignElements,
        [sections.pluginRegistryIntro, elsewhere, ...catalogs(COMPONENTS)].filter(Boolean).join('\n\n'),
      ],
    },
    {
      path: DS_PROPS,
      title: 'Design System Props',
      audience: 'authoring',
      about: 'The layout, visual, flex, typography and state props the design system shares.',
      source: [fragment('design-system-props')],
      related: [TOKENS],
      parts: [sections.designSystemProps],
    },
    {
      path: TOKENS,
      title: 'Design tokens',
      audience: 'authoring',
      about: 'The token names and values.',
      source: ['packages/design-system/1-tokens/src', ASSEMBLER],
      related: [DS_PROPS],
      parts: [sections.tokens],
    },
    {
      path: THEMES,
      title: 'Themes',
      audience: 'authoring',
      about: 'What a theme can say.',
      source: [
        'packages/design-system/2-themes/src/reference.ts',
        'packages/design-system/2-themes/src/themeSettings.ts',
        'packages/design-system/2-themes/src/display.ts',
        'packages/design-system/1-tokens/src/families.ts',
        'packages/design-system/1-tokens/src/componentTheme.ts',
        'packages/design-system/1-tokens/src/surfaceImages.ts',
        fragment('theming'),
      ],
      related: [DS_PROPS, TOKENS],
      parts: [theming],
    },
    {
      path: STORES,
      title: 'Stores',
      audience: 'authoring',
      about: 'Every store member a template can name. Add a member here by describing it in the fragment.',
      source: [
        fragment('stores'),
        'packages/app-shell/src/shared/stores',
        'packages/app-shell/src/shared/registries/templateSurface.ts',
        'packages/schema-system/shared/src/contracts',
      ],
      related: [TEMPLATES],
      parts: [sections.stores],
    },
    {
      path: ENTITIES,
      title: 'Entities',
      audience: 'authoring',
      about: 'The record types, the declared operations that write them, and how to use them from TypeScript.',
      source: [
        'packages/entities/src/manifest',
        'packages/entities/src/operations',
        'packages/module-system',
        'we-seed.json',
        ASSEMBLER,
        DEV_PATTERNS,
      ],
      parts: [sections.models, sections.operations, dev.recordPatterns],
    },
    {
      path: MODULES,
      title: 'Feature modules',
      audience: 'authoring',
      about: 'The bundled modules and everything a template may name of each.',
      source: ['we-seed.json', 'packages/module-system', ASSEMBLER],
      related: [TEMPLATES],
      parts: [sections.modules],
    },
    {
      path: GRAPH,
      title: 'Graph plugins',
      audience: 'authoring',
      about: 'The plugin names GraphView resolves from its props.',
      source: ['packages/module-system/graph/src/catalog.ts', ASSEMBLER],
      related: [COMPONENTS],
      parts: catalogs(GRAPH),
    },
    {
      path: GLOBE,
      title: 'Globe layers',
      audience: 'authoring',
      about: 'The layer names the globe resolves from its props.',
      source: ['packages/module-system/globe/module/src/catalog.ts', ASSEMBLER],
      related: [COMPONENTS],
      parts: catalogs(GLOBE),
    },
  ];
}

const link = (from: string, to: string) => `[\`${to}\`](${posix.relative(posix.dirname(from), to)})`;

const join = (parts: string[]) =>
  `${parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n---\n\n')}\n`;

/** What a file holds, by name: its level two headings, or its level three ones when it has none. */
function sectionNames(parts: string[]): string[] {
  return parts.flatMap((part) => {
    // Headings shown inside a code fence are examples, not sections.
    const prose = part.replace(/^\s*```[\s\S]*?^\s*```/gm, '');
    const headings = (level: string) =>
      [...prose.matchAll(new RegExp(`^${level} (.+)$`, 'gm'))].map((m) => m[1].split(' (')[0]);
    const top = headings('##');
    return top.length ? top : headings('###');
  });
}

function referenceContent(file: ReferenceFile): string {
  const header = [
    `# ${file.title}`,
    [
      'This file is auto-generated by `@we/ai-context`. Do not edit manually.',
      'Edit its sources, listed below, and run `pnpm --filter @we/ai-context generate-context`.',
      `The index of every reference file is in ${link(file.path, ROOT)}.`,
    ].join('\n'),
    file.about,
    ['Sources, from the repository root:', '', ...file.source.map((path) => `- \`${path}\``)].join('\n'),
    file.related?.length && `Also read: ${file.related.map((path) => link(file.path, path)).join(', ')}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return join([header, ...file.parts]);
}

function rootContent(files: ReferenceFile[]): string {
  const index = (heading: string, audience: ReferenceFile['audience']) =>
    [
      `### ${heading}`,
      '',
      ...files
        .filter((file) => file.audience === audience)
        .map((file) => `- ${link(ROOT, file.path)} — ${sectionNames(file.parts).join(' · ')}`),
    ].join('\n');

  return join([
    [
      '# WE — Agent Guide',
      '',
      'This file is auto-generated by `@we/ai-context`. Do not edit manually.',
      'Regenerate with: `pnpm --filter @we/ai-context generate-context`',
      '',
      agentFiles.trim(),
    ].join('\n'),
    architecture,
    workingRules,
    generatedFiles,
    [
      '## Reference index',
      index('Codebase work', 'codebase'),
      index('Authoring templates and themes', 'authoring'),
    ].join('\n\n'),
  ]);
}

/** Every markdown file the generator writes, with its content. */
export function layoutFiles(sections: ReturnType<typeof referenceSections>): OutputFile[] {
  const files = referenceFiles(sections).filter((file) => file.parts.some((part) => part.trim()));
  const root = rootContent(files);
  const written = new Set(files.map((file) => file.path));
  // The same text from another folder, so its links are re-pointed from there.
  const mirrored = (path: string) =>
    root.replace(/\]\((?!https?:|#)([^)\s]+)\)/g, (_, target: string) => {
      return `](${posix.relative(posix.dirname(path), target)})`;
    });

  return [
    { path: ROOT, content: root },
    ...MIRRORS.map((path) => ({ path, content: mirrored(path) })),
    // A file this deployment has nothing for is not written, so nothing may send a reader to it.
    ...files.map((file) => ({
      path: file.path,
      content: referenceContent({ ...file, related: file.related?.filter((path) => written.has(path)) }),
    })),
  ];
}
