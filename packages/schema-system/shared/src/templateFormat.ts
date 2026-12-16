/**
 * A template's format version: which edition of the template format it is written in.
 *
 * Every template says it, as `schemaVersion` on the root, and a reader checks it before anything
 * else — the same bargain a bundle's `formatVersion` makes. A template is data that another host,
 * written in another language, may be asked to render; without the number, a host meeting a template
 * written for a newer format can only guess which parts it understands, and a guess renders a
 * template that looks fine and is quietly missing whatever the newer format added. With it, a host
 * refuses what it cannot read and says why.
 *
 * Templates stored before the field was required carry no number, and are format 1: the reader
 * supplies it (`readTemplate`), so nothing stored has to be rewritten. A template the repo authors
 * writes it out.
 *
 * Not to be confused with a theme's own `schemaVersion`, which numbers the theme's parameters, or a
 * template's `templateVersion`, which counts its author's edits.
 */

import { upgradeRequires } from './requiresShape';
import type { TemplateSchema } from './types';

/**
 * The template format this build writes.
 *
 * - **2** made `meta.requires` versioned: its id lists became maps of id to a version range, with
 *   `parts`, `optionalParts` and `catalogs` beside them (`requiresShape.ts`). A format-1 template is
 *   read as format 2, every listed id at any version: {@link readTemplate}.
 */
export const TEMPLATE_SCHEMA_VERSION = 2;

/** Every template format this build reads. */
export const TEMPLATE_SCHEMA_VERSIONS: readonly number[] = [1, 2];

/**
 * Why a template's format cannot be read here, or null when it can. An absent version is format 1.
 * Checked first, before the template's shape, because a newer format is free to change that shape.
 */
export function templateVersionProblem(template: unknown): string | null {
  if (typeof template !== 'object' || template === null) return null;
  const version = (template as { schemaVersion?: unknown }).schemaVersion;
  if (version === undefined) return null;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    return `schemaVersion must be a whole number from 1, the template format it is written in; it is ${JSON.stringify(version)}`;
  if (!TEMPLATE_SCHEMA_VERSIONS.includes(version))
    return `Written for template format ${version}; this build reads format${TEMPLATE_SCHEMA_VERSIONS.length > 1 ? 's' : ''} ${TEMPLATE_SCHEMA_VERSIONS.join(', ')}. Update WE to use it.`;
  return null;
}

/**
 * A template as read, in the format this build writes: format 1 (or no version, which is format 1)
 * converted forward. A host converts an older format on load rather than keeping a reader for each.
 */
export function readTemplate<T extends object>(template: T): T & { schemaVersion: number } {
  const version = (template as { schemaVersion?: unknown }).schemaVersion;
  if (version === TEMPLATE_SCHEMA_VERSION) return template as T & { schemaVersion: number };
  if (version !== undefined && version !== 1) return template as T & { schemaVersion: number };
  return upgradeFromFormat1(template);
}

/** Format 1 to 2: `meta.requires`' id lists become maps of id to any version. */
function upgradeFromFormat1<T extends object>(template: T): T & { schemaVersion: number } {
  const meta = (template as { meta?: { requires?: Record<string, unknown> } }).meta;
  const requires = meta?.requires;
  return {
    ...template,
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    ...(meta && requires ? { meta: { ...meta, requires: upgradeRequires(requires) } } : {}),
  };
}

/**
 * Whether two copies of a template are the same design, setting aside what saving stamps on — the
 * version, the author, and where it was read from. A save that changed nothing else is not news.
 */
export function sameTemplateContent(a: TemplateSchema, b: TemplateSchema): boolean {
  const bare = (t: TemplateSchema) => {
    const { templateVersion: _v, author: _a, _fromSpace: _s, _fromStranger: _f, ...rest } = t;
    return JSON.stringify(rest);
  };
  return bare(a) === bare(b);
}
