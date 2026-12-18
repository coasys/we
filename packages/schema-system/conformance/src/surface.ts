/**
 * The template surface as data: `vectors/surface.json`.
 *
 * What a template may name in WE, and what the host does with each name, is decided in
 * `templateSurface.ts` — every store member classified into a capability group, the tiers that grant
 * groups, where each host contract's members live, and the declared operations' groups. Another
 * implementation (the Rust renderer, a second host) needs the same table, and needs every flag on it:
 * the group alone is not the security decision. `arity` pins an action to the space on screen,
 * `ambient` lets it run with nobody asking, `destructive` puts the host's question in front of it,
 * and `chatRequest` and `options` say which of a call's arguments the host rewrites.
 *
 * So the table is recorded here from the evaluated TypeScript, never parsed out of its source, and
 * carries no line numbers: an edit above a store must not change the file. `tests/vectors.test.ts`
 * records it again and fails when the committed file is stale.
 */
import { operationSurfaceEntries } from '../../../app-shell/src/shared/registries/operationGroups.ts';
import {
  APP_TIER,
  CAPABILITY_GROUPS,
  CHROME_TIER,
  CONTRACT_HOMES,
  PRE_SIGN_IN_TIER,
  SPACE_TIER,
  TEMPLATE_SURFACE,
} from '../../../app-shell/src/shared/registries/templateSurface.ts';

/** One classified member, as the file lists it. Flags that are not set are left out. */
export type SurfaceMember =
  | { wiring: true }
  | {
      group: string;
      kind: 'state' | 'action';
      destructive?: true;
      ambient?: true;
      arity?: number;
      chatRequest?: true;
      options?: { at: number; drop?: readonly string[]; set?: Record<string, unknown> };
    };

export interface SurfaceFile {
  version: 1;
  /** Each capability group, with the sentence an install screen shows for it. */
  groups: Record<string, string>;
  /** The groups each tier grants: what a space template, an installed app, its sign-in screen and WE's own chrome get. */
  tiers: { space: string[]; app: string[]; preSignIn: string[]; chrome: string[] };
  /**
   * Every store member, by `store.member`, in the order the stores declare them. `wiring` is never in
   * any bag. A member a host contract holds is reached under the contract's namespace, never here
   * (see `contracts`).
   */
  members: Record<string, SurfaceMember>;
  /** Where WE keeps each host contract's members: by namespace, then store, its members. */
  contracts: Record<string, Record<string, string[]>>;
  /**
   * The declared operations a template reaches as `ops.<name>`, by name: the group holding one at
   * all needs, the categories whose entity is chosen at the call, and its flags. The core operations;
   * a module's or a bundle's join when it is installed.
   */
  operations: Record<string, { group: string; chosen: string[]; destructive?: true; ambient?: true }>;
}

export function recordSurface(): SurfaceFile {
  const members: Record<string, SurfaceMember> = {};
  for (const [store, entries] of Object.entries(TEMPLATE_SURFACE))
    for (const [member, spec] of Object.entries(entries)) {
      if (spec === 'wiring') {
        members[`${store}.${member}`] = { wiring: true };
        continue;
      }
      members[`${store}.${member}`] = {
        group: spec.group,
        kind: spec.kind,
        ...(spec.destructive ? { destructive: true as const } : {}),
        ...(spec.ambient ? { ambient: true as const } : {}),
        ...(spec.arity !== undefined ? { arity: spec.arity } : {}),
        ...(spec.chatRequest ? { chatRequest: true as const } : {}),
        ...(spec.options ? { options: spec.options } : {}),
      };
    }

  const operations: SurfaceFile['operations'] = {};
  const entries = operationSurfaceEntries();
  for (const name of Object.keys(entries).sort()) {
    const spec = entries[name];
    operations[name] = {
      group: spec.group,
      chosen: [...spec.chosen],
      ...(spec.destructive ? { destructive: true as const } : {}),
      ...(spec.ambient ? { ambient: true as const } : {}),
    };
  }

  return {
    version: 1,
    groups: { ...CAPABILITY_GROUPS },
    tiers: {
      space: [...SPACE_TIER],
      app: [...APP_TIER],
      preSignIn: [...PRE_SIGN_IN_TIER],
      chrome: [...CHROME_TIER],
    },
    members,
    contracts: Object.fromEntries(
      Object.entries(CONTRACT_HOMES).map(([namespace, stores]) => [
        namespace,
        Object.fromEntries(Object.entries(stores).map(([store, names]) => [store, [...names]])),
      ]),
    ),
    operations,
  };
}
