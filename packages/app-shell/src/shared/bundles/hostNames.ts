/**
 * What the names this host provides mean, as a template's `meta.requires` lists them: WE's record
 * types and operations and the modules' (from the generated catalogue), and the operations of the apps
 * installed since, each under its declarer's namespace. What an install compares a template's entries
 * with, and what the editor and the assistant fill a template's lists from.
 */
import { bundleNamespace, moduleNamespace, operationIri, workflowIri } from '@we/backend-shared';
import { listOperations } from '@we/entities';
import { contextData, hostNames, mergeNameSources, type NameSources } from '@we/schema-shared';

import { storedTypeIri } from './requiredRecordTypes';

const generated = hostNames(contextData);

/** `isModule` tells a module's namespace from an installed app's, whose operations are both registered by id. */
export function liveHostNames(isModule: (namespace: string) => boolean): NameSources {
  const operations: Record<string, string> = {};
  for (const name of listOperations()) {
    if (generated.operations[name]) continue;
    const dot = name.indexOf('.');
    const namespace = name.slice(0, dot);
    operations[name] = operationIri(
      isModule(namespace) ? moduleNamespace(namespace) : bundleNamespace(namespace),
      name.slice(dot + 1),
    );
  }
  return mergeNameSources(generated, { operations });
}

/**
 * The record types a space keeps, by name, at the IRIs their stored definitions give them: a type an
 * app brought (`we://bundle/<id>/<Name>`) or one the community made (`we://shape/<uuid>/<Name>`).
 */
export function spaceTypeNames(
  shapes: readonly { name: string; shapeId?: string; manifest?: Parameters<typeof storedTypeIri>[0]['manifest'] }[],
): Partial<NameSources> {
  const recordTypes: Record<string, string> = {};
  for (const shape of shapes) {
    const iri = storedTypeIri(shape);
    if (iri) recordTypes[shape.name] = iri;
  }
  return { recordTypes };
}

/**
 * The flows a space has, by name. A flow has no identity beyond its name within its space, unlike a
 * type, so each is listed as this space's own: enough for a template to say it needs the flow, and
 * for a host it is taken to to see that it lacks it.
 */
export function spaceFlowNames(flows: readonly { name: string }[]): Partial<NameSources> {
  return { workflows: Object.fromEntries(flows.map((flow) => [flow.name, workflowIri('we://space/', flow.name)])) };
}
