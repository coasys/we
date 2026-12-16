import { resolve } from 'node:path';

import { designSystemKeys } from '@we/design-utils';
import type { FunctionDeclaration, JSDoc, Symbol as TsSymbol, Type } from 'ts-morph';
import { Node, Project } from 'ts-morph';

import type { ComponentEntry, PropEntry } from '../types.js';

/**
 * Extract component props by scanning for exported PascalCase function declarations
 * whose first parameter is typed with a `*Props` interface or type alias.
 *
 * Works for any package structure — no `.types.ts` convention required.
 * Props are resolved via ts-morph regardless of where the type is defined
 * (same file, separate .types.ts file, or another package entirely).
 *
 * @param dir — absolute path to the source directory to scan
 * @param source — label to stamp on each ComponentEntry ('components' | 'widgets')
 */
export function extractComponentProps(dir: string, source: 'components' | 'widgets'): ComponentEntry[] {
  // Use the package's tsconfig so ts-morph can resolve workspace imports
  // (e.g. @we/design-types, @we/design-utils/solid) via bundler module resolution
  const tsConfigFilePath = resolve(dir, '..', 'tsconfig.json');
  const project = new Project({ tsConfigFilePath, skipAddingFilesFromTsConfig: true });

  return extractFromDir(project, dir, source).sort((a, b) => a.name.localeCompare(b.name));
}

function extractFromDir(project: Project, dir: string, source: 'components' | 'widgets'): ComponentEntry[] {
  const sourceFiles = project.addSourceFilesAtPaths([`${dir}/**/*.ts`, `${dir}/**/*.tsx`]);
  const entries: ComponentEntry[] = [];
  const seen = new Set<string>();

  for (const sourceFile of sourceFiles) {
    const filePath = sourceFile.getFilePath();
    // Skip test, spec, and story files
    if (/\.(test|spec|stories)\./i.test(filePath)) continue;

    for (const fn of sourceFile.getFunctions()) {
      if (!fn.isExported()) continue;

      const name = fn.getName();
      if (!name || !/^[A-Z]/.test(name)) continue;
      if (seen.has(name)) continue;

      const firstParam = fn.getParameters()[0];
      if (!firstParam) continue;

      // Check the type annotation text — works for both regular and destructured params
      // e.g. "CircleButtonProps", "DropdownMenuProps", "SomeComponentProps<T>"
      const typeAnnotation = firstParam.getTypeNode()?.getText();
      if (!typeAnnotation || !/Props(?:$|<)/.test(typeAnnotation)) continue;

      const paramType = firstParam.getType();

      seen.add(name);

      const props: PropEntry[] = [];
      const shapes: Record<string, string> = {};
      for (const sym of paramType.getProperties()) {
        const decl = sym.getDeclarations()[0];
        if (!decl) continue;
        // Only include props declared in workspace source, not from
        // framework types (e.g. JSX.HTMLAttributes from solid-js/react)
        const declPath = decl.getSourceFile().getFilePath();
        if (declPath.includes('/node_modules/')) continue;

        let typeText = sym.getTypeAtLocation(decl).getText(decl);
        const optional = !!(sym.getFlags() & 16777216); // ts.SymbolFlags.Optional
        if (optional) typeText = typeText.replace(/ \| undefined$/, '');
        const deprecated = docTag(sym, 'deprecated');
        collectShapes(sym.getTypeAtLocation(decl), decl, shapes);
        props.push({
          name: sym.getName(),
          type: typeText,
          optional,
          default: docTag(sym, 'default'),
          ...(deprecated !== undefined ? { deprecated } : {}),
        });
      }

      const aiTag = getAiDescription(fn, paramType);
      const superclassTag = getSuperclassTag(fn, paramType);

      // When a superclass is declared, filter out props that belong to that
      // superclass so only own/specific props are stored (mirrors how
      // PrimitiveEntry.ownProps works for web components).
      const ownProps = superclassTag ? filterOwnProps(props) : props;

      const deprecated = deprecationOf(fn.getJsDocs());
      entries.push({
        name,
        description: aiTag || undefined,
        ...(deprecated !== undefined ? { deprecated } : {}),
        superclass: superclassTag || undefined,
        props: ownProps,
        source,
        ...(Object.keys(shapes).length ? { shapes } : {}),
      });
    }
  }

  return entries;
}

/** The text of one JSDoc tag on a prop; empty where the tag says nothing, absent where there is none. */
function docTag(sym: TsSymbol, name: string): string | undefined {
  return sym
    .getJsDocTags()
    .find((tag) => tag.getName() === name)
    ?.getText()
    .map((part) => part.text)
    .join('')
    .trim();
}

/** A type with more fields than this has a page of its own, and one line would not say it. */
const MAX_SHAPE_FIELDS = 20;

/**
 * The fields of the workspace types a prop takes, by the name its type is printed with, so a reader
 * can write the value. Types of data only: a callback's parameters are handed over, not written.
 */
function collectShapes(type: Type, at: Node, shapes: Record<string, string>): void {
  const text = (part: Type) => part.getText(at).replace(/import\("[^"]*"\)\./g, '');
  const element = type.getArrayElementType();
  if (element) return collectShapes(element, at, shapes);

  const symbol = type.getAliasSymbol() ?? type.getSymbol();
  const declared = symbol?.getDeclarations()[0];
  const ours = !!declared && !declared.getSourceFile().getFilePath().includes('/node_modules/');

  if (type.isUnion()) {
    const alias = ours ? type.getAliasSymbol()?.getName() : undefined;
    const parts = type.getUnionTypes();
    const objects = parts.filter(
      (part) => (part.isObject() || part.isIntersection()) && !part.getCallSignatures().length,
    );
    if (alias && objects.length > 1 && !(alias in shapes)) shapes[alias] = parts.map(text).join(' | ');
    for (const part of objects) collectShapes(part, at, shapes);
    return;
  }
  if (!(type.isObject() || type.isIntersection()) || type.getCallSignatures().length) return;
  if (!symbol || !ours) return;
  if (!Node.isInterfaceDeclaration(declared) && !Node.isTypeAliasDeclaration(declared)) return;

  const fields = type.getProperties();
  if (symbol.getName() in shapes || !fields.length || fields.length > MAX_SHAPE_FIELDS) return;
  const written = fields.flatMap((field) => {
    const fieldType = field.getTypeAtLocation(at);
    const data = !fieldType.getNonNullableType().getCallSignatures().length;
    const optional = field.isOptional();
    const name = text(fieldType).replace(optional ? / \| undefined$/ : /$^/, '');
    return data ? [`${field.getName()}${optional ? '?' : ''}: ${name}`] : [];
  });
  if (written.length) shapes[symbol.getName()] = `{ ${written.join(', ')} }`;
}

/** Look for an @ai JSDoc tag on the function, then fall back to the Props type declaration. */
function getAiDescription(fn: FunctionDeclaration, paramType: Type): string | undefined {
  const fnAi = getAiTagFromJsDocs(fn.getJsDocs());
  if (fnAi) return fnAi;

  const sym = paramType.getSymbol() ?? paramType.getAliasSymbol();
  for (const decl of sym?.getDeclarations() ?? []) {
    if (Node.isInterfaceDeclaration(decl) || Node.isTypeAliasDeclaration(decl)) {
      const typeAi = getAiTagFromJsDocs(decl.getJsDocs());
      if (typeAi) return typeAi;
    }
  }

  return undefined;
}

/** Look for a @superclass JSDoc tag on the function or Props type declaration. */
function getSuperclassTag(fn: FunctionDeclaration, paramType: Type): string | undefined {
  const tag = getTagFromJsDocs(fn.getJsDocs(), 'superclass');
  if (tag) return tag;

  const sym = paramType.getSymbol() ?? paramType.getAliasSymbol();
  for (const decl of sym?.getDeclarations() ?? []) {
    if (Node.isInterfaceDeclaration(decl) || Node.isTypeAliasDeclaration(decl)) {
      const typeTag = getTagFromJsDocs(decl.getJsDocs(), 'superclass');
      if (typeTag) return typeTag;
    }
  }

  return undefined;
}

/**
 * When a superclass is declared, filter out props whose names belong to the
 * design system base — those are inherited and documented separately in the
 * AI context under "Design System Props".
 */
function filterOwnProps(props: PropEntry[]): PropEntry[] {
  return props.filter((p) => !DS_PROP_NAMES.has(p.name));
}

// Canonical set of DesignSystemProps property names, sourced directly from
// @we/design-utils so this never drifts from the actual DS prop set.
// When superclass is set, these (plus 'reverse', a common per-component addition
// alongside designSystemKeys — see Card/Row/Column/Grid) are omitted from own
// props and documented separately under "Design System Props".
const DS_PROP_NAMES = new Set<string>([...designSystemKeys, 'reverse']);

function getAiTagFromJsDocs(jsDocs: JSDoc[]): string | undefined {
  return getTagFromJsDocs(jsDocs, 'ai');
}

/** A `@deprecated` tag's text, `''` for a bare tag, or undefined without one. */
function deprecationOf(jsDocs: JSDoc[]): string | undefined {
  for (const jsDoc of jsDocs)
    for (const tag of jsDoc.getTags()) if (tag.getTagName() === 'deprecated') return tag.getCommentText()?.trim() ?? '';
  return undefined;
}

function getTagFromJsDocs(jsDocs: JSDoc[], tagName: string): string | undefined {
  for (const jsDoc of jsDocs) {
    for (const tag of jsDoc.getTags()) {
      if (tag.getTagName() === tagName) return tag.getCommentText()?.trim();
    }
  }
  return undefined;
}
