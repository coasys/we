/**
 * Holonic space sync — generic "copy a Space entity into a parent dataset" logic, plus the
 * self-record predicates. Model-layer code (it speaks @we/entities, not any backend SDK); schema
 * presence is ensured through the `SchemaPort` the caller holds.
 *
 * Each sync function is a write-through mirror: upsert if the record already exists, create if it
 * doesn't. The target dataset is passed explicitly so the same helper works for any level of the
 * holarchy (global, community, sub-space, …).
 */
import type { NewRecord, SchemaPort } from '@we/backend-shared';
import { type DatasetProxy, type FileData, LocationBlock, Space } from '@we/entities';

import { withOwnFields } from './recordCopy';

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

  // locationData !== undefined means caller is explicitly setting/removing location.
  // null = remove; LocationData = set. Undefined = fall back to space.location (for callers
  // that don't touch location at all, e.g. image-only updates).
  const loc =
    options?.locationData !== undefined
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
    if (avatarField !== undefined) existing.avatar = avatarField as string;
    if (coverImageField !== undefined) existing.coverImage = coverImageField as string;
    await existing.save();
    target = existing;
  } else {
    target = await Space.create(targetP, {
      uuid: space.uuid,
      url: space.url,
      name: space.name,
      description: space.description,
      discovery: space.discovery,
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
  } else if (options?.locationData === null && existing) {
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
  const key = ds.handle as object;
  if (!addressed.has(key)) {
    addressed.add(key);
    void Space.update(ds.handle, self.id, { url: ds.sharedId }).catch((error: unknown) => {
      addressed.delete(key);
      console.warn('SpaceStore: could not write a shared space’s address onto its record', error);
    });
  }
  return withFields(self, { url: ds.sharedId });
}

/** `space` with `fields` written over it, as a new object of the same class — so a signal holding it notifies. */
export function withFields(space: Space, fields: Partial<Space>): Space {
  return withOwnFields(space, fields);
}
