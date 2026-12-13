/**
 * Which template and which theme an agent sees in a space: the part the template and theme stores
 * share, built once by the composition before either and read by both.
 *
 * Two parties decide (see `spaceAppearance.ts`): the community, in the space's own record, and this
 * agent, in a private override per space. The space store holds both and lends them once, as a
 * `SpaceAppearance`, to this part; the template store reads it for the template a space is shown
 * with and its override picker, and the theme store for the theme a space is seen in, whether this
 * agent's pin hides the space's own, and its picker. Both pickers are built here, by one builder.
 *
 * Built ahead of both stores, so neither has to lend the other anything: the theme resolution reads
 * the template on screen and the agent's own theme, both of which the theme store has by the time it
 * asks, and hands them in as it builds (`themes`). The template store, built in between, reads only
 * the spaces and the overrides.
 */
import { AGENT_DEFAULT, FOLLOW_SPACE } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { templateThemeId } from '@we/schema-shared';

import { distinctSignal } from '../distinctSignal';
import {
  type OverrideOption,
  overrideOptions,
  overrideTemplateId,
  type SpaceAppearance,
  type SpaceAppearanceRecord,
  type SpaceOverride,
  themeResolutionInputOf,
} from '../spaceAppearance';
import { resolveSpaceTheme, type SpaceThemeHiddenBy, spaceThemeHiddenBy } from '../themeResolution';
import type { DatasetStore } from './DatasetStore';

/** What the theme store knows that a space's theme is resolved from — see {@link Appearance.themes}. */
export interface ThemeFacts {
  /** The template on screen, whose suggested theme the resolution reads. */
  onScreen: () => { id?: string; meta?: { themeId?: string; themeIds?: string[] } } | undefined;
  /** Whether this agent lets a template bring the theme it was designed for. */
  useTemplateTheme: () => boolean;
  /** Whether this agent has a theme. */
  hasTheme: (id: string) => boolean;
  /** This agent's own theme. */
  agentTheme: () => string;
}

export interface Appearance {
  /** Lend this part the spaces' records and this agent's overrides, which the space store holds. */
  provideSpaceAppearance: (lent: SpaceAppearance) => void;
  /** What the space store lent, or null before it has — when no space can be open. */
  lent: Accessor<SpaceAppearance | null>;
  /** Every space record this agent has; none before the space store has lent them. */
  spaces: () => SpaceAppearanceRecord[];
  /** The record behind a joined dataset. */
  spaceFor: (datasetId: string) => SpaceAppearanceRecord | undefined;
  /** This agent's override for the space a dataset holds, following the space before any is lent. */
  overrideFor: (datasetId: string) => SpaceOverride;
  /**
   * The template a space's override names for this agent, `''` when it names none; `override` for one
   * just chosen, in place of the one read.
   */
  templateFor: (datasetId: string, agentDefault: string, override?: string) => string;
  /**
   * Options for a per-space override picker over the space on screen: "follow the space" and "use my
   * default", each naming what it resolves to, then the choices.
   */
  overrideOptions: (input: {
    choices: OverrideOption[];
    /** The name a choice is shown by, for the two leading entries. */
    nameOf: (id: string) => string | undefined;
    /** Which of the space's defaults the picker overrides. */
    spaceDefault: 'defaultTemplateId' | 'defaultThemeId';
    agentDefault: string;
  }) => OverrideOption[];
  /** The theme resolution, over what the theme store knows. */
  themes: (facts: ThemeFacts) => {
    /** Which theme this agent sees in one space. */
    themeFor: (datasetId: string) => string;
    /** Whether this agent's pin for a space diverges from what would otherwise apply there. */
    pinned: (datasetId: string) => boolean;
    /** What keeps this agent from seeing a space's own theme. */
    hiddenBy: (datasetId: string) => SpaceThemeHiddenBy;
  };
}

export function createAppearance(deps: {
  reactivity: ReactivityPort;
  datasetStore: Pick<DatasetStore, 'currentDataset'>;
}): Appearance {
  const { reactivity, datasetStore } = deps;
  /*
    The spaces' records and this agent's overrides are the space store's, which is composed after
    both stores reading them and lends them, keeping the dependency one-way. Nothing is lent only
    before the space store exists, when no space can be open.
  */
  const [lent, setLent] = distinctSignal<SpaceAppearance | null>(reactivity, null);

  const overrideFor = (datasetId: string): SpaceOverride =>
    lent()?.overrideFor(datasetId) ?? { template: FOLLOW_SPACE, theme: FOLLOW_SPACE };

  return {
    provideSpaceAppearance: (appearance) => setLent(appearance),
    lent,
    spaces: () => lent()?.spaces() ?? [],
    spaceFor: (datasetId) => lent()?.spaceFor(datasetId),
    overrideFor,

    templateFor(datasetId, agentDefault, override) {
      const appearance = lent();
      if (!appearance) return '';
      return overrideTemplateId(
        override ?? appearance.overrideFor(datasetId).template,
        appearance.spaceFor(datasetId)?.defaultTemplateId,
        agentDefault,
      );
    },

    overrideOptions({ choices, nameOf, spaceDefault, agentDefault }) {
      const space = lent()?.spaceFor(datasetStore.currentDataset()?.id ?? '');
      return overrideOptions({
        choices,
        spaceDefaultName: nameOf(space?.[spaceDefault] ?? ''),
        agentDefaultName: nameOf(agentDefault),
      });
    },

    themes(facts) {
      /** Everything the precedence rule needs for one space, read off the signals. */
      const resolutionInput = (datasetId: string) => {
        const shown = datasetStore.currentDataset()?.id === datasetId ? facts.onScreen() : undefined;
        return themeResolutionInputOf({
          override: overrideFor(datasetId),
          space: lent()?.spaceFor(datasetId),
          onScreenTemplate: shown && { id: shown.id, themeId: templateThemeId(shown.meta) },
          useTemplateTheme: facts.useTemplateTheme(),
          hasTheme: facts.hasTheme,
          agentTheme: facts.agentTheme(),
        });
      };
      return {
        /*
          The precedence is `resolveSpaceTheme`'s — a pure function, because the rule is the feature
          and it was designed wrong once.
        */
        themeFor: (datasetId) => resolveSpaceTheme(resolutionInput(datasetId)),
        /*
          A pin that diverges from what would otherwise apply. False for the two sentinels (neither is
          a pin), and for a pin naming what would have applied anyway — saying so would put a "reset"
          in front of someone with nothing to reset. It can become true without anyone touching it: an
          administrator changing the space's default is exactly when a pin starts mattering.
        */
        pinned(datasetId) {
          const pin = overrideFor(datasetId).theme;
          if (pin === FOLLOW_SPACE || pin === AGENT_DEFAULT) return false;
          return pin !== resolveSpaceTheme({ ...resolutionInput(datasetId), themeOverride: FOLLOW_SPACE });
        },
        hiddenBy: (datasetId) => spaceThemeHiddenBy(resolutionInput(datasetId)),
      };
    },
  };
}
