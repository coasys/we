/**
 * WE's implementations of the function catalogs, and of the graph module's functions.
 *
 * What each function is called, what it reads and what it answers is not said here: the catalogs
 * are data in `@we/schema-shared` (`catalogs/functions.ts`), printed into `docs/spec/host-functions/` and
 * the generated context, so another host can implement them from the description and a template can
 * declare which it calls in `meta.requires.functions`. This file only maps each name to the code
 * that answers it, and `tests/catalogFunctions.test.ts` holds the two together: every catalog
 * function has an implementation here, and nothing here is in no catalog.
 *
 * The graph module's functions are described by that module and answered here, lent to it through
 * `ModuleHost.functions` (see `module-system/graph/src/functions.ts`).
 *
 * Each is called with the options a template wrote and, second, what the host lends every function
 * (`FunctionHost`: who a DID speaks for), which `hostSourceBag` binds once.
 */
import { arrangeChildren } from '@we/module-graph';
import { type CallSite, type FunctionHost, NO_FUNCTION_HOST } from '@we/module-shared';

import { arrangedBoard } from './arrangedBoard';
import { calendarFile } from './calendarFile';
import { calendarMonth, calendarMonths, calendarWeek, dayOf, monthLabel, today, yearLabel } from './calendarMonth';
import {
  calendarBoundaries,
  calendarExamples,
  calendarGloss,
  calendarLabel,
  calendarPlace,
  calendarProblems,
  calendarSpan,
} from './calendarSystem';
import { can, canAt, why } from './can';
import { entryFor } from './entryFor';
import { inArea } from './inArea';
import { involvement } from './involvement';
import { involvementMenu } from './involvementMenu';
import { reactors } from './reactors';
import { placedValues, placeEntry, recordForm, recordFormArgs, recordFormChanged } from './recordForm';
import { requirementLabel } from './requirementLabel';
import { signalTally } from './signalTally';
import { signalTypesByUse } from './signalTypesByUse';
import { t } from './t';
import { treeSpine, treeSpines } from './treeSpines';
import { voices, voicesParam } from './voices';
import {
  workflowDefinition,
  workflowDraftApply,
  workflowDraftOpen,
  workflowDraftView,
  workflowLanes,
} from './workflowEdit';

type Implementation = (options: never, host?: FunctionHost) => unknown;

/**
 * Every catalog function, by name. Each is called with one options object, as an expression calls
 * it: `monthLabel({ offset: local.offset })`.
 */
export const catalogFunctions: Readonly<Record<string, Implementation>> = {
  // calendar
  calendarMonth,
  calendarMonths,
  monthLabel,
  yearLabel,
  today,
  dayOf,
  calendarWeek,
  calendarFile,
  calendarPlace,
  calendarBoundaries,
  calendarSpan,
  calendarLabel,
  calendarGloss,
  calendarProblems,
  calendarExamples,
  // reactions
  signalTally,
  reactors,
  signalTypesByUse,
  // involvements
  involvement,
  involvementMenu,
  // boards
  arrangedBoard,
  entryFor,
  // requirements
  requirementLabel,
  workflowDraftOpen,
  workflowDraftApply,
  workflowDraftView,
  workflowDefinition,
  workflowLanes,
  // permissions
  can,
  why,
  canAt,
  // records
  recordForm,
  recordFormArgs,
  recordFormChanged,
  placedValues,
  placeEntry,
  // messages
  t,
  // places
  inArea,
};

/** The graph module's functions, as the host answers them. */
export const graphModuleFunctions: Readonly<Record<string, Implementation>> = {
  graphVoices: voices,
  graphVoicesParam: voicesParam,
  graphTreeSpines: (options: unknown) => treeSpines(options ?? {}),
  graphTreeSpine: (options: unknown) => treeSpine(options ?? {}),
  graphArrangeChildren: (options: unknown) => arrangeChildren(options as Parameters<typeof arrangeChildren>[0]),
};

/** The catalog functions as the renderer's `$sources` bag expects them: name to function, the host bound. */
export function hostSourceBag(
  host: FunctionHost = NO_FUNCTION_HOST,
): Record<string, (options: unknown, site?: CallSite) => unknown> {
  return Object.fromEntries(
    Object.entries(catalogFunctions).map(([name, implementation]) => {
      const fn = implementation as (options: unknown, host: FunctionHost) => unknown;
      return [name, (options: unknown, site?: CallSite) => fn(options, withSite(host, site))];
    }),
  );
}

/** The host as one call sees it: what it lends every call, and what the place of this one lends. */
export function withSite(host: FunctionHost, site: CallSite | undefined): FunctionHost {
  return site?.messages ? { ...host, messages: site.messages } : host;
}
