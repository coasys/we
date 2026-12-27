import { CORE_RECORD_NAMESPACE, type EntityManifest } from '@we/backend-shared';

import { AudioBlock } from './AudioBlock';
import { CalloutBlock } from './CalloutBlock';
import { CodeBlock } from './CodeBlock';
import { CollectionBlock } from './CollectionBlock';
import type { CoreEntityDef } from './defs';
import { DividerBlock } from './DividerBlock';
import { EmbedBlock } from './EmbedBlock';
import { EventBlock } from './EventBlock';
import { FileBlock } from './FileBlock';
import { ImageBlock } from './ImageBlock';
import { Involvement } from './Involvement';
import { InvolvementType } from './InvolvementType';
import { LinkBlock } from './LinkBlock';
import { LocationBlock } from './LocationBlock';
import { CORE_OPERATIONS } from './operations';
import { TagBlock } from './TagBlock';
import { TaskBlock } from './TaskBlock';
import { TaskState } from './TaskState';
import { TextBlock } from './TextBlock';
import { Topic } from './Topic';
import { VideoBlock } from './VideoBlock';
import { Wiring } from './Wiring';

// The neutral contract, on the package's public surface. The conformance assertions that hold the
// AD4M lane to it live beside that lane's generated classes (@we/backend-ad4m src/models).
export * from './types';
import { AgentSettings } from './AgentSettings';
import { Amendment } from './Amendment';
import { BundleListing } from './BundleListing';
import { Conversation } from './Conversation';
import { DirectMessage } from './DirectMessage';
import { EdgeRoute } from './EdgeRoute';
import { ModelRun } from './ModelRun';
import { MutedAgent } from './MutedAgent';
import { Placement } from './Placement';
import { Policy } from './Policy';
import { ReadMarker } from './ReadMarker';
import { Relationship } from './Relationship';
import { RelationshipType } from './RelationshipType';
import { Role } from './Role';
import { RoleGrant } from './RoleGrant';
import { RoleRevocation } from './RoleRevocation';
import { Shape } from './Shape';
import { WE_NODE_ENTITY, WE_NODE_RELATIONS } from './shared';
import { Signal } from './Signal';
import { SignalType } from './SignalType';
import { Space } from './Space';
import { SpaceLandmark } from './SpaceLandmark';
import { SpacePreference } from './SpacePreference';
import { SpaceTemplatePreference } from './SpaceTemplatePreference';
import { Template } from './Template';
import { TemplateVersion } from './TemplateVersion';
import { Theme } from './Theme';
import { TypeStyle } from './TypeStyle';

export { WE_NODE_ENTITY, WE_NODE_RELATIONS };

/**
 * Every core definition, in the order the manifest publishes them. This file is the assembly
 * point and nothing else: each entity is authored in its own module under `entities/` or
 * `blocks/`, and `scripts/generateClasses.mjs` turns these same definitions into the decorated
 * AD4M classes — the manifest is the source of truth, the classes are its artifact.
 */
export const CORE_DEFS: Record<string, CoreEntityDef> = {
  AgentSettings,
  AudioBlock,
  BundleListing,
  CalloutBlock,
  CodeBlock,
  CollectionBlock,
  Conversation,
  DirectMessage,
  DividerBlock,
  EdgeRoute,
  EmbedBlock,
  EventBlock,
  FileBlock,
  ImageBlock,
  Involvement,
  InvolvementType,
  LinkBlock,
  LocationBlock,
  MutedAgent,
  Placement,
  ReadMarker,
  Relationship,
  RelationshipType,
  Role,
  RoleGrant,
  RoleRevocation,
  Wiring,
  Policy,
  Shape,
  Signal,
  SignalType,
  Space,
  SpacePreference,
  SpaceLandmark,
  SpaceTemplatePreference,
  TagBlock,
  TaskBlock,
  TaskState,
  Template,
  TemplateVersion,
  TextBlock,
  Topic,
  Theme,
  Amendment,
  ModelRun,
  TypeStyle,
  VideoBlock,
};

/** A WeNode-based entity inherits the shared relations; its own come first, as declared. */
function assemble(def: CoreEntityDef) {
  if (def.base !== 'WeNode') return def.entity;
  return { ...def.entity, relations: { ...def.entity.relations, ...WE_NODE_RELATIONS } };
}

export const CORE_MANIFEST: EntityManifest = {
  version: '4',
  // Every built-in field declares its predicate, so this names only the classes: `we://Space`.
  namespace: CORE_RECORD_NAMESPACE,
  entities: {
    ...Object.fromEntries(Object.entries(CORE_DEFS).map(([name, def]) => [name, assemble(def)])),
    WeNode: WE_NODE_ENTITY,
  },
  operations: CORE_OPERATIONS,
};

export { CORE_OPERATIONS };
