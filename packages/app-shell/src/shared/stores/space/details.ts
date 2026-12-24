/**
 * The space's own record and who is in it: its picture and cover, the template and theme it opens
 * with, and its members — and the host's work around the operations that change the record's name,
 * description, place and discovery. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * A listed space is mirrored into the discovery space, so a change to what a stranger would see there
 * is written to both: `core.updateSpaceMeta` writes the space, and its host step the listing, for
 * every caller of the operation. A space inside other spaces has a copy in each, which follows the
 * space's own record the same way, listed or not.
 */
import type { AgentProfileSummary } from '@we/backend-shared';
import { compressImageToFileData, type FileData, LocationBlock, Space } from '@we/entities';

import { followInParents as followIn } from '../../holarchy';
import type { HostSteps } from '../../invokeOperation';
import { onePerPerson } from '../../personProfile';
import { type LocationData, removeSpaceFromParent, spaceSelfWhere, syncSpaceToParent } from '../../spaceSync';
import type { AppDataset } from '../DatasetStore';
import type { ProfileStore } from '../ProfileStore';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';
import type { SpaceOnScreen } from './onScreen';
import { SPACE_AVATAR_PX } from './spaces';

export interface SpaceDetailsDeps extends SpaceContext {
  profileStore: Pick<ProfileStore, 'profileFor' | 'fetchProfile' | 'personOf'>;
  onScreen: Pick<SpaceOnScreen, 'currentSpace'>;
}

export function createSpaceDetails(deps: SpaceDetailsDeps) {
  const { reactivity, firstScreen, sessionStore: session, datasetStore, profileStore, onScreen, heldDataset } = deps;
  const { memo, effect } = reactivity;
  const { currentSpace } = onScreen;

  /** The DIDs the backend lists as members: one per device that joined. */
  const [memberKeys, setMemberDids] = reactivity.signal<string[]>([]);

  /**
   * What the space's record stores for a picture the person chose: compressed, and an avatar sized
   * for one. The host's half of setting a picture — the record write is `ops.core.setSpaceImage`, so
   * the picture is drawn the moment the operation is invoked and its failure is said as the
   * operation's.
   */
  async function prepareSpaceImage(field: 'avatar' | 'coverImage', imageFile: File): Promise<FileData> {
    return compressImageToFileData(
      deps.platform.images,
      imageFile,
      field === 'avatar' ? 'space-image' : 'space-cover',
      field === 'avatar' ? SPACE_AVATAR_PX : undefined,
    );
  }

  /**
   * Write the space's record again into every space it is inside (`followInParents` in `../../holarchy`),
   * for the space with dataset `ds`.
   */
  async function followInParents(
    ds: AppDataset,
    record: Space,
    options?: Parameters<typeof syncSpaceToParent>[3],
  ): Promise<void> {
    const schemas = session.backendPorts()?.schemas;
    if (!schemas) return;
    await followIn(record, datasetStore.datasets(), ds.id, datasetStore.globalDataset()?.id, schemas, options);
  }

  /*
    The host's work around `core.updateSpaceMeta`, for every caller: the place's shape installed before
    a place is written, since a space made before places were held could lack it; and after it lands,
    the discovery listing. A listed space's listing is written again from the record as it now is; a
    space just made hidden is taken out. The copy in each space this one is inside follows too, listed
    or not (`followInParents`). The spaces list draws the write itself (see `spaces.ts`).
  */
  const hostSteps: Record<string, HostSteps> = {
    'core.updateSpaceMeta': {
      prepare: async (args, { dataset, preview }) => {
        // Installing is a write of its own, so a preview, which writes nothing, leaves it to the real call.
        if (args?.location && !preview) await session.backendPorts()?.schemas.ensure(dataset, LocationBlock);
        return args;
      },
      landed: (args, _result, { dataset }) => {
        const ds = heldDataset(dataset);
        if (!ds || !args) return;
        return inTurn(ds, () => copyMeta(ds, args));
      },
    },
    /*
      A listed space's tile on the globe is drawn in its hue too, so a new hue, or none, is written to
      the listing once it lands — the same rewrite a new name gets above, from the record as it now is.
    */
    'core.setSpaceHue': {
      landed: (_args, _result, { dataset }) => {
        const ds = heldDataset(dataset);
        if (!ds) return;
        return inTurn(ds, () => copyHue(ds));
      },
    },
    /*
      A picture is part of the record the spaces it is inside copy, so a new one, or one taken away,
      is written to them too (the listing of a listed space is drawn from the picture by `spaces.ts`).
    */
    'core.setSpaceImage': {
      landed: (args, _result, { dataset }) => {
        const ds = heldDataset(dataset);
        if (!ds) return;
        return inTurn(ds, () => copyPicture(ds, args));
      },
    },
  };

  /*
    The copies of a space's record to its listing and its parents run one after another per space, in
    the order the writes landed, and each reads the record only when its turn comes. Run side by side,
    a copy that read the record before a later write finished after it: a rename that read the old
    picture wrote it back into the parents over a later clear, and an upload's raw file landed over a
    later clear's empty one.
  */
  const parentCopies = new Map<string, Promise<unknown>>();

  function inTurn(ds: AppDataset, copy: () => Promise<void>): Promise<void> {
    const turn = (parentCopies.get(ds.id) ?? Promise.resolve()).then(copy);
    const settled = turn.catch(() => undefined);
    parentCopies.set(ds.id, settled);
    void settled.then(() => {
      if (parentCopies.get(ds.id) === settled) parentCopies.delete(ds.id);
    });
    return turn;
  }

  /** A new name, description, place or discovery setting: the listing, and the copy in each parent. */
  async function copyMeta(ds: AppDataset, args: Record<string, unknown>): Promise<void> {
    const location = args.location ? (args.location as LocationData) : args.clearLocation ? null : undefined;

    const [record] = await Space.findAll(ds.handle, { where: spaceSelfWhere(ds), include: { location: true } });
    if (!record) return;
    // The place given, or none: the record's own include may predate the place just written.
    const copy = location !== undefined ? { locationData: location } : {};
    const globalDs = datasetStore.globalDataset();
    try {
      if (globalDs) {
        if (record.discovery === 'listed') {
          await syncSpaceToParent(record, globalDs.handle, session.backendPorts()!.schemas, copy);
        } else if (args.discovery !== undefined) {
          await removeSpaceFromParent(record.uuid, globalDs.handle);
        }
      }
    } finally {
      // Inside is not listing: a space made hidden stays in the spaces it is inside, with the new record.
      // Whether or not the discovery space could be written: the two are separate writes.
      await followInParents(ds, record, copy);
    }
  }

  /** A new hue, or none: the listing of a listed space, and the copy in each parent. */
  async function copyHue(ds: AppDataset): Promise<void> {
    const [record] = await Space.findAll(ds.handle, { where: spaceSelfWhere(ds), include: { location: true } });
    if (!record) return;
    const globalDs = datasetStore.globalDataset();
    try {
      if (globalDs && record.discovery === 'listed')
        await syncSpaceToParent(record, globalDs.handle, session.backendPorts()!.schemas);
    } finally {
      await followInParents(ds, record);
    }
  }

  async function copyPicture(ds: AppDataset, args: Record<string, unknown> | undefined): Promise<void> {
    const [record] = await Space.findAll(ds.handle, { where: spaceSelfWhere(ds), include: { location: true } });
    if (!record) return;
    // The record reads a picture back as a resolved data URI, which AD4M would store as the file's text
    // in a parent; the raw file goes through the parent's own file language (`SpaceSyncOptions`).
    // A picture taken away has none, and the record's own empty value is what the copy takes.
    const image = args?.image as FileData | undefined;
    const options = image
      ? args?.field === 'avatar'
        ? { avatarData: image }
        : args?.field === 'coverImage'
          ? { coverImageData: image }
          : undefined
      : undefined;
    await followInParents(ds, record, options);
  }

  // Read off the space on screen, which draws an operation's write to them from the moment it is invoked.
  const spaceDefaultTemplateId = memo(() => currentSpace()?.defaultTemplateId ?? '');
  const spaceDefaultThemeId = memo(() => currentSpace()?.defaultThemeId ?? '');

  /*
    Read the space's members whenever the space on screen changes — once the first screen is up,
    since the first page draws none of them and each brings a profile read (`shared/firstScreen.ts`).
    Until then the list is this agent alone, which is what a space with nobody else in it shows.
  */
  effect(() => {
    const ds = datasetStore.currentDataset();
    const lifecycle = session.lifecycle();
    const myDid = session.me()?.did;
    if (!ds || !lifecycle?.members || !firstScreen.open()) {
      setMemberDids(myDid ? [myDid] : []);
      return;
    }
    lifecycle
      .members(ds.id)
      .then((dids: string[]) => {
        const allDids = myDid ? [...new Set([myDid, ...dids])] : dids;
        setMemberDids(allDids);
        for (const did of allDids) {
          void profileStore.fetchProfile(did);
        }
      })
      .catch(() => {
        setMemberDids(myDid ? [myDid] : []);
      });
  });

  /*
    The member keys as people: one entry per person, its `did` the person and its `devices` the keys
    that joined for them, so somebody on two computers is one member. A key whose profile has not
    arrived is left out until it does, in the order the backend listed them.
  */
  const members = memo<AgentProfileSummary[]>(() => onePerPerson(memberKeys(), profileStore.profileFor));

  /*
    The members as `identity.memberDids` lists them: one DID per person, the person's own once a
    device that joined is resolved to them, in the order the backend listed them. Held as one string,
    so a resolution that changes nothing hands back the same list.
  */
  const memberKey = memo(() => [...new Set(memberKeys().map((did) => profileStore.personOf(did)))].join('\n'));
  const memberDids = memo(() => {
    const key = memberKey();
    return key ? key.split('\n') : [];
  });

  const storeMembers: Pick<
    SpaceStore,
    'memberDids' | 'members' | 'spaceDefaultTemplateId' | 'spaceDefaultThemeId' | 'prepareSpaceImage'
  > = {
    memberDids,
    members,
    spaceDefaultTemplateId,
    spaceDefaultThemeId,
    prepareSpaceImage,
  };

  return { members: storeMembers, hostSteps };
}

export type SpaceDetails = ReturnType<typeof createSpaceDetails>;
