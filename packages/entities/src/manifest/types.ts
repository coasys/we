/**
 * GENERATED from the manifest definitions — do not edit here.
 *
 * The neutral model contract: one interface per core entity, defining the fields any backend
 * must present for it. The AD4M lane's generated classes are held to these by the conformance
 * assertions beside them (@we/backend-ad4m src/models/conformance.ts); another backend's
 * implementations (runtime-compiled like backend-inmemory, or generated) are what these
 * interfaces exist to type. Fields and the accessor methods consumers call — query sugar is
 * backend ergonomics, not contract.
 *
 * Rebuild with `pnpm --filter @we/entities generate:types`.
 */
import type { RecordInstance, WeNodeRecord } from './base';

export type { RecordInstance, WeNodeRecord };

export type InvolvementSemantic = 'responsible' | 'reviewing' | 'committed' | 'interested' | 'declined';
export type SignalMode = 'toggle' | 'vote' | 'rating' | 'slider';
export type SignalAggregate = 'count' | 'mean' | 'sum' | 'median';
export type SignalSemantic = 'approval' | 'quality' | 'relevance' | 'agreement' | 'custom';
export type TaskStateSemantic = 'open' | 'active' | 'blocked' | 'done' | 'cancelled';

export interface AgentSettingsRecord extends RecordInstance {
  currentTemplateId: string;
  defaultTemplateId: string;
  appTemplateId: string;
  installedBundles?: unknown;
  currentThemeId: string;
  defaultThemeId: string;
  systemLightThemeId: string;
  systemDarkThemeId: string;
  displayPreferences?: unknown;
  datasetOrder?: unknown;
  globalSpaceJoined: boolean;
  globalSpaceUrl: string;
  useSpaceTemplate: boolean;
  useTemplateTheme: boolean;
  followTemplateUpdates: boolean;
  themeScope: string;
  installedModules?: unknown;
  moduleSettings?: unknown;
  hiddenTemplates: TemplateRecord[];
  installedThemes: ThemeRecord[];
  spaceTemplatePreferences: SpaceTemplatePreferenceRecord[];
  addHiddenTemplates(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeHiddenTemplates(value: string | { id: string }, batch?: string): Promise<unknown>;
  setHiddenTemplates(values: (string | { id: string })[], batch?: string): Promise<unknown>;
  addInstalledThemes(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeInstalledThemes(value: string | { id: string }, batch?: string): Promise<unknown>;
  setInstalledThemes(values: (string | { id: string })[], batch?: string): Promise<unknown>;
  addSpaceTemplatePreferences(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeSpaceTemplatePreferences(value: string | { id: string }, batch?: string): Promise<unknown>;
  setSpaceTemplatePreferences(values: (string | { id: string })[], batch?: string): Promise<unknown>;
}

export interface AudioBlockRecord extends WeNodeRecord {
  title: string;
  artist: string;
  audioUrl: string;
  duration: number;
  albumArt: string;
  version: number;
}

export interface BundleListingRecord extends WeNodeRecord {
  name: string;
  description: string;
  icon: string;
  origin: string;
  slug: string;
  version: number;
  bundleId: string;
  kind: string;
  bundle: string | null;
  screenshots: string[];
  addScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  setScreenshots(values: (string | { id: string })[], batch?: string): Promise<unknown>;
}

export interface CalloutBlockRecord extends WeNodeRecord {
  text: string;
  variant: string;
  icon: string;
  version: number;
}

export interface CodeBlockRecord extends WeNodeRecord {
  code: string;
  language: string;
  title: string;
  version: number;
}

export interface CollectionBlockRecord extends WeNodeRecord {
  kind: string;
  mode: string;
  title: string;
  description: string;
  slug: string;
  editorState: string | null;
  textContent: string;
  version: number;
  sourceRef: string;
  sourceName: string;
  autoExtract?: boolean;
  extractionTargets?: unknown;
  children: string[];
  arranges: string[];
  gathers?: string;
  board?: CollectionBlockRecord;
  extracted: string[];
  recognised: string[];
  amendments: string[];
  addChildren(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeChildren(value: string | { id: string }, batch?: string): Promise<unknown>;
  setChildren(values: (string | { id: string })[], batch?: string): Promise<unknown>;
  addArranges(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeArranges(value: string | { id: string }, batch?: string): Promise<unknown>;
  setArranges(values: (string | { id: string })[], batch?: string): Promise<unknown>;
  setBoard(value: Pick<CollectionBlockRecord, 'id'>): Promise<unknown>;
}

export interface ConversationRecord extends WeNodeRecord {
  key: string;
  members?: unknown;
  title: string;
  state: string;
  lastAt: string;
  lastSentAt: string;
  lastFrom: string;
  lastText: string;
}

export interface DirectMessageRecord extends WeNodeRecord {
  conversation: string;
  key: string;
  from: string;
  text: string;
  reactsTo: string;
  sentAt: string;
  editedAt: string;
  deleted: boolean;
}

export interface DividerBlockRecord extends WeNodeRecord {
  style: string;
  version: number;
}

export interface EdgeRouteRecord extends RecordInstance {
  sourceAnchor: string;
  targetAnchor: string;
  points?: unknown;
  connection?: string;
}

export interface EmbedBlockRecord extends WeNodeRecord {
  url: string;
  target: string;
  targetType: string;
  label: string;
  thumbnail: string;
  sourceAuthor: string;
  sourceName: string;
  displayMode: string;
  version: number;
}

export interface EventBlockRecord extends WeNodeRecord {
  occurrence: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  allDay: boolean;
  version: number;
  location?: LocationBlockRecord;
  setLocation(value: Pick<LocationBlockRecord, 'id'>): Promise<unknown>;
}

export interface FileBlockRecord extends WeNodeRecord {
  title: string;
  name: string;
  url: string;
  mimeType: string;
  size: number;
  version: number;
}

export interface ImageBlockRecord extends WeNodeRecord {
  src: string;
  altText: string;
  width: number;
  height: number;
  version: number;
}

export interface InvolvementRecord extends RecordInstance {
  agent: string;
  kind: string;
  note: string;
  node?: string;
}

export interface InvolvementTypeRecord extends WeNodeRecord {
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  semantic: 'responsible' | 'reviewing' | 'committed' | 'interested' | 'declined';
  reflexive: boolean;
  appliesTo?: unknown;
  retired: boolean;
  schemaVersion: number;
}

export interface LinkBlockRecord extends WeNodeRecord {
  url: string;
  title: string;
  description: string;
  thumbnail: string;
  version: number;
}

export interface LocationBlockRecord extends WeNodeRecord {
  name: string;
  latitude?: number;
  longitude?: number;
  address: string;
  city?: string;
  countryCode?: string;
  country?: string;
  version: number;
}

export interface MutedAgentRecord extends WeNodeRecord {
  did: string;
  description: string;
}

export interface PlacementRecord extends RecordInstance {
  nodeType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  contentScale: number;
  rotation: number;
  z: number;
  color: string;
  cardShape: string;
  rank: number;
  node?: string;
}

export interface ReadMarkerRecord extends WeNodeRecord {
  nodeId: string;
  spaceUuid: string;
  lastReadAt: string;
}

export interface RelationshipRecord extends WeNodeRecord {
  connection: string;
  relationshipTypeId: string;
  label: string;
  description: string;
  sourceType: string;
  targetType: string;
  source?: string;
  target?: string;
}

export interface RelationshipTypeRecord extends WeNodeRecord {
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  inverseName: string;
  directed: boolean;
  schemaVersion: number;
}

export interface RoleRecord extends RecordInstance {
  slug: string;
  name: string;
  description: string;
  icon: string;
  color: string;
}

export interface RoleGrantRecord extends RecordInstance {
  role: string;
  agent: string;
}

export interface RoleRevocationRecord extends RecordInstance {
  grant: string;
}

export interface WiringRecord extends RecordInstance {
  bundle: string;
  slots?: unknown;
}

export interface PolicyRecord extends RecordInstance {
  document?: unknown;
}

export interface ShapeRecord extends WeNodeRecord {
  name: string;
  description: string;
  icon: string;
  shapeId: string;
  version: number;
  forkedFrom: string;
  definition: string | null;
}

export interface SignalRecord extends RecordInstance {
  signalTypeId: string;
  value: number;
}

export interface SignalTypeRecord extends WeNodeRecord {
  name: string;
  slug: string;
  description: string;
  icon: string;
  iconSecondary: string;
  step: number;
  rangeMin: number;
  rangeMax: number;
  mode: 'toggle' | 'vote' | 'rating' | 'slider';
  aggregate: 'count' | 'mean' | 'sum' | 'median';
  semantic: 'approval' | 'quality' | 'relevance' | 'agreement' | 'custom';
  allowChange: boolean;
  retired: boolean;
  valueType: string;
  schemaVersion: number;
}

export interface SpaceRecord extends WeNodeRecord {
  uuid: string;
  url?: string;
  name: string;
  description: string;
  discovery: string;
  avatar?: string;
  coverImage?: string;
  hue?: number;
  defaultTemplateId: string;
  defaultThemeId: string;
  enabledModules?: unknown;
  enabledViews?: unknown;
  slotViews?: unknown;
  calendars?: unknown;
  placedViews?: unknown;
  bundles?: unknown;
  extractionTargets?: unknown;
  autoInterpret: boolean;
  threadMode: string;
  moduleSettings?: unknown;
  archivedWorkflows?: unknown;
  taskWorkflowRule: string;
  location?: LocationBlockRecord;
  taskStates: string[];
  typeStyles: string[];
  root?: CollectionBlockRecord;
  landmarks: string[];
  setLocation(value: Pick<LocationBlockRecord, 'id'>): Promise<unknown>;
  addTaskStates(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeTaskStates(value: string | { id: string }, batch?: string): Promise<unknown>;
  setTaskStates(values: (string | { id: string })[], batch?: string): Promise<unknown>;
  setRoot(value: Pick<CollectionBlockRecord, 'id'>): Promise<unknown>;
}

export interface SpacePreferenceRecord extends WeNodeRecord {
  spaceUuid: string;
  mutedModules?: unknown;
  moduleSettings?: unknown;
  hiddenViews?: unknown;
  templateId: string;
  themeId: string;
}

export interface SpaceLandmarkRecord extends RecordInstance {
  name: string;
  node?: string;
}

export interface SpaceTemplatePreferenceRecord extends WeNodeRecord {
  spaceUrl: string;
  preference: string;
}

export interface TagBlockRecord extends WeNodeRecord {
  name: string;
  color: string;
  version: number;
}

export interface TaskBlockRecord extends WeNodeRecord {
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string;
  assignee: string;
  version: number;
}

export interface TaskStateRecord extends WeNodeRecord {
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  semantic: 'open' | 'active' | 'blocked' | 'done' | 'cancelled';
  retired: boolean;
  approvals: number;
  approverKind: string;
  evidence?: unknown;
  schemaVersion: number;
}

export interface TemplateRecord extends WeNodeRecord {
  name: string;
  description: string;
  icon: string;
  origin: string;
  version: number;
  slug: string;
  schema: string | null;
  themeId: string;
  role: string;
  screenshots: string[];
  addScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  setScreenshots(values: (string | { id: string })[], batch?: string): Promise<unknown>;
}

export interface TemplateVersionRecord extends RecordInstance {
  template: string;
  version: number;
  schema: string | null;
}

export interface TextBlockRecord extends WeNodeRecord {
  style: string;
  listItem: string;
  level: number;
  checked: boolean;
  align: string;
  direction: string;
  text: string;
  marks?: unknown;
  source: string;
  version: number;
}

export interface TopicRecord extends WeNodeRecord {
  name: string;
  description: string;
  icon: string;
  color: string;
}

export interface ThemeRecord extends WeNodeRecord {
  name: string;
  description: string;
  icon: string;
  origin: string;
  slug: string;
  version: number;
  css: string | null;
  overrides: string | null;
  screenshots: string[];
  addScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  removeScreenshots(value: string | { id: string }, batch?: string): Promise<unknown>;
  setScreenshots(values: (string | { id: string })[], batch?: string): Promise<unknown>;
}

export interface AmendmentRecord extends RecordInstance {
  property: string;
  previousValue: string;
  newValue: string;
  nodeType: string;
  node?: string;
  run?: ModelRunRecord;
  setRun(value: Pick<ModelRunRecord, 'id'>): Promise<unknown>;
}

export interface ModelRunRecord extends RecordInstance {
  kind: string;
  model: string;
  trigger: string;
  outcome: string;
  error: string;
  recordCount: number;
  detail?: unknown;
  prompt: string;
  output: string;
}

export interface TypeStyleRecord extends RecordInstance {
  nodeType: string;
  color: string;
  display?: unknown;
  controls?: unknown;
  authoring?: unknown;
}

export interface VideoBlockRecord extends WeNodeRecord {
  title: string;
  url: string;
  duration: number;
  thumbnail: string;
  provider: string;
  version: number;
}
