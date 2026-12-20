/**
 * GENERATED — the AD4M lane's entity implementations, from `@we/entities`' manifest, living where
 * they belong: in the adapter that registers them. Everything else in the application reaches
 * these only through the entity proxies on `@we/entities`, which resolve to whatever this adapter
 * registered at connect time; importing from here is asking for one specific backend's
 * implementation by name, which only this package's own wiring and SDNA install have any
 * business doing.
 */
export * from './AgentSettings';
export * from './Amendment';
export * from './AudioBlock';
export * from './BundleListing';
export * from './CalloutBlock';
export * from './CodeBlock';
export * from './CollectionBlock';
export * from './Conversation';
export * from './DirectMessage';
export * from './DividerBlock';
export * from './EdgeRoute';
export * from './EmbedBlock';
export * from './EventBlock';
export * from './FileBlock';
export * from './ImageBlock';
export * from './Involvement';
export * from './InvolvementType';
export * from './LinkBlock';
export * from './LocationBlock';
export * from './ModelRun';
export * from './MutedAgent';
export * from './Placement';
export * from './Policy';
export * from './ReadMarker';
export * from './Relationship';
export * from './RelationshipType';
export * from './Role';
export * from './RoleGrant';
export * from './RoleRevocation';
export * from './Shape';
export * from './Signal';
export * from './SignalType';
export * from './Space';
export * from './SpaceLandmark';
export * from './SpacePreference';
export * from './SpaceTemplatePreference';
export * from './TagBlock';
export * from './TaskBlock';
export * from './TaskState';
export * from './Template';
export * from './TemplateVersion';
export * from './TextBlock';
export * from './Theme';
export * from './Topic';
export * from './TypeStyle';
export * from './VideoBlock';
export * from './Wiring';
export { WeNode } from './WeNode';

// Type-only, and load-bearing: importing the conformance assertions is what places them in every
// build graph that includes this barrel, so a class drifting from its neutral interface fails the
// build rather than waiting to be noticed.
export type { AssertClassesSatisfyContract } from './conformance';
