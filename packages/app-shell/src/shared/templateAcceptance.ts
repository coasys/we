/**
 * The gate every template passes through on its way in.
 *
 * ## Why an ingest check exists at all
 *
 * A template is data, and WE's whole argument is that data is safe to accept from strangers. That
 * argument only holds where something checks. Two things arrive unchecked today:
 *
 * - **A malformed schema.** `loadSpaceTemplates` decodes a `Template` model's JSON and pushes it
 *   straight into `allTemplates`. A node whose `children` is a string, or whose `props` is an
 *   array, throws inside the renderer — and a throw during render in Solid takes down the tree it
 *   is in, so a space you merely *visited* blanks the app. Nobody had to install anything: the
 *   template synced in with the space.
 * - **A schema reaching past its tier.** `buildTemplateBag` already refuses those references, so
 *   this is not what stops them. What it stops is their *invisibility*: a blocked `$invoke` renders
 *   a button that takes the click and does nothing, and a blocked store read renders an empty list.
 *   A template that is quietly half-broken looks exactly like a template that is fine.
 *
 * ## Refuse, or admit and complain
 *
 * Structural failure is a refusal: there is no rendering of a broken tree that is better than not
 * rendering it, and the alternative is the blank app above.
 *
 * A reference outside the tier is not. Refusing the whole template because one button asked for
 * something it may not have would throw away the ninety-nine that were fine, and the reference is
 * already inert. So it is admitted and reported — which is the first time anybody could have known.
 *
 * An element a template may not mount (`script`, an `iframe`) is the same case: the renderer
 * already draws nothing for it, so it is admitted and reported, with the elements named. A template
 * carrying one is either confused or hostile, and either way the person installing it should hear.
 *
 * A template that **declares** a module in `meta.requires.modules` that this deployment does not have
 * is refused when `hasModule` is passed — at an install, where somebody is choosing. It said it cannot
 * work without the module, so installing it would only add a template that draws absences; the
 * refusal names the module, in words. A module it lists in `optionalModules` instead, or names
 * without declaring, is still admitted, and the install reports it.
 *
 * Semantic validation (does this component exist, does it take this prop) is deliberately *not*
 * run here. It is the expensive half, it runs on every space switch if it runs at all, and its
 * failure mode is mild — an unknown component renders nothing rather than taking the tree down.
 * The editor runs it where it belongs, against the template being written.
 */
import type { HostProvides, TemplateSchema } from '@we/schema-shared';
import {
  declaredModules,
  isTemplateElement,
  readTemplate,
  requiresProblems,
  validateStructure,
} from '@we/schema-shared';

import type { CapabilityGroup, SurfaceReference } from './registries/templateSurface';
import {
  CAPABILITY_GROUPS,
  type InspectOptions,
  inspectTemplateSurface,
  SPACE_TIER,
  templateApiEquivalent,
} from './registries/templateSurface';

export interface TemplateAcceptance {
  /** The template, if it may be used at all. Null means refused — do not add it to the list. */
  schema: TemplateSchema | null;
  /** Why it was refused, for a log or an install dialog. Empty when accepted. */
  refusals: string[];
  /**
   * What the first refusal says, without whose template it is (`is not a valid schema`), so a caller
   * that knows the template by another name (the library's) can say it under that name.
   */
  refusedAs?: string;
  /** Admitted, but these references will resolve to nothing. */
  blocked: SurfaceReference[];
  /**
   * The capability groups the template actually uses, for an install dialog to show.
   *
   * `inspectTemplateSurface` has computed this since it was written and the one production caller
   * dropped it on the floor, which is why nothing could ever say what a template was asking for.
   * Carried through here so the answer reaches the only place it matters — the moment somebody
   * decides whether to install.
   */
  groups: CapabilityGroup[];
  /** Native elements it names that a template may not mount, each once. They will render nothing. */
  refusedElements: string[];
}

export interface AcceptTemplateOptions {
  /** Where it came from, for the message. e.g. `space "Gardening"`, `the marketplace`. */
  origin: string;
  /** The tier it will render at. Defaults to `SPACE_TIER` — the safe answer for anything synced. */
  grants?: readonly CapabilityGroup[];
  /** Operations it may invoke that are not registered yet — see `InspectOptions.operation`. */
  operation?: InspectOptions['operation'];
  /**
   * Whether this deployment has a module. Passed where a template is being installed: a template
   * whose `meta.requires.modules` names one it lacks is refused, with the module named. One it lists
   * in `optionalModules` is not.
   */
  hasModule?: (id: string) => boolean;
  /**
   * What this host provides, passed where a template is being installed: a template whose versioned
   * `meta.requires` asks for something missing, or at a version outside its range, or holds a key
   * this host does not know, is refused, each reason said.
   */
  provides?: HostProvides;
}

/**
 * The modules a template requires (`meta.requires.modules`) that `hasModule` says are not here.
 *
 * Its `optionalModules` are never among them: a template that does without a module where it is
 * absent installs there, which is the point of saying so.
 */
export function missingRequiredModules(schema: unknown, hasModule: (id: string) => boolean): string[] {
  return declaredModules(schema).required.filter((id) => !hasModule(id));
}

/**
 * Judge a decoded template.
 *
 * Takes `unknown` rather than `TemplateSchema` on purpose: the value has just come out of JSON
 * somebody else wrote, and typing the parameter as the thing it is being checked for would be the
 * assumption this function exists to stop making.
 */
export function acceptTemplate(decoded: unknown, options: AcceptTemplateOptions): TemplateAcceptance {
  const structural = validateStructure(decoded);
  if (!structural.valid) {
    const detail = structural.errors
      .filter((error) => error.severity === 'error')
      .slice(0, 5)
      .map((error) => `${error.path}: ${error.message}`);
    return {
      schema: null,
      refusals: [`${templateLabel(options.origin, templateIdentityOf(decoded))} is not a valid schema`, ...detail],
      refusedAs: 'is not a valid schema',
      blocked: [],
      groups: [],
      refusedElements: [],
    };
  }

  const missing = options.hasModule ? missingRequiredModules(decoded, options.hasModule) : [];
  if (missing.length) {
    const name = (decoded as TemplateSchema).meta?.name;
    const modules = missing.map((id) => `"${id}"`).join(', ');
    return {
      schema: null,
      refusals: [
        `${templateLabel(options.origin, templateIdentityOf(decoded))} needs what this deployment does not have`,
        `${name ? `"${name}"` : 'It'} needs the ${modules} module${missing.length === 1 ? '' : 's'}, which this deployment does not have`,
      ],
      refusedAs: 'needs what this deployment does not have',
      blocked: [],
      groups: [],
      refusedElements: [],
    };
  }

  const unmet = options.provides ? requiresProblems(decoded, options.provides) : [];
  if (unmet.length) {
    const name = (decoded as TemplateSchema).meta?.name;
    return {
      schema: null,
      refusals: [
        `${templateLabel(options.origin, templateIdentityOf(decoded))} needs what this host does not provide`,
        ...unmet.map((problem) => `${name ? `"${name}"` : 'It'}: ${problem}`),
      ],
      refusedAs: 'needs what this host does not provide',
      blocked: [],
      groups: [],
      refusedElements: [],
    };
  }

  const { blocked, groups } = inspectTemplateSurface(decoded, options.grants ?? SPACE_TIER, {
    operation: options.operation,
  });
  return {
    // Read as its format: one stored before the version was required is format 1.
    schema: readTemplate(decoded as TemplateSchema),
    refusals: [],
    blocked,
    groups,
    refusedElements: refusedElements(decoded),
  };
}

/**
 * Lowercase node types outside the allowlist, found anywhere in the tree.
 *
 * Walks every object rather than one walker's idea of a child, so a node held in `$defs`, a panel or
 * a prop is found too. A thing counts as a node when it has a string `type` and `props` or
 * `children` beside it — the shape the renderer mounts. Reporting, not enforcement: the renderer is
 * what refuses, so a node this misses is still drawn as nothing.
 */
function refusedElements(schema: unknown): string[] {
  const found = new Set<string>();
  const seen = new WeakSet<object>();
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) return value.forEach(walk);
    const node = value as Record<string, unknown>;
    const type = node.type;
    if (
      typeof type === 'string' &&
      ('props' in node || 'children' in node) &&
      /^[a-z][a-z0-9]*$/.test(type) &&
      !isTemplateElement(type)
    ) {
      found.add(type);
    }
    Object.values(node).forEach(walk);
  };
  walk(schema);
  return [...found].sort();
}

/**
 * What a template is asking for, in the words a person reads at install time.
 *
 * The group descriptions are already written for a human — that is what `CAPABILITY_GROUPS` is —
 * so this is only the join. Sorted so two installs of the same template read the same way rather
 * than in whatever order the walk happened to find them.
 */
export function describeCapabilities(groups: readonly CapabilityGroup[]): string[] {
  return [...groups]
    .sort()
    .map((group) => CAPABILITY_GROUPS[group])
    .filter(Boolean);
}

/** Which template a message is about, so somebody reading it can find the one to fix. */
export interface TemplateIdentity {
  name?: string;
  id?: string;
}

/** `Template "Coasys" (coasys) from your library` — as much of the name and id as is known. */
function templateLabel(origin: string, template: TemplateIdentity = {}): string {
  // Only text names a template: a stored record can say anything, and a warning must not throw.
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const name = text(template.name);
  const id = text(template.id);
  const who = name ? `"${name}"${id && id !== name ? ` (${id})` : ''}` : id ? `"${id}"` : '';
  return `Template ${who ? `${who} ` : ''}from ${origin}`;
}

/** The name and id a decoded template gives itself, read without trusting its shape. */
export function templateIdentityOf(decoded: unknown): TemplateIdentity {
  if (!decoded || typeof decoded !== 'object') return {};
  const { id, meta } = decoded as { id?: unknown; meta?: { name?: unknown } };
  return {
    ...(typeof meta?.name === 'string' ? { name: meta.name } : {}),
    ...(typeof id === 'string' ? { id } : {}),
  };
}

/**
 * One line per problem, for the console. Separated so a dialog can render the same facts its way.
 *
 * `template` names the template in each line; without it the name and id the schema gives itself are
 * used. A blocked reference is worded by why: one with a group is a member the tier does not grant;
 * one without is not on the template surface at all — a store path that is not part of the template
 * API (retired, or never there: a typo reads the same), named with what to write instead where
 * something keeps its behaviour, or an
 * operation the app does not have.
 */
export function describeAcceptance(
  acceptance: TemplateAcceptance,
  origin: string,
  template?: TemplateIdentity,
): string[] {
  const label = templateLabel(
    origin,
    template ?? (acceptance.schema ? templateIdentityOf(acceptance.schema) : undefined),
  );
  const lines = [...acceptance.refusals];
  // Named as the caller knows it, rather than as the refused schema names itself.
  if (template && acceptance.refusedAs && lines.length) lines[0] = `${label} ${acceptance.refusedAs}`;
  const paths = (references: SurfaceReference[]) => references.map((reference) => reference.path).join(', ');

  const notGranted = acceptance.blocked.filter((reference) => reference.group !== null);
  const unknownOps = acceptance.blocked.filter(
    (reference) => reference.group === null && /^ops\./.test(reference.path),
  );
  // Not on the surface: retired, or never there at all. Only a mapped one is known to have moved.
  const offSurface = acceptance.blocked.filter(
    (reference) => reference.group === null && !/^ops\./.test(reference.path),
  );

  if (offSurface.length) {
    const swaps = offSurface.flatMap((reference) => {
      const instead = templateApiEquivalent(reference.path);
      return instead ? [`${reference.path} → ${instead}`] : [];
    });
    lines.push(
      `${label} refers to ${paths(offSurface)}, which ${offSurface.length === 1 ? 'is' : 'are'} not part of the template API.` +
        (swaps.length ? ` Write instead: ${swaps.join('; ')}.` : ''),
    );
  }
  if (unknownOps.length)
    lines.push(
      `${label} invokes ${paths(unknownOps)}, which ${unknownOps.length === 1 ? 'is not an operation' : 'are not operations'} this app has.`,
    );
  if (notGranted.length) lines.push(`${label} refers to ${paths(notGranted)}, which it is not allowed to use here.`);
  if (acceptance.refusedElements.length) {
    const tags = acceptance.refusedElements.map((tag) => `<${tag}>`).join(', ');
    lines.push(`${label} contains ${tags}, which a template may not use. They will not render.`);
  }
  return lines;
}

/**
 * The first reason a refused template gives, short enough for a settings row. A path into a template
 * can run to thirty segments, and only the last few say where to look.
 */
export function describeRefusal(acceptance: TemplateAcceptance): string {
  const first = acceptance.refusals[1] ?? acceptance.refusals[0] ?? '';
  const split = first.indexOf(': ');
  if (split < 0) return first;
  const segments = first.slice(0, split).split('.');
  const where = segments.length > 4 ? `…${segments.slice(-4).join('.')}` : segments.join('.');
  return `${first.slice(split + 2)} (at ${where})`;
}
