/**
 * Bringing what an earlier version stored up to date, over the backend's `RecordUpgradePort`: what each
 * dataset holds in the earlier form, and upgrading it. Part of `RuntimeStore` — see `../RuntimeStore.ts`.
 *
 * Asked for, never read by itself: a check reads every record's type in every dataset. It covers all
 * this agent holds, the app's own datasets included, since their settings and notes are records too.
 * One member upgrading a shared space does it for everybody in it.
 */
import type { DatasetHandle, RecordUpgradePort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { RuntimeStore } from '../RuntimeStore';
import type { RuntimeCalls } from './calls';

/** One dataset with something in the earlier form. */
export interface RecordUpgradeRow {
  id: string;
  name: string;
  /** Others hold it too, so upgrading it changes it for them. */
  shared: boolean;
  /** Something an upgrade would change, rather than only things it leaves alone. */
  pending: boolean;
  /** What was found, in words. */
  summary: string;
}

/** The runtime store's members this part provides. */
export type RecordUpgrades = Pick<
  RuntimeStore,
  'canUpgradeRecords' | 'recordUpgrades' | 'recordUpgradeStatus' | 'checkRecordUpgrades' | 'upgradeRecords'
>;

/** A dataset as this part reads it. */
export interface UpgradableDataset {
  id: string;
  name: string;
  sharedUri?: string | null;
  handle: DatasetHandle;
}

export interface RecordUpgradesDeps {
  reactivity: ReactivityPort;
  calls: Pick<RuntimeCalls, 'run'>;
  port: () => RecordUpgradePort | undefined;
  /** Every dataset this agent holds, read when a check or an upgrade is asked for. */
  datasets: () => readonly UpgradableDataset[];
}

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Found = Awaited<ReturnType<RecordUpgradePort['check']>>;

/** What a check found, as a sentence for each thing worth knowing before upgrading. */
function described(found: Found): string {
  const changes = [
    ...(found.records ? [counted(found.records, 'record')] : []),
    ...(found.types ? [counted(found.types, 'model')] : []),
  ].join(' and ');
  return [
    ...(changes ? [`${changes} to update.`] : []),
    ...(found.misdated ? [`${counted(found.misdated, 'record')} will show a later date or another author.`] : []),
    ...(found.changedElsewhere
      ? [`${counted(found.changedElsewhere, 'model')} changed by other software will be left as they are.`]
      : []),
    ...(found.unknown ? [`${counted(found.unknown, 'record')} of a type nothing here declares will be left.`] : []),
  ].join(' ');
}

const worthSaying = (found: Found) => found.records + found.types + found.changedElsewhere + found.unknown > 0;

export function createRecordUpgrades(deps: RecordUpgradesDeps): RecordUpgrades {
  const { reactivity, port, datasets } = deps;
  const { run } = deps.calls;
  const [recordUpgrades, setRecordUpgrades] = distinctSignal<RecordUpgradeRow[]>(reactivity, []);
  const [recordUpgradeStatus, setRecordUpgradeStatus] = distinctSignal(reactivity, '');

  /** Each dataset in turn: one that cannot be read is named, and does not stop the rest. */
  async function each(chosen: readonly UpgradableDataset[], work: (dataset: UpgradableDataset) => Promise<void>) {
    const failed: string[] = [];
    for (const dataset of chosen) {
      try {
        await work(dataset);
      } catch (error) {
        console.error(`RuntimeStore: upgrading records in ${dataset.name} failed`, error);
        failed.push(dataset.name);
      }
    }
    return failed.length ? ` Could not finish: ${failed.join(', ')}. Try again for these.` : '';
  }

  async function read(upgrade: RecordUpgradePort): Promise<string> {
    const rows: RecordUpgradeRow[] = [];
    const failed = await each(datasets(), async ({ id, name, sharedUri, handle }) => {
      const found = await upgrade.check(handle);
      if (!worthSaying(found)) return;
      const pending = found.records + found.types > 0;
      rows.push({ id, name, shared: !!sharedUri, pending, summary: described(found) });
    });
    setRecordUpgrades(rows);
    return failed;
  }

  async function checkRecordUpgrades(): Promise<void> {
    await run('checkRecordUpgrades', async () => {
      const upgrade = port();
      if (!upgrade) return;
      setRecordUpgradeStatus('');
      const failed = await read(upgrade);
      const waiting = recordUpgrades().some((row) => row.pending);
      setRecordUpgradeStatus(`${waiting ? '' : 'Nothing to update.'}${failed}`.trim());
    });
  }

  async function upgradeRecords(datasetId: string): Promise<void> {
    await run('upgradeRecords', async () => {
      const upgrade = port();
      if (!upgrade) return;
      setRecordUpgradeStatus('');
      let records = 0;
      let types = 0;
      const chosen = datasets().filter(({ id }) => id === datasetId);
      const failed = await each(chosen, async ({ handle }) => {
        const done = await upgrade.run(handle);
        records += done.records;
        types += done.types;
      });
      await read(upgrade);
      const done = `Updated ${counted(records, 'record')} and ${counted(types, 'model')}. Reload the app to see them.`;
      setRecordUpgradeStatus(failed ? failed.trim() : done);
    });
  }

  return {
    canUpgradeRecords: reactivity.memo(() => !!port()),
    recordUpgrades,
    recordUpgradeStatus,
    checkRecordUpgrades,
    upgradeRecords,
  };
}
