/**
 * Holonic space sync — generic "copy a Space entity into a parent dataset" logic, plus the
 * self-record predicates. Model-layer code (it speaks @we/entities, not any backend SDK); schema
 * presence is ensured through the `SchemaPort` the caller holds.
 *
 * Each sync function is a write-through mirror: upsert if the record already exists, create if it
 * doesn't. The target dataset is passed explicitly so the same helper works for any level of the
 * holarchy (global, community, sub-space, …): the global dataset gets a copy of every listed space,
 * and a space put *inside* another (`holarchy.ts`) gets one in that parent's dataset too.
 */
import type { NewRecord, SchemaPort } from '@we/backend-shared';
import { type DatasetProxy, type FileData, LocationBlock, Space } from '@we/entities';

import { withOwnFields } from './recordCopy';

/**
 * Whether a value is a hue a space may be drawn in (`Space.hue`): a whole degree from 0 to 359. A
 * cleared hue reads back as an empty value, and is no hue, so the space is drawn in the one its id gives.
 */
export function isHue(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 360;
}

export interface LocationData {
  latitude: number;
  longitude: number;
  name?: string;
  city?: string;
  country?: string;
  countryCode?: string;
}

export interface SpaceSyncOptions {
  /**
   * Location data to use instead of reading from space.location.
   * Pass null to explicitly remove the location from the target dataset.
   * Pass undefined (or omit) to fall back to reading from space.location.
   */
  locationData?: LocationData | null;
  /**
   * Raw FileData for avatar/coverImage.
   * Use when syncing after an image update so the target gets the same FileData
   * written through its own resolveLanguage pipeline, rather than copying a
   * resolved data-URI string (which would be stored incorrectly).
   */
  avatarData?: FileData;
  coverImageData?: FileData;
  /**
   * Whether the copy carries the space's place. A space put inside another says only its name, picture,
   * description and join address (the picker's words), so that copy is written with `false`: no place is
   * written, and none is removed. Default true.
   */
  withLocation?: boolean;
  /**
   * Whether a missing copy is made. `false` updates the copy there is when the write happens and writes
   * nothing where there is none: a copy taken out while this write was on its way stays out. Default true.
   */
  createIfMissing?: boolean;
}

/**
 * Upsert a Space record into `targetP`.
 * Keyed by `space.uuid` so re-running is idempotent.
 *
 * Pass options.locationData when the Space was just created and its `.location`
 * relation isn't hydrated yet. Pass options.avatarData / coverImageData when
 * syncing after an image update so the raw FileData is written through the
 * target dataset's own expression pipeline.
 */
export async function syncSpaceToParent(
  space: Space,
  targetP: DatasetProxy,
  schemas: Pick<SchemaPort, 'ensure'>,
  options?: SpaceSyncOptions,
): Promise<void> {
  const all = await Space.findAll(targetP, { include: { location: true } });
  const existing = all.find((s) => s.uuid === space.uuid);
  if (!existing && options?.createIfMissing === false) return;

  // locationData !== undefined means caller is explicitly setting/removing location.
  // null = remove; LocationData = set. Undefined = fall back to space.location (for callers
  // that don't touch location at all, e.g. image-only updates).
  const loc =
    options?.withLocation === false
      ? null
      : options?.locationData !== undefined
        ? options.locationData
        : space.location?.latitude != null && space.location?.longitude != null
          ? space.location
          : null;

  // Image fields: use raw FileData when provided (new upload), otherwise copy
  // the resolved string value from the model (covers metadata-only updates).
  const avatarField = options?.avatarData !== undefined ? options.avatarData : space.avatar;
  const coverImageField = options?.coverImageData !== undefined ? options.coverImageData : space.coverImage;

  // `NewRecord`, because one of the two branches below is a create and nothing here reads a relation
  // off `target` — it is addressed by id and given a location. A found `Space` is assignable to it.
  let target: NewRecord<Space>;
  if (existing) {
    existing.url = space.url;
    existing.name = space.name;
    existing.description = space.description;
    existing.discovery = space.discovery;
    // '' is the clear, as an operation's is: a hue taken away in the space is taken away here too.
    if (isHue(space.hue)) existing.hue = space.hue;
    else if (isHue(existing.hue)) existing.hue = '' as unknown as number;
    // A picture taken away in the space is taken away here too, as a hue is.
    if (avatarField !== undefined) existing.avatar = avatarField as string;
    else if (existing.avatar) existing.avatar = '';
    if (coverImageField !== undefined) existing.coverImage = coverImageField as string;
    else if (existing.coverImage) existing.coverImage = '';
    await existing.save();
    target = existing;
  } else {
    target = await Space.create(targetP, {
      uuid: space.uuid,
      url: space.url,
      name: space.name,
      description: space.description,
      discovery: space.discovery,
      ...(isHue(space.hue) && { hue: space.hue }),
      ...(avatarField !== undefined && { avatar: avatarField }),
      ...(coverImageField !== undefined && { coverImage: coverImageField }),
    });
  }

  // Mirror location into the target dataset, scoped to this space's location relation.
  if (loc) {
    await schemas.ensure(targetP, LocationBlock);
    // Always delete + recreate so setLocation updates the Space's location.
    // Scoped to this space's location via parent query to avoid touching other spaces' blocks.
    const [existingLocInTarget] = await LocationBlock.findAll(targetP, {
      parent: { id: target.id, relation: 'location', entity: 'Space' },
    });
    if (existingLocInTarget) await existingLocInTarget.delete();
    const newLoc = await LocationBlock.create(targetP, {
      latitude: loc.latitude,
      longitude: loc.longitude,
      ...(loc.name && { name: loc.name }),
      ...(loc.city && { city: loc.city }),
      ...(loc.country && { country: loc.country }),
      ...(loc.countryCode && { countryCode: loc.countryCode }),
    });
    await target.setLocation(newLoc);
  } else if (options?.withLocation !== false && options?.locationData === null && existing) {
    // Explicit removal — delete the location block from the target dataset
    const [locToRemove] = await LocationBlock.findAll(targetP, {
      parent: { id: existing.id, relation: 'location', entity: 'Space' },
    });
    if (locToRemove) await locToRemove.delete();
  }
}

/**
 * Remove a Space record from the target dataset by uuid.
 * Called when a space is removed from global discovery or access is revoked.
 */
export async function removeSpaceFromParent(spaceUuid: string, targetP: DatasetProxy): Promise<void> {
  const all = await Space.findAll(targetP);
  const existing = all.find((s) => s.uuid === spaceUuid);
  if (existing) await existing.delete();
}

/**
 * A `where` clause that finds the `Space` entity representing `p` itself.
 *
 * `Space.uuid` is set once by the creator to their own local dataset id and
 * synced verbatim — a joiner's own `p.uuid` never matches it. For shared
 * datasets, match on `Space.url` (the neighbourhood CID) instead, which is
 * identical for every agent regardless of who created the space. This also
 * disambiguates datasets that hold more than one `Space` entity (e.g. the
 * global discovery space, which additionally holds a synced copy of every
 * "listed" community's own Space record) — only the self record's `url` equals
 * this dataset's own CID.
 *
 * Personal (unshared) datasets have no CID and only ever contain their own
 * creator's Space entity, so `uuid` matching is safe there.
 */
export function spaceSelfWhere(ds: { id: string; sharedId?: string }): { url: string } | { uuid: string } {
  return ds.sharedId ? { url: ds.sharedId } : { uuid: ds.id };
}

/**
 * Whether a dataset with no space record is a space all the same, whose record has not arrived:
 * it holds WE's schema, or none at all yet (just joined, nothing synced, and WE makes it a space
 * once it has). Another app's community holds its own schema and names nothing. A check that
 * fails, or no schema port to ask, says yes, so a doubt is a refusal rather than a guess.
 */
export async function isSpaceAwaitingRecord(schemas: SchemaPort | undefined, handle: DatasetProxy): Promise<boolean> {
  if (!schemas) return true;
  try {
    return (await schemas.hasCoreSchema(handle)) || !(await schemas.hasAnySchema(handle));
  } catch {
    return true;
  }
}

/**
 * How a dataset's own Space record is read, wherever it is read: the record, with its place and the
 * order of its task states.
 *
 * One question, so the spaces list's part for the space on screen, the navigation read of it and a
 * template's `$query` asking the same are one subscription at the backend — live reads are pooled
 * by their question, and a second spelling of it would be a second subscription.
 */
export function spaceRowQuery(ds: { id: string; sharedId?: string }): {
  where: { url: string } | { uuid: string };
  include: { location: true; taskStates: true };
} {
  return { where: spaceSelfWhere(ds), include: { location: true, taskStates: true } };
}

/** A to-one relation's id: the id itself, or the record when the read included it. '' for none. */
export function relationId(value: unknown): string {
  if (typeof value === 'string') return value;
  const id = (value as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' ? id : '';
}

/**
 * The collection of the space a dataset is (`Space.root`): off the row `spaces` holds for it — the
 * spaces list holds one for every space it has read — or read once where it holds none. '' for a
 * dataset that is no space, or a space without one.
 */
export async function spaceRootIn(
  handle: unknown,
  datasets: readonly { id: string; sharedId?: string; handle: unknown }[],
  spaces: readonly Space[],
): Promise<string> {
  const ds = datasets.find((d) => d.handle === handle);
  const listed = ds ? spaces.find((space) => isSpaceSelf(space, ds)) : undefined;
  if (listed) return relationId(listed.root);
  const space = await Space.findOne(handle, ds ? { where: spaceSelfWhere(ds) } : {}).catch(() => null);
  return relationId(space?.root);
}

/** Companion predicate for matching an already-fetched Space against a dataset — see spaceSelfWhere. */
export function isSpaceSelf(space: Pick<Space, 'uuid' | 'url'>, ds: { id: string; sharedId?: string }): boolean {
  return ds.sharedId ? space.url === ds.sharedId : space.uuid === ds.id;
}

/** The datasets, by handle, whose creator record has been given its address in this session. */
const addressed = new WeakSet<object>();

/**
 * The creator's own record, found by its local id in a shared dataset, with the address it lacks.
 *
 * Sharing publishes a space and then writes its address onto its record. An app stopped between the
 * two leaves a shared space whose record never matches it by address, and nothing else writes that
 * address — so every joiner, who matches by address, finds the space known and its record never
 * arriving, and every write there is refused as still arriving, for good. The creator's dataset is
 * the one place the record can still be found, by `uuid`, so the read that finds it there writes the
 * address, once.
 *
 * Not awaited: the write is judged by the space's policy, which may be read by the very read that
 * found the record, and waiting for it there would wait on itself. The record is answered with the
 * address already on it, so what holds it matches the dataset from now on. A failed write is tried
 * again on the next read.
 */
export function withSpaceAddress(ds: { id: string; sharedId?: string; handle: DatasetProxy }, self: Space): Space {
  if (!ds.sharedId || self.url || self.uuid !== ds.id) return self;
  void giveSpaceAddress(ds, self);
  return withFields(self, { url: ds.sharedId });
}

/**
 * Write a shared space's address onto the creator's own record that lacks it — see
 * `withSpaceAddress` — once per dataset while it is being written. Resolves when the write has
 * landed, or failed and been reported, so a caller not reading through the space's policy can read
 * the record again after it.
 */
export async function giveSpaceAddress(
  ds: { id: string; sharedId?: string; handle: DatasetProxy },
  self: Space,
): Promise<void> {
  if (!ds.sharedId || self.url || self.uuid !== ds.id) return;
  const key = ds.handle as object;
  if (addressed.has(key)) return;
  addressed.add(key);
  await Space.update(ds.handle, self.id, { url: ds.sharedId }).catch((error: unknown) => {
    addressed.delete(key);
    console.warn('SpaceStore: could not write a shared space’s address onto its record', error);
  });
}

/** `space` with `fields` written over it, as a new object of the same class — so a signal holding it notifies. */
export function withFields(space: Space, fields: Partial<Space>): Space {
  return withOwnFields(space, fields);
}
