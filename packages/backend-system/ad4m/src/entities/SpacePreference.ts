/**
 * GENERATED from src/manifest/SpacePreference.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

/**
 * One agent's personal choices for one space.
 *
 * The private half of per-space settings. `Space` holds what the community decided and every member
 * sees; this holds what *I* decided about that community, and nobody else sees it — which modules I
 * want here, and which template and theme I want when I open it.
 *
 * **Held in the root dataset, never in the space.** That is the whole point: writing it into the
 * shared dataset would sync my choices to everyone else in the community, which is a privacy
 * leak wearing a setting's clothes.
 *
 * Keyed by the dataset id rather than by `Space.url`, because a personal space has no url and this
 * has to work for one.
 *
 * One record per space rather than one per concern, because these are the same kind of thing and
 * they are read together — the alternative was a module-preference record beside a theme-preference
 * record beside the existing `SpaceTemplatePreference`, three round trips to answer "how do I want
 * this space set up". The older `SpaceTemplatePreference` is left in place: it holds
 * data already written, and it records a coarser choice (follow the space, or follow my own default)
 * that `templateId` here subsumes — an empty override means "follow the space", so migrating it is a
 * later, separable step.
 */
@Model({ name: 'SpacePreference', namespace: 'we://' })
export class SpacePreference extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://SpacePreference' })
  flag: string = '';

  /** The dataset id of the space these choices apply to. */
  @Property({ through: 'we://space_uuid' })
  spaceUuid: string = '';

  /**
   * Module ids this agent has muted here, as a list.
   *
   * A list of exclusions rather than of inclusions, so a module the community enables later still
   * appears — silence about a module means "no opinion", not "no".
   */
  @Property({ through: 'we://muted_modules' })
  mutedModules?: unknown;

  /**
   * What this agent, in this space, decides about each capability's settings, as an object keyed
   * by group.
   *
   * `{ "<group>": { "<key>": value } }`, where a group is a module id or a capability the host
   * declares. One field rather than one per setting: `autoInterpret` and `extractionTargets` are
   * here as bespoke columns already, and every capability that wanted an opinion added another — a core entity accreting a field on behalf of a module is
   * the shape this replaces.
   *
   * **Absent means "no opinion"**, never "off" — the same rule as `enabledModules`. A level says
   * nothing until somebody sets something, and the resolver takes the most specific level that
   * has an opinion. See `moduleSettings.ts` in the app shell for the order and for how a
   * `restrict` setting differs.
   */
  @Property({ through: 'we://module_settings' })
  moduleSettings?: unknown;

  /**
   * View ids this agent has hidden here, as a list.
   *
   * The private half of the section list: the community decides which sections a space *has*
   * (`Space.enabledViews`), and this decides which of them one agent bothers to see. Kept apart
   * because they answer to different people — hiding a section for yourself must never remove it
   * for everybody, and the failure mode of conflating them is a member quietly deleting a tab
   * out of a space they merely joined.
   *
   * Exclusions rather than inclusions, exactly as `mutedModules` is: a section the community
   * adds later appears, because silence about a view means "no opinion", not "no".
   */
  @Property({ through: 'we://hidden_views' })
  hiddenViews?: unknown;

  /**
   * The template this agent wants when they open this space, overriding the space's default.
   *
   * One of {@link FOLLOW_SPACE}, {@link AGENT_DEFAULT}, or a template id. Deliberately not a boolean
   * "use my own": which template is a richer answer than whether, and it lets someone pick a third
   * template that is neither the space's choice nor their global default.
   */
  @Property({ through: 'we://template_id' })
  templateId: string = '';

  /** The theme this agent wants in this space. Same three-way value as `templateId`. */
  @Property({ through: 'we://theme_id' })
  themeId: string = '';
}
