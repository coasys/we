/**
 * WE Seed File System
 *
 * Defines the shape of we-seed.json — the single source of truth for
 * project metadata, platform paths, and which apps are embedded in the shell.
 */

import type { SchemaNode } from '@we/schema-shared';
import type { SpaceStarter } from '@we/schema-shared';

/**
 * One module a deployment ships, when a bare id is not enough to say.
 *
 * `package` names the npm package the module's `createModule` factory comes from, for a module that
 * is not one of this monorepo's own — the deployment adds the package, names it here, and rebuilds.
 * Omitted, the id resolves to `@we/module-<id>`.
 */
export interface WeSeedModule {
  id: string;
  /** The package exporting `createModule`. Defaults to `@we/module-<id>`. */
  package?: string;
  /**
   * Whether a space that has never decided has this module on. Defaults to true. `false` ships the
   * module for communities to opt into without putting it in every existing space at once.
   */
  enabled?: boolean;
}

/**
 * Custom elements from a library this deployment bundles — a chart, a rating, a map — that templates
 * may then name as ordinary nodes.
 *
 * ## Why this is a seed decision
 *
 * A template is data and cannot load code, so a visual primitive WE does not ship used to mean a merge
 * into this repository. But the renderer already mounts any hyphenated tag, and a custom element
 * is framework-neutral by construction. What was missing was a deployment saying "these tags are
 * defined here, trust them" — so the validator stops calling them unknown, the reference documents
 * them, and the build imports what defines them. The trust is the deployment's, exactly as it is for
 * a bundled module: it chose the package and rebuilt.
 */
export interface WeSeedElements {
  /** The npm package providing the elements. Must be a dependency of `@we/app-shell`. */
  package: string;
  /**
   * Modules imported for their side effect of defining the elements, in order. Defaults to the package
   * itself. Name the per-component entry points where a library offers them, so the build carries
   * only the elements listed.
   */
  define?: string[];
  /**
   * The tags templates may name. Defaults to every element the package's custom-elements manifest
   * declares — list them to allow a few from a large library.
   */
  tags?: string[];
  /**
   * Path to the custom-elements manifest within the package. Defaults to the `customElements` field
   * of its `package.json`, which is where the convention puts it.
   */
  manifest?: string;
}

export interface WeSeedFile {
  /** Project metadata */
  project: {
    /** Workspace/project name */
    name: string;
    /** Semantic version */
    version: string;
    /** Brief description */
    description: string;
    /** Author or organization */
    author: string;
    /** Repository URL */
    repository?: string;
    /** License identifier (SPDX) */
    license?: string;
  };

  /**
   * Feature modules this deployment ships, by module id — or as an entry naming more.
   *
   * A deployment declaring what it includes is what the seed is *for*. Ids are matched against the
   * bundled module set at boot; an id with no bundled module is reported rather than ignored, since a
   * silently missing module surfaces later as an unexplained missing component.
   *
   * **The order is the module rail's order.** And the list is what `pnpm --filter @we/app-shell
   * generate-modules` bundles: an unlisted module leaves the build rather than merely the rail.
   *
   * `AgentSettings.installedModules` and `Space.enabledModules` carry the per-agent and per-space
   * halves; `enabled: false` here is what a space starts with for a module the deployment ships for
   * people to opt into. See {@link WeSeedModule}.
   */
  modules?: Array<string | WeSeedModule>;

  /**
   * Custom elements from libraries this deployment bundles, which templates may name. See
   * {@link WeSeedElements}. Generated into the build by `pnpm --filter @we/app-shell generate-elements`,
   * and into the reference and the validator by `generate-context`.
   */
  elements?: WeSeedElements[];

  /**
   * What this deployment believes each capability's settings should start as.
   *
   * `{ "<group>": { "<key>": value } }`, where a group is a module id. The least specific of the
   * four levels a setting resolves through — a white-label that ships with call recording off says
   * so here rather than by patching the module's declared default, and every space it creates
   * inherits that without anyone touching a switch.
   *
   * Unlisted keys are **silence**, not a value: a deployment that says nothing leaves the module's
   * own default standing. See `moduleSettings.ts` for the order and for `restrict`.
   */
  settings?: Record<string, Record<string, boolean | string | number>>;

  /**
   * Built-in template ids this deployment ships, matched against the bundled template set.
   *
   * The counterpart to `modules`, and until now the missing half of the seed: a deployment could
   * declare which *capabilities* it includes but not which *interfaces*, even though templates are
   * the highest-volume contribution type in the whole system. Without it "built-in" was
   * all-or-nothing — whatever `templateRegistry` happened to import shipped everywhere, so adding a
   * showcase template imposed it on every white-label.
   *
   * **Unlisted templates leave the bundle**, not merely the picker: `pnpm --filter @we/app-shell
   * generate-templates` rewrites the generated registry from this list, so an unselected template
   * is never imported. Runtime filtering would have hidden it while still shipping it.
   *
   * Omit to ship the default set (`['default']`). An empty array is a deployment with no built-in
   * templates at all — legal, and what a host expecting to load everything from a marketplace
   * wants.
   */
  templates?: string[];

  /**
   * Bundles this deployment builds in — apps as data, by id, each read from
   * `bundles/<id>.bundle.json` at the repository root.
   *
   * Built in the way `templates` are: a bundle's app, space templates, sections and theme join the
   * built-in registries, read-only and forkable, and change with the next deploy. Nobody is asked,
   * because whoever built the deployment chose them. The first bundle bringing an app is the
   * deployment's app unless `host.ui.app` names another. Its record types are not built in — they
   * belong to spaces, and are added to one by whoever runs it.
   *
   * `pnpm --filter @we/app-shell generate-bundles` writes them into the build.
   */
  bundles?: string[];

  /**
   * Examples this deployment offers in its library, by id, each read from
   * `bundles/examples/<id>.example.json`.
   *
   * An example is a whole composition to look at and fork, not an app a space runs. Omit to offer none.
   * `pnpm --filter @we/app-shell generate-bundles` writes them into the build.
   */
  examples?: string[];

  /**
   * Built-in view ids this deployment ships — a space's *sections*, as opposed to `templates`, which
   * are whole interfaces.
   *
   * Same mechanism, one tier down, and the tier is what it buys: a deployment that wants the default
   * arrangement but not the globe used to have to fork the default template to remove one route.
   * Now it drops `"globe"` from this list and the Cesium view leaves the bundle entirely.
   *
   * **The order is the default section order.** A space that has never been configured shows its
   * sections in the order written here, so arranging a deployment's nav is done by writing this
   * array rather than by a second setting.
   *
   * Omit to ship every bundled view. An empty array is a deployment whose spaces have no sections at
   * all — legal, and what a kiosk or a single-purpose landing shell wants.
   */
  views?: string[];

  /**
   * Sites this deployment lets content load from, beyond its own origin.
   *
   * The Content-Security-Policy (`@we/csp`) names its sources for images, video and audio, and frames
   * rather than allowing every https site — a template that could load from anywhere could send what
   * it reads anywhere, in the URL. These are added to the defaults (map tiles, YouTube and Vimeo, the
   * hosting directory). Each is `https://host` or `https://*.host`, with no path; a scheme alone or a
   * bare `*` fails the build. List a host only if nobody but its owner can read its request logs.
   * Embedded apps' `paths.webUrl` are added to `frames` without being listed here.
   */
  contentSecurity?: {
    images?: string[];
    media?: string[];
    frames?: string[];
  };

  /** Host app customization (WE shell) — optional white-labeling */
  host?: {
    /** Launcher UI customization */
    ui?: {
      /** Custom boot screen schema (replaces default) */
      bootScreen?: SchemaNode;
      /**
       * What stands at a space's address while the space cannot be drawn — one not joined, or a
       * dataset that is not a WE space yet (replaces the default). It places the host's
       * `host.spaceGate.join` and `host.spaceGate.initialize` parts to keep their steps.
       */
      spaceGate?: SchemaNode;
      /**
       * The app this deployment opens in: the id of an app template it ships (`meta.role: 'app'`).
       * Defaults to WE's own. An agent may choose one of their own copies instead.
       */
      app?: string;
      /**
       * Whether this deployment offers the assistant: the panel that builds the space on screen and
       * holds the person's own conversations. Default true. A white-label whose app has not taken it
       * on says `false`, and it never opens, not even over a new space.
       */
      assistant?: boolean;
    };
  };

  /** AD4M-specific configuration */
  ad4m?: {
    /**
     * Where the bundled executor keeps its data — the agent's keys, datasets and settings.
     * `~` expands to the home directory. Read at build time by each desktop host's
     * `generate-seed-config.cjs`; overridden at run time by `WE_AD4M_DATA_PATH`.
     *
     * Defaults to `~/.ad4m`, which is also the launcher's location — so out of the box WE
     * desktop, Flux and the ADAM launcher share one agent. Pointing this elsewhere gives WE its
     * own isolated agent, and is a **data migration, not a preference**: an existing agent does
     * not follow the path, so a running install would come up empty with no error and no obvious
     * way back. Change it deliberately, on a fresh install or after moving the directory yourself.
     */
    dataPath?: string;
    /**
     * The link server a shared space syncs through unless its creator picks another, e.g.
     * `https://links.example.org`. Creating a space that syncs through a server offers it first,
     * then the link server of the universe the executor runs in (as it reports it, never another
     * universe's) and an address typed in; unset, that universe server is the default. Each space
     * gets a fresh room on the server chosen.
     *
     * The server has to be reachable by every member, and should run with `AUTO_ADMIT=true`:
     * otherwise only the space's creator is admitted to its room, and nothing in WE can admit
     * anyone else.
     */
    linkServerUrl?: string;
    /**
     * An `ad4m-executor` binary of your own for the desktop hosts to run, relative to the workspace
     * root (or absolute). Leave it out to run the one that matches the pinned AD4M version, which
     * `pnpm ad4m:executor` downloads.
     */
    executorPath?: string;
    /**
     * The ad4m repo checkout, relative to the workspace root (or absolute). Feeds the Tauri
     * `Cargo.toml` path dependencies, which is why its absence is only a warning: Electron
     * spawns the prebuilt binary and never needs the source.
     */
    repoPath?: string;
    /** AI agent configuration */
    ai?: {
      /** Enable AI features */
      enabled: boolean;
      /** Custom prompts or configurations */
      config?: Record<string, unknown>;
    };
    /** Perspective definitions */
    perspectives?: Array<{
      name: string;
      uuid?: string;
    }>;
    /** Language bundles to install */
    languages?: Array<{
      name: string;
      address?: string;
    }>;
    /** Executor configuration */
    executor?: {
      /** Custom executor settings */
      config?: Record<string, unknown>;
    };
  };

  /**
   * What a desktop build of this deployment is called and looks like on the machine it is installed
   * on: the name in the window title, the menu and the installer, the identifier the OS installs it
   * by, and its icon. Fixed at build time, so a seed's rather than a cartridge's — a cartridge
   * renames the window from inside, but cannot rename the binary somebody installed.
   *
   * Each field falls back to WE's own, so a seed that leaves this out builds WE. Where the build keeps
   * its data is `ad4m.dataPath`; a second deployment should set its own, so two executors at
   * different versions never share one database.
   */
  desktop?: {
    /** The name a person reads: window title, menu, installer, `.desktop` `Name=`. Default `WE`. */
    productName?: string;
    /**
     * The identifier the OS installs the app by, without the runtime: `io.coasys.app` builds
     * `io.coasys.app.electron` and `io.coasys.app.tauri`, so the two desktop hosts can be installed
     * side by side. Default `io.weco.we`.
     */
    appId?: string;
    /**
     * The identifier of the Tauri app, when it is not `<appId>.tauri`. The Coasys app sets
     * `org.coasys.app`, which is also the service name of its keychain items. An install made with
     * `<appId>.tauri` moves the webview's data folder to the new identifier once, at its first start.
     */
    tauriId?: string;
    /**
     * The icon, as an SVG file relative to the repository root, drawn as it is with a margin around
     * it. Default WE's own mark, composed onto its themed tile by `@we/brand`.
     */
    icon?: string;
  };

  /**
   * What the Android phone app (`apps/we-mobile`) is called and installed as. Fixed when the app is
   * built, like `desktop`. A test build appends `.debug` to the id and " Dev" to the name.
   */
  mobile?: {
    /** The name under the icon and on the app's error page. Default `desktop.productName`, else `WE`. */
    productName?: string;
    /**
     * The whole application id, with no runtime appended: `org.coasys.app`. Android installs an
     * update only over the same id. Default `io.weco.we`; `desktop.appId` is not used.
     */
    appId?: string;
    /**
     * The icon, as an SVG file relative to the repository root. Default `desktop.icon`, else WE's
     * own mark.
     */
    icon?: string;
  };

  /** Electron-specific configuration */
  electron?: {
    /** Path to the built app dist (relative to we-electron) */
    appDistPath?: string;
    /** Base port for Express servers serving embedded app bundles */
    basePort?: number;
  };

  /** Tauri-specific configuration */
  tauri?: {
    /** Path to the built app dist (relative to we-tauri) */
    appDistPath?: string;
    /** Base port for the servers serving embedded app bundles. Default `8080`. */
    basePort?: number;
  };

  /**
   * The neighbourhood URL of the global discovery space.
   * When set, users who haven't joined will be prompted to join on first launch.
   * Create this perspective locally, publish it as a neighbourhood, then paste its sharedUrl here.
   */
  globalSpaceUrl?: string;

  /**
   * What a new space can start with, beyond the structure the host always makes — settings defaults,
   * the records it begins with, the landmarks templates find them by, and the opinionated switches. See
   * `spaceStarter.ts` in `@we/schema-shared`. A new space gets the first, unless the app in use came in
   * a bundle the seed builds in and that bundle brings a starter of its own; the others are there for a
   * create dialog to offer. Absent, a space starts with its structure and nothing else.
   */
  spaceStarters?: SpaceStarter[];

  /**
   * The hosting index this app lists hosts from, and that a host's operator lists their computer on,
   * for each universe a build can belong to (`WE_UNIVERSE`): a build reads its own universe's, e.g.
   * `{ "production": "https://hosting.example.org", "staging": "https://hosting-staging.example.org" }`.
   * Each address is also allowed as an image source, for the hosts' pictures.
   *
   * Absent, or absent for the build's universe: the host choice lists no hosts (a person can still add
   * one by its address), and Settings → Hosting can host for free but cannot list this computer.
   */
  hostingIndex?: { development?: string; staging?: string; production?: string };

  /** The unit the hosting index's prices are in, as written after a number ("HF"). Omitted, prices show bare. */
  hostingIndexUnit?: string;

  /**
   * The neighbourhood URL of the module marketplace.
   * When set, users get a marketplace icon in the sidebar. First click prompts them to join.
   */
  marketplaceUrl?: string;

  /**
   * The platform API this deployment's environment talks to, e.g. `https://api.coasys.app`: an
   * `https` origin, with no path. The app reads the hosting index's list of hosts from it
   * (`GET <platformApiUrl>/v1/index/hosts`), which the platform answers only to the Coasys app
   * origins. Unset, the host list shows no index hosts and a person can still add a host by its
   * address. One value per environment: staging builds name the staging API, production the other.
   */
  platformApiUrl?: string;

  /** Embedded applications shown in the shell sidebar */
  apps: Array<{
    /** Unique app identifier (e.g., "flux") */
    id: string;
    /** Display name shown in sidebar */
    name: string;
    /** Phosphor icon name for the sidebar button */
    icon: string;
    /** Optional image URL for the sidebar avatar */
    image?: string;
    /** Brief description */
    description?: string;
    /** AD4M capabilities/permissions this app requires */
    capabilities: Array<'perspectives' | 'languages' | 'agents' | 'filesystem' | 'network'>;

    /** Build and install commands for this app */
    commands: {
      /** Command to install dependencies */
      install: string;
      /** Command to build the app */
      build?: string;
      /** Command to start the dev server */
      dev?: string;
    };

    /** File paths — used by generate-seed-config.cjs and resolveAppUrl */
    paths: {
      /** Root directory of the app (relative to workspace root) */
      projectRoot: string;
      /** Distribution/build output directory */
      dist: string;
      /** Development server configuration */
      devServer?: {
        /** Port number */
        port: number;
        /** Host address */
        host?: string;
      };
      /** URL used when running on the web platform (e.g. deployed Netlify URL) */
      webUrl?: string;
    };
  }>;
}
