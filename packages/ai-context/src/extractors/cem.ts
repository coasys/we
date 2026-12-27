import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { PrimitiveEntry, PropEntry } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Hand-maintained expansions for opaque type aliases that the regex-based
 * buildTypeAliasMap cannot resolve (imported types, branded unions, typeof
 * expressions, etc.).
 *
 * When adding new component prop types that expand to a string union,
 * add them here so the AI receives the actual valid values instead of
 * an opaque type name. The build will warn about any unresolved types
 * not in this map. An expansion of a union `@we/primitives` declares in its `types.ts` is held to it
 * by `tests/typeExpansions.test.ts`, so a value added there cannot go missing here.
 */
export const typeExpansions: Record<string, string> = {
  // Primitives
  ComponentSize: "'xs' | 'sm' | 'md' | 'lg' | 'xl'",
  // '{size-step}' is any step of the size scale ('450' is 18px), which both read as var(--we-size-<step>).
  IconSize: "'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'text' | '{size-step}' | '{css-length}'",
  SizeValue: "'xxs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl' | '{size-step}' | '{css-length}'",
  TextVariant:
    "'' | 'body' | 'label' | 'footnote' | 'subheading' | 'ingress' | 'heading-sm' | 'heading-md' | 'heading-lg' | 'heading-xl' | 'display' | 'overline' | 'eyebrow' | 'caption' | 'title' | 'code'",
  TextTag: "'p' | 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'small' | 'b' | 'i' | 'label' | 'div'",
  Placement:
    "'top' | 'bottom' | 'left' | 'right' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'left-start' | 'left-end' | 'right-start' | 'right-end'",
  ComboboxOption: '{ label: string; value: string; disabled?: boolean }',
  /*
    What the source's own card was drawn with, so a ghost or a receiver can draw the same one.

    Written out rather than left opaque because every field is optional and none is implied by the
    name: a template setting `preview` on a `we-draggable` has to know that a post fills `content`
    while an image or a space fills `thumbnail`. `DragPreview` on its own says none of that, and
    there is nowhere in the generated reference to look it up.

    Source of truth is `@we/drag`'s `DragPreview` (packages/design-system/drag/src/types.ts).
  */
  DragPreview: '{ thumbnail?: string; content?: string; author?: string; date?: string }',
  /*
    Platform `Intl` types that are closed string unions, used by `we-timestamp`. Keyed by the exact
    text the analyzer emits, indexed accesses included. Values copied from TypeScript's lib.
  */
  'Intl.RelativeTimeFormatStyle': "'long' | 'short' | 'narrow'",
  "Intl.DateTimeFormatOptions['dateStyle']": "'full' | 'long' | 'medium' | 'short'",
  "Intl.DateTimeFormatOptions['timeStyle']": "'full' | 'long' | 'medium' | 'short'",
  "Intl.DateTimeFormatOptions['weekday']": "'long' | 'short' | 'narrow'",
  "Intl.DateTimeFormatOptions['year']": "'numeric' | '2-digit'",
  "Intl.DateTimeFormatOptions['month']": "'numeric' | '2-digit' | 'long' | 'short' | 'narrow'",
  "Intl.DateTimeFormatOptions['day']": "'numeric' | '2-digit'",
  "Intl.DateTimeFormatOptions['hour']": "'numeric' | '2-digit'",
  "Intl.DateTimeFormatOptions['minute']": "'numeric' | '2-digit'",
  "Intl.DateTimeFormatOptions['second']": "'numeric' | '2-digit'",
  "Intl.DateTimeFormatOptions['hourCycle']": "'h11' | 'h12' | 'h23' | 'h24'",
};

/** A quoted string literal, e.g. `'sm'` or `''`. */
const isStringLiteral = (part: string) => /^'[^']*'$/.test(part);

/** Primitive types that are never opaque (no expansion needed). */
const knownPrimitiveTypes = new Set([
  'string',
  'boolean',
  'number',
  'null',
  'unknown',
  'undefined',
  'string | undefined',
  'string | null',
  'boolean | undefined',
  'number | undefined',
  'array',
  'HTMLElement',
  'File',
  'MediaStream',
]);

/**
 * Build a map of named type aliases → resolved literal union text
 * by parsing `export type X = 'a' | 'b' | 'c';` from types.ts.
 */
function buildTypeAliasMap(cemPath: string): Map<string, string> {
  const map = new Map<string, string>();
  const typesPath = resolve(dirname(cemPath), 'src', 'types.ts');
  if (!existsSync(typesPath)) return map;

  const src = readFileSync(typesPath, 'utf-8');
  // Match:  export type Name = 'a' | 'b' | 'c';
  const re = /export\s+type\s+(\w+)\s*=\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const [, name, body] = m;
    const trimmed = body.trim();
    // Only resolve if body is a union of string literals (possibly with '')
    // e.g. "'primary' | 'secondary'" or "'' | 'sm' | 'lg'"
    const parts = trimmed.split('|').map((p) => p.trim());
    if (parts.every((p) => /^'[^']*'$/.test(p))) {
      map.set(name, trimmed);
    }
  }
  return map;
}

interface CEMModule {
  path: string;
  declarations?: CEMDeclaration[];
}

interface CEMDeclaration {
  kind: string;
  name: string;
  tagName?: string;
  description?: string;
  customElement?: boolean;
  superclass?: { name: string; module: string };
  members?: CEMMember[];
  /** The schema's own field: `true`, or the reason and what to use instead. */
  deprecated?: boolean | string;
}

interface CEMMember {
  kind: string;
  name: string;
  type?: { text: string };
  default?: string;
  privacy?: string;
  inheritedFrom?: { name: string; module: string };
  deprecated?: boolean | string;
}

interface CEMManifest {
  modules: CEMModule[];
}

/**
 * The parsed manifest, checked as far as its top level. The analyzer writes the rest in the published
 * Custom Elements Manifest schema, which the interfaces above mirror.
 */
function asCEMManifest(value: unknown, path: string): CEMManifest {
  if (typeof value === 'object' && value !== null && Array.isArray((value as { modules?: unknown }).modules)) {
    return value as CEMManifest;
  }
  throw new Error(`[ai-context] ${path} is not a Custom Elements Manifest: it has no modules list.`);
}

/**
 * Resolve a raw type string, expanding opaque names via the alias map
 * (from types.ts) or the hand-maintained typeExpansions fallback.
 * Handles compound types like "Foo | undefined" by resolving each part.
 * Warns at build time about types that remain unresolved.
 */
function resolveType(rawType: string, typeAliases: Map<string, string>): string {
  // Fast path: already resolved by buildTypeAliasMap
  if (typeAliases.has(rawType)) return typeAliases.get(rawType)!;

  // Fast path: known primitive / trivial
  if (knownPrimitiveTypes.has(rawType)) return rawType;

  const parts = rawType.split('|').map((p) => p.trim());

  // Already a string-literal union (e.g. "'xs' | 'sm' | 'md'"). Every part must be one: a bare quote
  // test also matched indexed accesses like "Intl.DateTimeFormatOptions['dateStyle']", which then
  // passed through opaque and unwarned.
  if (parts.every(isStringLiteral)) return rawType;

  // Resolve compound types: "AvatarSizeValue | undefined" → expand each part
  const resolved = parts.map((part) => {
    if (knownPrimitiveTypes.has(part)) return part;
    if (typeAliases.has(part)) return typeAliases.get(part)!;
    if (typeExpansions[part]) return typeExpansions[part];
    return part; // unresolved
  });
  const result = resolved.join(' | ');

  // Warn about remaining opaque types (not primitive, not string-literal, not array notation)
  for (const part of parts) {
    if (knownPrimitiveTypes.has(part)) continue;
    if (typeAliases.has(part)) continue;
    if (typeExpansions[part]) continue;
    if (isStringLiteral(part)) continue;
    if (part.endsWith('[]')) continue;
    if (part.includes('=>')) continue; // function types
    if (part.includes('<')) continue; // generic types like Partial<...>
    if (part.startsWith('(')) continue; // grouped types like (string | ...)[]
    console.warn(
      `⚠ Unresolved type "${part}" in "${rawType}" — add it to typeExpansions in cem.ts if it expands to a literal union, or to knownPrimitiveTypes if it is a platform type like HTMLElement`,
    );
  }

  return result;
}

/**
 * Extract primitive web components from Custom Elements Manifest.
 * Only includes own props (not inherited DesignSystemProps).
 */
/** The manifest's `deprecated` as the context carries it: the reason, or `''` when it gives none. */
function deprecation(flag: boolean | string | undefined): { deprecated?: string } {
  if (flag === undefined || flag === false) return {};
  return { deprecated: typeof flag === 'string' ? flag : '' };
}

export function extractPrimitives(cemPath?: string): PrimitiveEntry[] {
  const resolvedPath = cemPath ?? resolve(__dirname, '../../../../design-system/3-primitives/custom-elements.json');

  const manifest = asCEMManifest(JSON.parse(readFileSync(resolvedPath, 'utf-8')), resolvedPath);
  const typeAliases = buildTypeAliasMap(resolvedPath);
  const entries: PrimitiveEntry[] = [];

  for (const mod of manifest.modules) {
    for (const decl of mod.declarations ?? []) {
      if (decl.kind !== 'class' || !decl.tagName) continue;

      const ownProps: PropEntry[] = [];
      for (const member of decl.members ?? []) {
        if (member.kind !== 'field') continue;
        if (member.privacy === 'private') continue;
        if (member.inheritedFrom) continue;
        if (member.name.startsWith('_')) continue;
        // Filter out DesignSystem mixin props (shared across all primitives)
        if (member.type?.text?.startsWith('DesignSystemProps[')) continue;

        const rawType = member.type?.text ?? 'unknown';
        const resolvedType = resolveType(rawType, typeAliases);
        ownProps.push({
          name: member.name,
          type: resolvedType,
          optional: member.type?.text?.includes('undefined') ?? false,
          default: member.default,
          ...deprecation(member.deprecated),
        });
      }

      entries.push({
        tagName: decl.tagName,
        className: decl.name,
        description: decl.description || undefined,
        superclass: decl.superclass?.name,
        ownProps,
        ...deprecation(decl.deprecated),
      });
    }
  }

  return entries.sort((a, b) => a.tagName.localeCompare(b.tagName));
}
