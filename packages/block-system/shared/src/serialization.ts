import type { ParentRef, PropertySchema, RecordInstance } from '@we/backend-shared';
import type { FileData } from '@we/entities';
import {
  asFileField,
  dataURIToFileData,
  getFileStore,
  postBlockId,
  postEditBlockId,
  runEntityTransaction,
  runOperation,
  threadSubject,
} from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';

import type { CollectionContentBlock, ContentBlock, ContentDocument, TextContentBlock } from './content';
import {
  isCollectionBlock,
  isContentBlockArray,
  isContentDocument,
  isTextBlock,
  toPortableText,
  walkBlocks,
} from './content';
import { type BlockNode, flattenBlocks } from './kernels/flattenBlocks';
import { type EditedBlock, planPostEdit, type StoredBlock } from './kernels/planPostEdit';
import { marksField, marksOf, mentionChanges, mentionedDids } from './marks';
import type { CollectionMode } from './modes';
import { isReconcilable } from './modes';
import { getBlockRegistration, getRegisteredBlockEntities } from './registry';
import { decodeEditorState, encodeBase64Utf8 } from './utils';

/**
 * The dataset a block tree persists into — whatever handle the connected backend takes. This
 * module speaks only the neutral model contract: metadata that used to come from decorator
 * introspection comes from the manifest, transactions and file storage from the runners the
 * backend registered, and the model calls from the entity proxies. Nothing here names a backend.
 */
type BlockDataset = unknown;

/** A block instance as this module handles it: the contract base plus whatever fields its type declares. */
type BlockRecord = RecordInstance & Record<string, unknown>;

/** What a save may hand over — see {@link normalizeInput}. */
export type ContentInput = ContentBlock[] | ContentDocument;

/**
 * An entity's own properties: the core vocabulary's, or — for a block type a module brings — the
 * schema its registration carries. Without the second a module's block was written with none of its
 * fields: a poll in a post landed with no question.
 */
function ownProperties(entity: string): Record<string, PropertySchema> {
  const core = CORE_MANIFEST.entities[entity];
  if (core) return core.properties;
  return getRegisteredBlockEntities().find((reg) => reg.entity === entity)?.schema?.properties ?? {};
}

/** The manifest's answer to "which of this entity's fields hold file-stored content". */
function fileFieldNames(entity: string | undefined): string[] {
  if (!entity) return [];
  const properties = ownProperties(entity);
  return Object.keys(properties).filter((name) => properties[name].format === 'file');
}

/** The manifest's answer to "which fields does this entity declare at all". */
function propertyNames(entity: string): string[] {
  return Object.keys(ownProperties(entity));
}

/** The registry key a text block persists through. */
const TEXT_TYPE = 'block';

/**
 * How deep a walk of the `children` relation will go.
 *
 * `children` is a multi-writer link set in a shared dataset: no writer reads the current set
 * before appending, which is what makes concurrent additions safe, and is also why nothing can stop
 * two agents between them producing a cycle. Neither of them did anything wrong; the graph is
 * simply not guaranteed to be a tree, and code that assumed it was recursed forever. Deleting a
 * collection that had one was impossible — the delete ran inside a transaction and never returned,
 * so the collection could not be removed by any means the app offered.
 *
 * A visited set is the real fix and both walkers now carry one. The depth cap is the belt: a
 * degenerate but acyclic tree — a thousand nested collections, which nothing legitimate produces —
 * would otherwise still exhaust the stack. Well past any real composition; a hand-built document
 * nests single figures.
 */
const MAX_BLOCK_DEPTH = 64;

/** Fields on a content block that are the composition's, not the model's. */
const CONTENT_OWN = new Set(['_type', '_key', 'content', 'children', 'markDefs', '__assetNames']);

// ── Text block ⇄ record ──────────────────────────────────────────────────────

/**
 * A text block as `TextBlock` fields. The record speaks Portable Text's vocabulary — `style`,
 * `listItem`, `level` — with `align`/`direction` as WE extensions, so the stored form and the
 * interchange form say the same thing in the same words. `marks` is written only when there are
 * any: a block without them stores no link, and reads back as one unmarked span.
 */
export function textBlockToRecord(block: TextContentBlock): Record<string, unknown> {
  return {
    style: block.style ?? 'normal',
    listItem: block.listItem ?? '',
    level: block.level ?? 0,
    checked: !!block.checked,
    align: block.align ?? '',
    direction: block.direction ?? '',
    text: block.text ?? '',
    marks: marksField(block.marks),
    version: 1,
  };
}

/**
 * The inverse of {@link textBlockToRecord}. Tolerant by construction: a record with only `text`
 * — a transcript turn, a note — is a paragraph, which is what every field's absence means.
 */
export function recordToTextBlock(record: Record<string, unknown>): TextContentBlock {
  const block: TextContentBlock = { _type: 'block', text: typeof record.text === 'string' ? record.text : '' };
  if (typeof record.id === 'string' && record.id) block._key = record.id;
  const style = typeof record.style === 'string' ? record.style : '';
  block.style = style === 'h1' || style === 'h2' || style === 'h3' || style === 'blockquote' ? style : 'normal';
  const listItem = typeof record.listItem === 'string' ? record.listItem : '';
  if (listItem === 'bullet' || listItem === 'number' || listItem === 'check') block.listItem = listItem;
  const level = typeof record.level === 'number' ? record.level : Number(record.level ?? 0);
  if (level > 0) block.level = level;
  if (record.checked === true) block.checked = true;
  if (typeof record.align === 'string' && record.align && record.align !== 'left') block.align = record.align;
  if (record.direction === 'rtl') block.direction = 'rtl';
  const marks = marksOf(record.marks);
  if (marks.length) block.marks = marks;
  return block;
}

// ── Custom block ⇄ record ────────────────────────────────────────────────────

/**
 * Extract property values from a content block for a given model entity.
 * Only includes properties that exist on both the block and the model.
 */
export function extractBlockData(entity: string, block: ContentBlock): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const source: Record<string, unknown> = isTextBlock(block) ? textBlockToRecord(block) : block;
  for (const propName of propertyNames(entity)) {
    if (CONTENT_OWN.has(propName)) continue;
    if (propName in source && source[propName] !== undefined) data[propName] = source[propName];
  }
  return data;
}

/**
 * The fields a block writes to its **model** — {@link extractBlockData}, with every file-format
 * property as the file's data rather than an address.
 *
 * The model layer runs a file property's value through the file-storage language on every write
 * (`createExpression`), and that language wants `{ data_base64, name, file_type }`; hand it an
 * address string and it fails inside the language. So the models get the payload — a `FileData`
 * object as the input component produced it, or the data URI a loaded block carries turned back
 * into one (with the original upload name, so content addressing lands on the same expression) —
 * and only the blob, which is a projection and never written back through a language, carries
 * the addresses `preUploadFileAssets` resolves them to. Uploading the same bytes twice returns the
 * same address, so the double write costs nothing but the round trip.
 */
function modelData(entity: string, block: ContentBlock): Record<string, unknown> {
  const data = extractBlockData(entity, block);
  const fields = block as unknown as Record<string, unknown>;
  const assetNames = fields.__assetNames as Record<string, string> | undefined;
  for (const prop of fileFieldNames(entity)) {
    const value = data[prop];
    if (typeof value === 'string' && value.startsWith('data:')) {
      data[prop] = dataURIToFileData(value, assetNames?.[prop] ?? prop);
    }
  }
  return data;
}

/** entity name → the registry node type its blocks carry as `_type`. */
function nodeTypeForEntity(entity: string): string | undefined {
  if (entity === 'TextBlock') return TEXT_TYPE;
  if (entity === 'CollectionBlock') return 'collection';
  for (const reg of getRegisteredBlockEntities()) {
    if (reg.entity === entity) return reg.nodeTypes.find((t) => t !== 'root') ?? reg.nodeTypes[0];
  }
  return undefined;
}

/** A persisted record as a content block, without its children. */
function recordToBlock(record: BlockRecord, entity: string): ContentBlock {
  if (entity === 'TextBlock') return recordToTextBlock(record);
  const nodeType = nodeTypeForEntity(entity) ?? entity;
  const block: ContentBlock = { _type: nodeType, _key: record.id };
  for (const propName of propertyNames(entity)) {
    if (CONTENT_OWN.has(propName) || propName === 'editorState' || propName === 'textContent') continue;
    const value = record[propName];
    if (value === undefined || value === null || value === '') continue;
    block[propName] = value;
  }
  if (entity === 'CollectionBlock') (block as CollectionContentBlock).content = [];
  return block;
}

// ── Derived projections ──────────────────────────────────────────────────────

/** Text properties to extract per block type for the textContent search index. */
const TEXT_FIELDS_BY_TYPE: Record<string, string[]> = {
  link: ['title', 'description'],
  code: ['title'],
  task: ['title', 'description'],
  callout: ['text'],
  audio: ['title'],
  video: ['title'],
  file: ['title', 'name'],
  event: ['title', 'description', 'location'],
  location: ['name', 'address'],
  tag: ['name'],
  image: ['altText'],
};

const TEXT_CONTENT_MAX_CHARS = 5000;

/**
 * Concatenate all human-readable text in a composition into a single normalised string suitable
 * for full-text search indexing. Whitespace is collapsed to single spaces and the result is capped
 * at TEXT_CONTENT_MAX_CHARS, truncated at the nearest word boundary.
 */
export function extractTextContent(blocks: readonly ContentBlock[]): string {
  const parts: string[] = [];
  walkBlocks(blocks, (block) => {
    if (isTextBlock(block)) {
      const text = (block.text ?? '').trim();
      if (text) parts.push(text);
      return;
    }
    for (const field of TEXT_FIELDS_BY_TYPE[block._type] ?? []) {
      const value = block[field];
      if (typeof value === 'string' && value.trim()) parts.push(value.trim());
    }
  });

  const normalised = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (normalised.length <= TEXT_CONTENT_MAX_CHARS) return normalised;

  const truncated = normalised.slice(0, TEXT_CONTENT_MAX_CHARS);
  const lastSpace = truncated.lastIndexOf(' ');
  return lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;
}

/**
 * Every DID mentioned anywhere in a composition, de-duplicated, in document order.
 *
 * Read off the `mention` marks rather than parsed out of text, which is the whole point of the
 * edge: handles are mutable and not unique, so a text scan matches the wrong agent whenever two
 * people share a display name and misses one who has since renamed. The editor knows exactly who
 * was picked from the typeahead; the mark preserves that.
 *
 * De-duplicated because the relation is a set — mentioning someone three times in a post is one
 * fact about that post — and ordered because a set built from document order at least reads
 * predictably when displayed.
 */
export function extractMentions(blocks: readonly ContentBlock[]): string[] {
  const dids: string[] = [];
  walkBlocks(blocks, (block) => {
    if (!isTextBlock(block)) return;
    for (const did of mentionedDids(block.marks)) if (!dids.includes(did)) dids.push(did);
  });
  return dids;
}

/** The blob a root carries: the Portable Text projection, encoded as a stored file. */
export function encodeEditorState(blocks: readonly ContentBlock[]): {
  data_base64: string;
  name: string;
  file_type: string;
} {
  return {
    data_base64: encodeBase64Utf8(JSON.stringify(toPortableText(blocks))),
    name: 'editor-state.json',
    file_type: 'application/json',
  };
}

// ── Model helpers ────────────────────────────────────────────────────────────

/** Block model instance that has a children to-many relation */
interface BlockWithChildren extends RecordInstance {
  children: string[];
  // Promise<unknown>, matching the neutral accessor contract — a caller of addChildren gets a
  // completion signal, not a value.
  addChildren: (id: string, batch?: string) => Promise<unknown>;
}

function hasChildrenRelation(block: RecordInstance): block is BlockWithChildren {
  return 'addChildren' in block && typeof (block as BlockWithChildren).addChildren === 'function';
}

function hasChildren(block: RecordInstance): block is BlockWithChildren {
  return Array.isArray((block as BlockWithChildren).children);
}

/**
 * The replies hanging off a record — `WeNode.responses`, as ids.
 *
 * Read structurally rather than through a class, because what is on the other end of `we://response`
 * is whatever somebody replied with, and the relation is declared on `WeNode` rather than on any
 * one model.
 */
function responsesOf(block: RecordInstance): string[] {
  const responses = (block as { responses?: unknown }).responses;
  return Array.isArray(responses) ? responses.filter((uri): uri is string => typeof uri === 'string') : [];
}

/** Returns true if a value looks like a FileData object (data_base64 + file_type). */
function isFileData(value: unknown): value is FileData {
  return (
    typeof value === 'object' &&
    value !== null &&
    'data_base64' in value &&
    'file_type' in value &&
    typeof (value as FileData).data_base64 === 'string'
  );
}

/**
 * Whatever a save handed over, as blocks plus the base keys of an edit.
 *
 * The caller's own block objects are returned, not copies: persisting stamps `_key` onto them, and
 * a composer that holds the document reconciles against those keys next time.
 */
function normalizeInput(input: ContentInput): { blocks: ContentBlock[]; base?: string[] } {
  if (isContentDocument(input)) return { blocks: input.blocks, base: input.base };
  if (isContentBlockArray(input)) return { blocks: input };
  throw new Error('The content is not a composition (expected blocks or a document)');
}

// ── File assets ──────────────────────────────────────────────────────────────

/**
 * Upload any `FileData` values (or data: URIs round-tripped from {@link resolveExpressionAddresses}
 * — see `dataURIToFileData` in @we/entities) on file-format properties to file storage, and return a
 * patched copy where those values are replaced with the resulting expression addresses (e.g.
 * "QmLang://QmHash"). This keeps the blob small (CIDs instead of raw base64 payloads) and ensures a
 * model's create() path receives a string it can store directly rather than a FileData object.
 *
 * For an unchanged asset round-tripped through resolveExpressionAddresses, `__assetNames` (stamped
 * there) carries the *original* upload name forward — required because file storage is
 * content-addressed on name + size + file_type + data_base64, so re-uploading identical bytes under
 * a different name would produce a different address than the original, orphaning the old one for
 * no reason.
 */
async function preUploadFileAssets(dataset: BlockDataset, blocks: ContentBlock[]): Promise<ContentBlock[]> {
  const fileStore = getFileStore();
  const out: ContentBlock[] = [];
  for (const block of blocks) {
    const patched: ContentBlock = { ...block };
    const fields = patched as unknown as Record<string, unknown>;
    const assetNames = fields.__assetNames as Record<string, string> | undefined;
    delete fields.__assetNames;
    const registration = getBlockRegistration(block._type);
    if (registration && fileStore && !isTextBlock(block)) {
      for (const propName of fileFieldNames(registration.entity)) {
        const value = fields[propName];
        const fileData = isFileData(value)
          ? value
          : typeof value === 'string' && value.startsWith('data:')
            ? dataURIToFileData(value, assetNames?.[propName] ?? propName)
            : undefined;
        if (fileData) fields[propName] = await fileStore.store(dataset, fileData);
      }
    }
    if (isCollectionBlock(patched)) {
      patched.content = await preUploadFileAssets(dataset, patched.content ?? []);
    }
    out.push(patched);
  }
  return out;
}

/**
 * Resolve any expression-address strings on file-format properties to data URIs via the dataset.
 * The read-side counterpart to preUploadFileAssets — called before rendering or editing so stored
 * CIDs (e.g. "QmLang://QmHash") are replaced with renderable data URIs.
 */
export async function resolveExpressionAddresses(
  dataset: BlockDataset,
  blocks: readonly ContentBlock[],
): Promise<ContentBlock[]> {
  const fileStore = getFileStore();
  const out: ContentBlock[] = [];
  for (const block of blocks) {
    const patched: ContentBlock = { ...block };
    const fields = patched as unknown as Record<string, unknown>;
    const registration = getBlockRegistration(block._type);
    if (registration && fileStore && !isTextBlock(block)) {
      for (const propName of fileFieldNames(registration.entity)) {
        const val = fields[propName];
        // Only attempt resolution for values holding an address — the "://" is its hallmark, and it
        // is also what skips inline data URIs from a backend that stores nothing out-of-band.
        if (typeof val === 'string' && val.includes('://')) {
          try {
            const data = await fileStore.fetch(dataset, val);
            if (data) {
              fields[propName] = `data:${data.file_type};base64,${data.data_base64}`;
              // Carry the original upload name forward — preUploadFileAssets needs it to reuse this
              // exact address if the asset goes unchanged through an edit round trip.
              if (typeof data.name === 'string') {
                fields.__assetNames = {
                  ...(fields.__assetNames as Record<string, string> | undefined),
                  [propName]: data.name,
                };
              }
            }
          } catch {
            // Leave original value if resolution fails (e.g. offline / bad address)
          }
        }
      }
    }
    if (isCollectionBlock(patched)) {
      patched.content = await resolveExpressionAddresses(dataset, patched.content ?? []);
    }
    out.push(patched);
  }
  return out;
}

/**
 * A stored composition, as something another dataset can be written from.
 *
 * Two things stop a composition moving as it is stored:
 *
 * - **Its files are addresses in this dataset's storage.** Nobody outside the dataset can fetch
 *   them, so a copy that kept them would draw a broken picture for everybody but its author. They
 *   are resolved to payloads here, and writing the post in the destination uploads them again — under
 *   their original names, which `resolveExpressionAddresses` carries forward.
 * - **Its keys are record ids in this dataset.** In another they name nothing, so they come off.
 *
 * `only` narrows it to one block, by its key, wherever it sits in the composition — a picture taken out
 * of a post rather than the post.
 *
 * `null` for a value that is not a composition — a record written by something else, or nothing —
 * and for a key the composition does not hold.
 */
export async function copyableContent(
  dataset: BlockDataset,
  editorState: unknown,
  only?: string,
): Promise<ContentBlock[] | null> {
  const decoded = decodeEditorState(editorState);
  if (!decoded) return null;
  const blocks = only ? findByKey(decoded, only) : decoded;
  if (!blocks) return null;
  return withoutKeys(await resolveExpressionAddresses(dataset, blocks));
}

function findByKey(blocks: readonly ContentBlock[], key: string): ContentBlock[] | null {
  for (const block of blocks) {
    if (block._key === key) return [block];
    if (isCollectionBlock(block)) {
      const inner = findByKey(block.content ?? [], key);
      if (inner) return inner;
    }
  }
  return null;
}

function withoutKeys(blocks: readonly ContentBlock[]): ContentBlock[] {
  return blocks.map((block) => {
    const { _key: _dropped, ...rest } = block;
    return isCollectionBlock(block) ? { ...rest, content: withoutKeys(block.content ?? []) } : rest;
  });
}

// ── Mentions ─────────────────────────────────────────────────────────────────

/** A model exposing `WeNode`'s mentions relation — every block root does, but the type is erased. */
interface NodeWithMentions {
  mentions: string[];
  addMentions(target: string | string[], batch?: string): Promise<void>;
  removeMentions(target: string | string[], batch?: string): Promise<void>;
}

function hasMentions(model: unknown): model is RecordInstance & NodeWithMentions {
  return typeof (model as NodeWithMentions)?.addMentions === 'function';
}

/**
 * Reconcile a root's `we://mention` edges against the mentions in its composition.
 *
 * A read-modify-write, which every other relation on `WeNode` avoids — and correct here for the
 * reason the field's docstring gives: the author owns the text, so they own every mention in it,
 * and there is no second writer to race. Contrast `participants`, where each agent appends only
 * itself precisely because a rewrite would drop whoever lost.
 *
 * Diffed rather than cleared-and-rewritten so that editing a post's wording does not churn links
 * for the mentions it kept — each removed link is a network write, and an unchanged edge should
 * cost nothing.
 */
/**
 * Write what a composition's root stores about its document: the encoded document a renderer draws
 * from, its plain text, and a mention link per person it names.
 *
 * All three are projections of the blocks, so every path that changes the blocks ends here — a
 * composer's create, an edit's reconcile, and a composition written record by record
 * (`refreshComposition`). One place, so they cannot come to disagree about what a document stores.
 * The mention links after the save: `addMentions` writes links, a separate operation from the
 * property write, with nothing to add to that round trip.
 */
async function writeCompositionState(
  root: RecordInstance,
  blocks: readonly ContentBlock[],
  batchId?: string,
): Promise<void> {
  const record = root as RecordInstance & Record<string, unknown>;
  if ('editorState' in record) {
    record.editorState = asFileField(encodeEditorState(blocks));
    record.textContent = extractTextContent(blocks);
  }
  await root.save(batchId);
  await writeMentions(root, blocks, batchId);
}

/**
 * Derive a composition's stored document from the blocks already inside it.
 *
 * For a composition written record by record rather than through `core.createPost` — a space
 * starter's posts, say, which arrive as a `CollectionBlock` and the blocks it contains. Until this
 * runs the root stores no document, and a renderer, which draws from the stored document alone for
 * speed, shows it empty. Answers whether there was a composition to write.
 */
export async function refreshComposition(
  dataset: BlockDataset,
  rootUri: string,
  options: { batchId?: string } = {},
): Promise<boolean> {
  const resolved = await resolveBlockInstance(dataset, rootUri);
  if (!resolved) return false;
  const blocks = await childrenToBlocks(dataset, resolved.model);
  await writeCompositionState(resolved.model, blocks, options.batchId);
  return true;
}

async function writeMentions(root: RecordInstance, blocks: readonly ContentBlock[], batchId?: string): Promise<void> {
  if (!hasMentions(root)) return;

  const wanted = extractMentions(blocks);
  const current = Array.isArray(root.mentions) ? root.mentions : [];
  if (!wanted.length && !current.length) return;

  const { add: added, remove: removed } = mentionChanges(current, wanted);

  if (added.length) await root.addMentions(added, batchId);
  if (removed.length) await root.removeMentions(removed, batchId);
}

// ── Create ───────────────────────────────────────────────────────────────────

/**
 * Where a new root attaches: an existing record and the relation of it the root joins, by name.
 *
 * The two anchors that matter mean different things: `children` puts a message *inside* a channel
 * (composition — what a container is made of), `responses` hangs a reply *off* any `WeNode`
 * (discourse — what was said about it). Where the root belongs is the caller's knowledge; how the
 * backend stores that relation is the backend's, so nothing here names it.
 */
export type BlockAnchor = ParentRef;

// ── A post, as a declared operation ─────────────────────────────────────────────

export interface WritePostOptions {
  /** The agent writing it — the operation runs as them. */
  invoker: string;
  /** What the root is for — see `CreateBlocksOptions.kind`. */
  kind?: string;
  /**
   * Who owns the root's children (`'document'` | `'feed'` | `'collaborative'`). Defaults to
   * `'document'` when a `kind` is given: what is written here persists an editor's document, which
   * is what document mode is. Left unset with no `kind`, so a caller outside the vocabulary writes
   * neither field.
   */
  mode?: CollectionMode;
  /** Scalars beside `kind` and `mode` — where a copied post came from. Only the root's own fields are written. */
  fields?: Record<string, string>;
  /** The collection it is a child of. */
  container?: string;
  /** The record it answers, making it a response threaded under that record's thread subject. */
  respondsTo?: string;
  /** The `ModelRun` that wrote it, when a model did. */
  generatedBy?: string;
  /** The invocation's id — a replay supplies the original; otherwise a fresh one. */
  invocationId?: string;
}

export interface PlanPostOptions extends Omit<WritePostOptions, 'invoker'> {
  /**
   * Where `core.createPost` runs inside the operation invoked, when another operation calls it —
   * `COMPOSE_CARD_POST` for a card composed on a canvas — so the blocks' planned ids match.
   */
  within?: readonly string[];
  /** See {@link StateEntry}. Absent, a task's state is written as the author set it. */
  stateEntry?: StateEntry;
}

/**
 * Where a task's state can be written straight away, for a state the space's workflow asks agreement
 * for: `asks`, and the state a task may be in until it is agreed. A host with no workflow answers
 * `{ asks: false, state }`.
 *
 * The write check refuses a state that asks for agreement written as a field, by anyone, so a save
 * cannot carry one. What the save writes instead is the block as it was (an edit) or the state it may
 * start in (a new task); the move is asked for once the save has landed, and it is in the plan's
 * `moves` for the caller to ask.
 */
export type StateEntry = (state: string) => { asks: boolean; state: string };

/** A task's state the caller asks for once the save has landed. */
export interface StateMove {
  record: string;
  to: string;
}

/** The fields of an entity that hold a task's state — the ones its manifest says read the state vocabulary. */
function stateFieldNames(entity: string): string[] {
  const properties = ownProperties(entity);
  return Object.keys(properties).filter(
    (name) => (properties[name] as PropertySchema & { vocabulary?: string }).vocabulary === 'taskState',
  );
}

/**
 * A block's fields with any state that asks for agreement taken out: for a new block, the state it may
 * start in instead; for one that exists, nothing, so it stays where it is. The state asked for is added
 * to `moves`.
 */
function holdBackStates(
  entity: string,
  fields: Record<string, unknown>,
  record: string,
  isNew: boolean,
  entry: StateEntry | undefined,
  moves: StateMove[],
): Record<string, unknown> {
  if (!entry) return fields;
  let out = fields;
  for (const name of stateFieldNames(entity)) {
    const value = fields[name];
    if (typeof value !== 'string' || !value) continue;
    const { asks, state } = entry(value);
    if (!asks) continue;
    out = { ...out };
    if (isNew && state !== value) out[name] = state;
    else delete out[name];
    moves.push({ record, to: value });
  }
  return out;
}

/** One block as `core.createPost` takes it. */
interface PlannedBlock {
  key: string;
  entity: string;
  fields: Record<string, unknown>;
  parent?: string;
}

/** The block at `path` — positions from the top down, through each collection's content — or undefined. */
function blockAt(blocks: readonly ContentBlock[], path: readonly number[]): ContentBlock | undefined {
  let level: readonly ContentBlock[] | undefined = blocks;
  let found: ContentBlock | undefined;
  for (const index of path) {
    found = level?.[index];
    if (!found) return undefined;
    level = isCollectionBlock(found) ? (found.content ?? []) : undefined;
  }
  return found;
}

/**
 * A composer's document as `core.createPost`'s args: what the host works out before the operation
 * runs, because it needs a file store and the block registry, which an operation has neither of.
 *
 * Files are uploaded first; each block gets the id the operation will give it (`postBlockId`), so the
 * root's stored document can name every block before any is written; the blocks are listed in
 * document order with the planned id of the collection each sits in; and the root's derived fields
 * — the encoded document, its plain text, who it mentions — are computed from the same blocks. A
 * reply's thread subject is read here too (`threadSubject`), since which entity it is is something
 * only a read can say.
 *
 * Stamps `_key` onto the blocks handed in, so a composer holding the document can reconcile against
 * it later.
 */
export async function planPost(
  dataset: BlockDataset,
  input: ContentInput,
  options: PlanPostOptions = {},
): Promise<{ invocationId: string; args: Record<string, unknown>; moves: StateMove[] }> {
  const { kind, mode = kind ? 'document' : undefined, fields, container, respondsTo, generatedBy, within } = options;
  const invocationId = options.invocationId ?? crypto.randomUUID();
  const { blocks } = normalizeInput(input);
  const uploaded = await preUploadFileAssets(dataset, blocks);

  /*
    The tree as the registry reads it, flattened by the kernel; each block then takes the id its key
    plans, stamped on the block handed in and on its uploaded copy alike.
  */
  const toNodes = (authored: readonly ContentBlock[]): BlockNode[] =>
    authored.map((block) => {
      const registration = getBlockRegistration(isTextBlock(block) ? TEXT_TYPE : block._type);
      if (!registration) return { fields: {} };
      return {
        entity: registration.entity,
        fields: modelData(registration.entity, block),
        ...(isCollectionBlock(block) ? { content: toNodes(block.content ?? []) } : {}),
      };
    });
  const flat = flattenBlocks(toNodes(blocks));
  const ids = new Map<string, string>();
  for (const block of flat) ids.set(block.key, await postBlockId(invocationId, block.key, within));
  const moves: StateMove[] = [];
  const planned: PlannedBlock[] = flat.map((block) => {
    const id = ids.get(block.key)!;
    blockAt(blocks, block.path)!._key = id;
    const stored = blockAt(uploaded, block.path);
    if (stored) stored._key = id;
    return {
      key: block.key,
      entity: block.entity,
      fields: holdBackStates(block.entity, block.fields, id, true, options.stateEntry, moves),
      ...(block.parentKey !== undefined ? { parent: ids.get(block.parentKey)! } : {}),
    };
  });

  const rootFields = new Set(propertyNames('CollectionBlock'));
  const root: Record<string, unknown> = {
    ...Object.fromEntries(Object.entries(fields ?? {}).filter(([name, value]) => value && rootFields.has(name))),
    ...(kind ? { kind } : {}),
    ...(mode ? { mode } : {}),
    editorState: asFileField(encodeEditorState(uploaded)),
    textContent: extractTextContent(uploaded),
  };
  const thread = respondsTo ? await threadSubject(dataset, respondsTo) : null;
  return {
    invocationId,
    moves,
    args: {
      root,
      blocks: planned,
      mentions: extractMentions(blocks),
      ...(container ? { container } : {}),
      ...(respondsTo ? { respondsTo } : {}),
      ...(thread ? { thread: thread.id, threadEntity: thread.entity } : {}),
      ...(generatedBy ? { generatedBy } : {}),
    },
  };
}

/**
 * Write a composed document through `core.createPost` — the composer's save and an agent's
 * `write_post` alike — and answer with the post's id. Fails with the operation's error, and then
 * nothing of the post has landed.
 */
export async function writePost(
  dataset: BlockDataset,
  input: ContentInput,
  options: WritePostOptions,
): Promise<string> {
  const { invoker, ...rest } = options;
  const { invocationId, args } = await planPost(dataset, input, rest);
  return (await runOperation('core.createPost', args, { dataset, invoker, invocationId })) as string;
}

// ── An edit, as a declared operation ─────────────────────────────────────────────

/**
 * A post's root as an edit loads it: its stored document, as the backend reads it — what the edit
 * says it loaded, for `core.updatePost` to tell whether somebody else saved in between. In whatever
 * form the backend gives it, since it is only ever compared with what the same backend reads.
 * Undefined when the post cannot be read.
 */
export async function postLoaded(dataset: BlockDataset, post: string): Promise<PostLoaded | undefined> {
  const found = await resolveBlockInstance(dataset, post);
  return found ? { editorState: (found.model as { editorState?: unknown }).editorState ?? null } : undefined;
}

/** What an edit of a post says it loaded — see {@link postLoaded}. */
export interface PostLoaded {
  editorState: unknown;
}

export interface PreparePostEditOptions {
  /** The invocation's id. A fresh one otherwise: a failed run spends its id, so a retry plans again. */
  invocationId?: string;
  /**
   * Whether the person saving may edit a block that is stored — the space's policy, asked by whoever
   * holds it. Absent, every block is theirs to edit.
   */
  mayEdit?: (block: { entity: string; id: string; author?: string }) => boolean;
  /** See {@link StateEntry}. */
  stateEntry?: StateEntry;
  /** The root as the author loaded it, for the operation to say whether somebody else saved since. */
  loaded?: PostLoaded;
}

/** What `core.updatePost` is invoked with, and what the caller says and asks around it. */
export interface PreparedPostEdit {
  invocationId: string;
  args: Record<string, unknown>;
  /** How many blocks somebody else wrote whose edit or removal is left out, for the person to be told. */
  withheld: number;
  /** States asked for once the save has landed. */
  moves: StateMove[];
}

/**
 * An edit of a composed document as `core.updatePost`'s args: the blocks stored under the post now,
 * read here; the difference from the document, worked out by the kernel (`planPostEdit`); and what the
 * root stores, encoded from the blocks as they will be once the edit lands.
 *
 * Refuses a collection that is not a document, for the reason `reconcileBlocks` does: the document is
 * the whole truth only about something one author wrote, and an edit of a channel would take out every
 * message the author's document does not mention.
 *
 * Stamps `_key` onto the blocks handed in, as `planPost` does.
 */
export async function preparePostEdit(
  dataset: BlockDataset,
  post: string,
  input: ContentInput,
  options: PreparePostEditOptions = {},
): Promise<PreparedPostEdit> {
  const resolved = await resolveBlockInstance(dataset, post);
  if (!resolved) throw new Error('That post is no longer there.');
  const root = resolved.model as BlockRecord & { kind?: string; mode?: string; updatedAt?: unknown };
  if (!isReconcilable(root.mode)) {
    throw new Error(
      `An edit of '${root.kind || 'untitled'}' was refused: it is in '${root.mode}' mode, not 'document', and ` +
        'saving a document over it would take out everything else written in it.',
    );
  }

  // What is stored now, each collection's blocks in its order.
  const stored: StoredBlock[] = [];
  const models = new Map<string, Resolved>();
  const seen = new Set<string>();
  async function read(parent: RecordInstance, depth: number): Promise<void> {
    if (!hasChildren(parent) || depth > MAX_BLOCK_DEPTH) return;
    for (const id of parent.children) {
      if (seen.has(id)) continue;
      seen.add(id);
      const found = await resolveBlockInstance(dataset, id);
      if (!found) continue;
      models.set(id, found);
      const fields = extractBlockData(found.entity, found.model as unknown as ContentBlock);
      const author = typeof found.model.author === 'string' ? found.model.author : undefined;
      stored.push({
        id,
        entity: found.entity,
        parent: parent.id,
        fields,
        ...(options.mayEdit && !options.mayEdit({ entity: found.entity, id, ...(author ? { author } : {}) })
          ? { editable: false }
          : {}),
      });
      await read(found.model, depth + 1);
    }
  }
  await read(root, 0);

  const { blocks: authored, base } = normalizeInput(input);
  // Compared as stored — a file as its address — and written as the model takes it, a file as its data.
  const uploaded = await preUploadFileAssets(dataset, authored);
  const toEdited = (list: readonly ContentBlock[]): EditedBlock[] =>
    list.map((block) => {
      const registration = getBlockRegistration(isTextBlock(block) ? TEXT_TYPE : block._type);
      return {
        ...(typeof block._key === 'string' && block._key ? { id: block._key } : {}),
        ...(registration ? { entity: registration.entity } : {}),
        fields: registration ? extractBlockData(registration.entity, block) : {},
        ...(isCollectionBlock(block) ? { content: toEdited(block.content ?? []) } : {}),
      };
    });
  const plan = planPostEdit({
    post,
    stored,
    base: base ?? stored.map((block) => block.id),
    document: toEdited(uploaded),
  });

  const invocationId = options.invocationId ?? crypto.randomUUID();
  const ids = new Map<string, string>();
  for (const { ref } of plan.placed) if ('key' in ref) ids.set(ref.key, await postEditBlockId(invocationId, ref.key));
  const idOf = (ref: { id: string } | { key: string }) => ('id' in ref ? ref.id : ids.get(ref.key)!);
  const pathOf = new Map(plan.placed.map(({ path, ref }) => [idOf(ref), path]));

  // Each block named by the id it has, or will have, in the author's copy and the stored one alike.
  for (const { path, ref } of plan.placed) {
    blockAt(authored, path)!._key = idOf(ref);
    const copy = blockAt(uploaded, path);
    if (copy) copy._key = idOf(ref);
  }

  const moves: StateMove[] = [];
  const upserts = plan.upserts.map(({ parentKey, ...upsert }) => {
    const id = upsert.id ?? ids.get(upsert.key!)!;
    const block = blockAt(authored, pathOf.get(id)!)!;
    const written = modelData(upsert.entity, block);
    const fields = Object.fromEntries(Object.keys(upsert.fields).map((name) => [name, written[name]]));
    return {
      ...upsert,
      fields: holdBackStates(upsert.entity, fields, id, !upsert.id, options.stateEntry, moves),
      ...(parentKey !== undefined ? { parent: ids.get(parentKey)! } : {}),
    };
  });

  /*
    What the root stores is the post as it will be: the author's blocks, a block whose edit was left
    out as it is stored, and after the author's in each collection, whatever stays that the author
    did not place — somebody else's addition, and a block whose removal was left out.
  */
  const withheldEdits = new Set(plan.withheld.edits);
  const placedIds = new Set(pathOf.keys());
  async function storedBlock(id: string): Promise<ContentBlock | undefined> {
    const found = models.get(id);
    if (!found) return undefined;
    const block = recordToBlock(found.model, found.entity);
    if (isCollectionBlock(block)) block.content = await childrenToBlocks(dataset, found.model);
    return block;
  }
  async function final(list: readonly ContentBlock[], holder: string): Promise<ContentBlock[]> {
    const out: ContentBlock[] = [];
    for (const block of list) {
      const id = typeof block._key === 'string' ? block._key : undefined;
      if (!id || !placedIds.has(id)) continue;
      const found = withheldEdits.has(id) ? models.get(id) : undefined;
      const own = found ? recordToBlock(found.model, found.entity) : block;
      out.push(
        isCollectionBlock(block) && isCollectionBlock(own)
          ? { ...own, content: await final(block.content ?? [], id) }
          : own,
      );
    }
    for (const kept of stored.filter((block) => block.parent === holder && !placedIds.has(block.id))) {
      const removed = plan.removes.some((r) => r.id === kept.id);
      if (removed) continue;
      const block = await storedBlock(kept.id);
      if (block) out.push(block);
    }
    return out;
  }
  const blocks = await final(uploaded, post);

  return {
    invocationId,
    withheld: plan.withheld.edits.length + plan.withheld.removes.length,
    moves,
    args: {
      post,
      root: {
        editorState: asFileField(encodeEditorState(blocks)),
        textContent: extractTextContent(blocks),
        mentions: extractMentions(blocks),
      },
      upserts,
      ...(plan.orders.length
        ? { orders: plan.orders.map((order) => ({ id: order.id, children: order.children.map(idOf) })) }
        : {}),
      ...(plan.removes.length ? { removes: plan.removes } : {}),
      // As the backend reads it — an address on one, the file itself on another — since the
      // operation compares it only with what the same backend reads now.
      ...(options.loaded ? { loaded: options.loaded } : {}),
    },
  };
}

/**
 * Write one block as a record of its own — no post around it — optionally anchored to something that
 * already exists.
 *
 * For a block that belongs somewhere a composition does not: a picture dropped onto a canvas is a
 * node on that canvas, and wrapping it in a post first gave the canvas a card holding one picture.
 * The block's files arrive as payloads (see `copyableContent`) and the model layer uploads them, the
 * same path a composition's blocks take. A collection block brings its descendants.
 *
 * Mentions are not written: they hang off a post, and there is none.
 */
export async function createBlock(
  dataset: BlockDataset,
  block: ContentBlock,
  options: { anchor?: BlockAnchor; batchId?: string } = {},
): Promise<{ id: string; entity: string } | undefined> {
  const registration = getBlockRegistration(isTextBlock(block) ? TEXT_TYPE : block._type);
  if (!registration) return undefined;

  return runEntityTransaction(
    dataset,
    async (tx) => {
      const model = (await registration.model.create(dataset, modelData(registration.entity, block), {
        batchId: tx.batchId,
        ...(options.anchor && { parent: options.anchor }),
      })) as BlockRecord;
      if (isCollectionBlock(block)) {
        for (const child of block.content ?? []) await persistBlock(dataset, tx.batchId, child, undefined, model);
      }
      return { id: model.id, entity: registration.entity };
    },
    { batchId: options.batchId },
  );
}

/**
 * Create one block's model (and, for a collection, its descendants), link it to its parent, and
 * stamp its id onto the block — both the author's copy and the uploaded one, which share a shape.
 */
async function persistBlock(
  dataset: BlockDataset,
  batchId: string | undefined,
  block: ContentBlock,
  uploaded: ContentBlock | undefined,
  parent: RecordInstance,
): Promise<BlockRecord | undefined> {
  const registration = getBlockRegistration(isTextBlock(block) ? TEXT_TYPE : block._type);
  if (!registration) return undefined;

  const data = modelData(registration.entity, block);
  const model = (await registration.model.create(dataset, data, { batchId })) as BlockRecord;
  block._key = model.id;
  if (uploaded) uploaded._key = model.id;
  if (hasChildrenRelation(parent)) await parent.addChildren(model.id, batchId);

  if (isCollectionBlock(block)) {
    const children = block.content ?? [];
    const uploadedChildren = uploaded && isCollectionBlock(uploaded) ? (uploaded.content ?? []) : [];
    for (let i = 0; i < children.length; i++) {
      await persistBlock(dataset, batchId, children[i], uploadedChildren[i], model);
    }
  }
  return model;
}

// ── Load ─────────────────────────────────────────────────────────────────────

/**
 * Resolve an arbitrary block id to a hydrated instance of its concrete type, and the entity it is.
 *
 * Class-scoped `findOne` per registered block model: a find by id under class X answers null when
 * the record is not an X — every block carries a discriminating flag, and the backend's query
 * machinery filters on it — so the first non-null answer is both the classification and the
 * instance, in one call.
 */
async function resolveBlockInstance(
  dataset: BlockDataset,
  uri: string,
): Promise<{ model: BlockRecord; entity: string } | undefined> {
  for (const registration of getRegisteredBlockEntities()) {
    const block = await registration.model.findOne(dataset, { where: { id: uri } });
    if (block) return { model: block as BlockRecord, entity: registration.entity };
  }
  return undefined;
}

/**
 * Reconstruct a composition from its models: the root's `children`, recursively, as content blocks.
 *
 * The read path the blob is a cache *of* — used when a root has no blob (a call, a notes
 * collection), when its blob is behind its models, or when a caller already holds the root.
 */
export async function loadBlocks(dataset: BlockDataset, rootUri: string): Promise<ContentBlock[] | undefined> {
  const resolved = await resolveBlockInstance(dataset, rootUri);
  if (!resolved) return undefined;
  return childrenToBlocks(dataset, resolved.model);
}

/** The blocks of a hydrated collection's children, recursing into nested collections. */
export async function childrenToBlocks(dataset: BlockDataset, collection: RecordInstance): Promise<ContentBlock[]> {
  if (!hasChildren(collection)) return [];
  const blocks: ContentBlock[] = [];
  for (const childUri of collection.children) {
    const resolved = await resolveBlockInstance(dataset, childUri);
    if (!resolved) continue;
    const block = recordToBlock(resolved.model, resolved.entity);
    if (isCollectionBlock(block)) block.content = await childrenToBlocks(dataset, resolved.model);
    blocks.push(block);
  }
  return blocks;
}

// ── Delete ───────────────────────────────────────────────────────────────────

/**
 * Recursively delete a block tree rooted at rootUri — its blocks, and the conversation about them.
 *
 * Resolves each node's model class, hydrates it, deletes descendants before their parent so each
 * `delete()` call only ever has to clean up links to blocks that still exist. Runs inside a
 * transaction so a failure partway through doesn't leave the tree half-deleted.
 *
 * ## Why replies go too
 *
 * A reply is a composition hanging off `we://response` rather than `we://child`, which is what
 * makes threads fractal — the two relations say different things, and keeping them apart is the
 * whole design (see `commentThread`). This walk followed only `children`, so deleting a post left
 * every reply to it in the dataset: reachable by nothing, rendered by nothing, and counted by
 * `count(post.responses)` on a post that no longer exists.
 *
 * That was survivable while a thread was one level a person had to open a modal to write into. It
 * is not now that a reply can be replied to, because the orphan is a whole subtree.
 *
 * So a delete takes the conversation with it, which is also what a reader means by it: a reply
 * whose subject is gone cannot be read, let alone answered. Anything on the relation that is not a
 * block resolves to nothing and is skipped, and the cycle guard and depth limit cover `responses`
 * exactly as they cover `children` — both are multi-writer link sets.
 *
 * **Replies, not every response.** A call held about a post, or a channel spun off from one, is a
 * response too — but it is a feed, with its own participants, transcript and interpreted records, and
 * it lives in a room of its own. Deleting the post it was about does not delete that conversation;
 * it stays where it lives, about something that is gone.
 */
export async function deleteBlocks(dataset: BlockDataset, rootUri: string): Promise<void> {
  await runEntityTransaction(dataset, async (tx) => {
    const seen = new Set<string>();
    async function deleteNode(uri: string, depth: number): Promise<void> {
      // See `MAX_BLOCK_DEPTH`: `children` is a multi-writer link set, so a cycle in it is something
      // two agents can produce without either doing anything wrong.
      if (seen.has(uri) || depth > MAX_BLOCK_DEPTH) return;
      seen.add(uri);
      const resolved = await resolveBlockInstance(dataset, uri);
      if (!resolved) return;
      if (hasChildren(resolved.model)) {
        for (const childUri of resolved.model.children) await deleteNode(childUri, depth + 1);
      }
      for (const replyUri of responsesOf(resolved.model)) {
        const response = await resolveBlockInstance(dataset, replyUri);
        if ((response?.model as { mode?: unknown } | undefined)?.mode === 'feed') continue;
        await deleteNode(replyUri, depth + 1);
      }
      await resolved.model.delete(tx.batchId);
    }
    await deleteNode(rootUri, 0);
  });
}

// ── Reconcile ────────────────────────────────────────────────────────────────

type Resolved = { model: BlockRecord; entity: string };

/**
 * Hydrates every descendant of `childUris` (recursively), keyed by id. Shared by `reconcileBlocks`
 * for matching (does this id still exist?), for cleanup (delete what the author dropped), and for
 * keeping what the author never saw (another agent's additions) without resolving each instance's
 * model class twice.
 */
async function collectDescendants(dataset: BlockDataset, childUris: string[]): Promise<Map<string, Resolved>> {
  const result = new Map<string, Resolved>();
  async function walk(uri: string, depth: number): Promise<void> {
    // `result` doubles as the visited set — a block reachable by two paths is the same block, and
    // resolving it twice would be wasted work even without the cycle. See `MAX_BLOCK_DEPTH`.
    if (result.has(uri) || depth > MAX_BLOCK_DEPTH) return;
    const resolved = await resolveBlockInstance(dataset, uri);
    if (!resolved) return;
    result.set(uri, resolved);
    if (hasChildren(resolved.model)) for (const childUri of resolved.model.children) await walk(childUri, depth + 1);
  }
  for (const uri of childUris) await walk(uri, 0);
  return result;
}

/**
 * Reconcile an existing composition against a freshly-edited one, instead of deleting and
 * recreating everything.
 *
 * Every block that existed carries its `_key`. A block whose key matches an existing descendant —
 * and has not already been claimed earlier in this same save (a copy/pasted duplicate) — is updated
 * in place; anything else is created. Each parent's `children` relation is assigned the final
 * ordered id list once its subtree is reconciled — relation assignment fully replaces the link set,
 * so reordering and reparenting fall out for free without needing a separate move/diff step.
 *
 * ## Three-way membership
 *
 * Removals are computed against **what the author loaded**, not against the current state. The
 * document carries `base` — the keys of every block it started from — and a block is deleted only
 * if it was in the base and is absent now. A block that is present in the store but not in the base
 * is somebody else's addition made while the author was editing: it is kept, and re-linked after
 * the author's blocks so it survives the relation assignment. Without this the orphan pass would
 * delete other people's content the moment two agents edited near each other, which under
 * concurrent editing is the common case rather than the edge one.
 *
 * A save with no `base` (a legacy caller) falls back to treating everything existing as loaded,
 * which is the old behaviour exactly.
 *
 * ## Document-mode only
 *
 * Every sentence above assumes the incoming document is the **whole truth** about this collection's
 * authored content — which is true of an artifact one agent authored and just re-saved, and false
 * of a container many agents append to. Run this against a channel and the removal pass deletes
 * every message the editing agent's document does not mention, which is all of them but their own.
 *
 * So it refuses anything whose `mode` is registered as a non-document mode (see `modes.ts`; the
 * check is an allow-list, and legacy `kind`-less posts pass). Loud, because the alternative failure
 * is silent and destroys other people's content.
 */
export async function reconcileBlocks(
  dataset: BlockDataset,
  existingRoot: BlockWithChildren,
  input: ContentInput,
): Promise<RecordInstance> {
  // Read structurally rather than through `CollectionBlock`: the parameter is typed as a generic
  // block root, and `Partial<CollectionBlock>` does not overlap it enough for a direct cast.
  const root = existingRoot as BlockWithChildren & { kind?: string; mode?: string };
  if (!isReconcilable(root.mode)) {
    throw new Error(
      `reconcileBlocks refused: collection '${root.kind || 'untitled'}' is in '${root.mode}' mode, not 'document'. ` +
        'Reconciling it would delete every child the incoming document omits, which in a container ' +
        "many agents write to is everyone else's content. Append with core.createPost (its container) instead.",
    );
  }

  const { blocks: authored, base: baseKeys } = normalizeInput(input);

  return runEntityTransaction(dataset, async (tx) => {
    const existing = await collectDescendants(dataset, existingRoot.children);
    const base = new Set(baseKeys ?? [...existing.keys()]);
    const claimed = new Set<string>();
    const uploaded = await preUploadFileAssets(dataset, authored);

    /** The blob's view of a parent's final children: the author's blocks, then anything kept. */
    const finalBlocks = new Map<RecordInstance, ContentBlock[]>();

    async function reconcileList(
      blocks: ContentBlock[],
      uploadedBlocks: ContentBlock[],
      parent: BlockWithChildren,
    ): Promise<void> {
      const orderedIds: string[] = [];
      for (let i = 0; i < blocks.length; i++) {
        const model = await reconcileOne(blocks[i], uploadedBlocks[i]);
        if (model) orderedIds.push(model.id);
      }
      // Somebody else's additions — present now, absent from what the author loaded — keep their
      // links, after the author's blocks. Their own descendants are never touched: they are not in
      // the base either, so the removal pass below skips them.
      const current = Array.isArray(parent.children) ? parent.children : [];
      const kept = current.filter((id) => !base.has(id) && !claimed.has(id) && !orderedIds.includes(id));
      parent.children = [...orderedIds, ...kept];

      finalBlocks.set(parent, [
        ...uploadedBlocks.filter((b) => typeof b._key === 'string' && orderedIds.includes(b._key)),
        ...(await Promise.all(kept.map((id) => keptBlock(id)))).filter((b): b is ContentBlock => !!b),
      ]);
    }

    async function keptBlock(id: string): Promise<ContentBlock | undefined> {
      const resolved = existing.get(id);
      if (!resolved) return undefined;
      const block = recordToBlock(resolved.model, resolved.entity);
      if (isCollectionBlock(block)) block.content = await childrenToBlocks(dataset, resolved.model);
      return block;
    }

    async function reconcileOne(
      block: ContentBlock,
      uploaded: ContentBlock | undefined,
    ): Promise<BlockRecord | undefined> {
      const registration = getBlockRegistration(isTextBlock(block) ? TEXT_TYPE : block._type);
      /*
        A block type this client does not know: keep it exactly where it is.

        Returning `undefined` here used to be the whole answer, and it was destructive. The id never
        reached `orderedIds`; `kept` only rescues blocks that are *not* in the base, and this one is;
        so the parent's `children` link went, and the removal pass below — which deletes anything in
        the base that nothing claimed — deleted the model too. Editing one paragraph of a post
        silently destroyed every block in it whose type this build had never heard of.

        Claiming it and returning the model it already has puts the link back in the author's order
        and leaves the record untouched. Nothing is written for it: `data` would be built from a
        registration that does not exist, and a block we cannot read is not a block we should write.

        Today all sixteen core types register unconditionally, so this bites only once a module or a
        space shape contributes a block type — which is exactly what `blockableEntities` exists for,
        and exactly the case where "somebody else has a plugin I don't" is normal rather than an
        error. A block with no stored record and no registration is genuinely nothing this client can
        represent, and only that case is dropped.
      */
      if (!registration) {
        const unknownId = typeof block._key === 'string' ? block._key : undefined;
        const stored = unknownId && !claimed.has(unknownId) ? existing.get(unknownId) : undefined;
        if (unknownId && stored) {
          claimed.add(unknownId);
          return stored.model;
        }
        return undefined;
      }

      const data = modelData(registration.entity, block);
      const existingId = typeof block._key === 'string' ? block._key : undefined;
      let model: BlockRecord | undefined;
      if (existingId && !claimed.has(existingId)) {
        const found = existing.get(existingId);
        if (found) {
          model = found.model;
          claimed.add(existingId);
          // Only what changed. A file field the author never touched reads back as the same data
          // URI it was loaded as, and writing it again would re-upload the file for nothing.
          const raw = block as unknown as Record<string, unknown>;
          for (const key of Object.keys(data)) if (model[key] === raw[key]) delete data[key];
          Object.assign(model, data);
          await model.save(tx.batchId);
        }
      }
      if (!model) {
        model = await registration.model.create(dataset, data, { batchId: tx.batchId });
      }
      block._key = model.id;
      if (uploaded) uploaded._key = model.id;

      if (isCollectionBlock(block) && hasChildrenRelation(model)) {
        const uploadedChildren = uploaded && isCollectionBlock(uploaded) ? (uploaded.content ?? []) : [];
        await reconcileList(block.content ?? [], uploadedChildren, model);
        await model.save(tx.batchId);
      }
      return model;
    }

    await reconcileList(authored, uploaded, existingRoot);

    for (const [id, resolved] of existing) {
      if (!claimed.has(id) && base.has(id)) await resolved.model.delete(tx.batchId);
    }

    // Edits add and remove mentions like any other content, so the edge set is reconciled with the
    // stored document and its text: all three are projections of the document that just changed.
    await writeCompositionState(existingRoot, withFinalChildren(uploaded, existingRoot), tx.batchId);
    return existingRoot;

    /** The blocks a parent ends up with, kept additions included, recursively. */
    function withFinalChildren(fallback: ContentBlock[], parent: RecordInstance): ContentBlock[] {
      const list = finalBlocks.get(parent) ?? fallback;
      return list.map((block) => {
        if (!isCollectionBlock(block) || !block._key) return block;
        const model = existing.get(block._key)?.model ?? findCreated(block._key);
        return model ? { ...block, content: withFinalChildren(block.content ?? [], model) } : block;
      });
    }

    function findCreated(id: string): RecordInstance | undefined {
      for (const parent of finalBlocks.keys()) if (parent.id === id) return parent;
      return undefined;
    }
  });
}
