/**
 * A theme's colours stated as roles, re-declared where an element re-points the roles.
 *
 * The writer puts a theme's settings on its root as inline variables, and a custom property resolves
 * where it is declared: `button: { fill: 'accent' }` is `--we-theme-button-fill: var(--we-role-accent)`
 * on the root, and what every button below inherits is the root's accent, already resolved. A `tone`
 * re-points `--we-role-accent` on an element further down, and the button inside it kept the root's
 * colour. An inverted surface re-points the field roles, and a theme's `input: { fill: 'field' }`
 * kept the page's field the same way.
 *
 * So each themed root carries an id (`data-we-themed-root`), and one rule per root re-declares the
 * theme's role-valued component and type variables on every element that re-points roles
 * (`ROLE_SCOPE_ATTR` in @we/tokens), scoped to that root and stopping at the next themed root inside
 * it. There they resolve against the roles as re-pointed. Where nothing is re-pointed they resolve to
 * what they always did.
 */
import { isBuiltInRole } from '@we/design-utils';
import { ROLE_SCOPE_ATTR } from '@we/tokens';

/**
 * The attribute naming a themed root, for the rule that reaches the elements under it. Its own name,
 * not the app's `data-we-theme-scope`: that one marks the boundary a space theme's CSS is confined
 * to, and the page root, which every theme writes to, must not match it.
 */
export const THEME_SCOPE_ATTR = 'data-we-themed-root';

let nextScope = 0;
const scopeIds = new WeakMap<HTMLElement, string>();
const scopeSheets = new WeakMap<HTMLElement, HTMLStyleElement>();

/**
 * The theme's variables a re-pointed role reaches: a component's or a type role's, or a colour the
 * theme names for itself (`wash: 'accent-soft'`), stated as a role. A built-in role's own pin is not
 * among them: a tone re-points the roles it means to, and no others.
 */
export function roleValuedVariables(styles: Record<string, string>): [string, string][] {
  return Object.entries(styles).filter(
    ([prop, value]) =>
      (prop.startsWith('--we-theme-') ||
        prop.startsWith('--we-type-') ||
        (prop.startsWith('--we-role-') && !isBuiltInRole(prop.slice('--we-role-'.length)))) &&
      value.includes('var(--we-role-'),
  );
}

/** The rule for one root: its role-valued variables, re-declared on the elements under it that re-point roles. */
export function roleScopeRule(id: string, declarations: [string, string][]): string {
  const body = declarations.map(([prop, value]) => `${prop}: ${value};`).join(' ');
  return `@scope ([${THEME_SCOPE_ATTR}='${id}']) to ([${THEME_SCOPE_ATTR}]) { [${ROLE_SCOPE_ATTR}] { ${body} } }`;
}

/**
 * Mark `root` as a themed root and write its rule, beside it: in the document's head, or in the
 * shadow root it is drawn in. Every themed root is marked, with a rule or without, so a theme inside
 * another stops the outer one's rule at its edge.
 */
export function writeRoleScope(root: HTMLElement, styles: Record<string, string>): void {
  if (typeof root.setAttribute !== 'function') return;
  let id = scopeIds.get(root);
  if (!id) {
    id = String(++nextScope);
    scopeIds.set(root, id);
  }
  root.setAttribute(THEME_SCOPE_ATTR, id);
  const declarations = roleValuedVariables(styles);
  const existing = scopeSheets.get(root);
  if (!declarations.length) {
    existing?.remove();
    scopeSheets.delete(root);
    return;
  }
  const doc = root.ownerDocument;
  if (!doc?.createElement) return;
  const sheet = existing ?? doc.createElement('style');
  sheet.dataset.weThemedRoot = id;
  sheet.textContent = roleScopeRule(id, declarations);
  if (!sheet.isConnected) {
    const home = root.getRootNode?.();
    const parent = home && 'host' in home ? (home as ShadowRoot) : doc.head;
    parent?.append(sheet);
  }
  scopeSheets.set(root, sheet);
}

/** Take a root's mark and rule away, when its theme is cleared. */
export function clearRoleScope(root: HTMLElement): void {
  root.removeAttribute?.(THEME_SCOPE_ATTR);
  scopeSheets.get(root)?.remove();
  scopeSheets.delete(root);
}
