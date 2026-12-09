import { type CatalogFunction, FUNCTION_CATALOGS, type FunctionCatalog } from './functions';

/**
 * The function catalogs' language-neutral listing, printed from their definitions: the JSON another
 * host's tooling reads, and the same as tables a person reads. Generated, like the contracts', so the
 * listing cannot say something the definitions do not.
 */
export function renderFunctionCatalogSpec(catalogs: readonly FunctionCatalog[] = FUNCTION_CATALOGS): {
  json: string;
  markdown: string;
} {
  return { json: `${JSON.stringify({ catalogs }, null, 2)}\n`, markdown: renderMarkdown(catalogs) };
}

const code = (text: string) => `\`${text.replace(/\|/g, '\\|')}\``;
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function table(head: string[], rows: string[][]): string[] {
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ];
}

function renderFunction(fn: CatalogFunction): string[] {
  return [
    '',
    `### ${fn.name}`,
    '',
    `${cell(fn.doc)}`,
    '',
    `Answers ${code(fn.answers)}. For example, ${code(fn.example)}.`,
    '',
    ...table(
      ['Option', 'Type', 'Optional', 'What it is'],
      fn.options.map((option) => [
        code(option.name),
        code(option.type),
        option.optional ? 'yes' : 'no',
        cell(option.doc),
      ]),
    ),
  ];
}

function renderMarkdown(catalogs: readonly FunctionCatalog[]): string {
  const lines: string[] = [
    '# Function catalogs',
    '',
    'Every function of every catalog, with the options it reads from the one object it is called with and',
    'what it answers. A template names the catalogs it calls in `meta.requires.functions`, by id; a',
    'function is called by its own name, never through its catalog’s',
    '([Host functions](../template/expressions.md#host-functions)). The same data, for tooling, is',
    '[`functions.json`](functions.json).',
    '',
    'Two catalogs compute from behaviour specs: `requirements` reads and writes workflows as',
    '[Workflows](../workflows/README.md) defines them, and `permissions` judges an action under a space’s',
    'policy as [Policy](../policy/README.md) does.',
    '',
    '| Catalog | Version | Functions |',
    '| --- | --- | --- |',
    ...catalogs.map(
      (c) =>
        `| [${c.title}](#${c.id}) ${code(c.id)} | ${c.version} | ${c.functions.map((fn) => code(fn.name)).join(', ')} |`,
    ),
  ];

  for (const catalog of catalogs) {
    lines.push(
      '',
      `## ${catalog.id}`,
      '',
      `**${catalog.title}, version ${catalog.version}.** ${catalog.description}`,
      ...catalog.functions.flatMap(renderFunction),
    );
  }

  lines.push(
    '',
    '---',
    '',
    'Generated from [`functions.ts`](../../../packages/schema-system/shared/src/catalogs/functions.ts) by',
    '`pnpm --filter @we/schema-shared generate:catalogs`, which the package build runs. Do not edit it by hand.',
    '',
  );
  return lines.join('\n');
}
