/**
 * The files the template audits read, and how each yields its templates.
 *
 * Templates are written two ways: as TypeScript modules in the template packages, and as JSON
 * documents, which is the form an agent or the editor produces and the form a worked conversion is
 * kept in (`template.json`). An audit that read only the first kind would pass a JSON template
 * whatever it said, so every audit lists its files here.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A JSON template's file name: `template.json`, or `<name>.template.json`. */
export const isJsonTemplate = (name: string): boolean => name === 'template.json' || name.endsWith('.template.json');

/** A file an audit reads: a TypeScript module that is not a test or a declaration, or a JSON template. */
export const isTemplateSource = (name: string): boolean =>
  (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) || isJsonTemplate(name);

async function walkDir(dir: string, match: (name: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkDir(full, match)));
    else if (match(entry.name)) out.push(full);
  }
  return out;
}

/** Every source under the roots (a root may also be a single file), in walk order. */
export async function templateSources(
  roots: string[],
  match: (name: string) => boolean = isTemplateSource,
): Promise<string[]> {
  const files: string[] = [];
  for (const root of roots) {
    const s = await stat(root).catch(() => null);
    if (!s) continue;
    files.push(...(s.isDirectory() ? await walkDir(root, match) : [root]));
  }
  return files;
}

/**
 * A source's exports: a module's own, or a JSON template as its `default`. Undefined when the file
 * is not a module that loads, since not every file in a template package is a schema.
 */
export async function templateExports(file: string): Promise<Record<string, unknown> | undefined> {
  if (file.endsWith('.json')) {
    try {
      return { default: JSON.parse(await readFile(file, 'utf8')) as unknown };
    } catch {
      return undefined;
    }
  }
  try {
    return (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
