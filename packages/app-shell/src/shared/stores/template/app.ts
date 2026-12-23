/**
 * The app this agent is in — the template WE's chrome is drawn from — and what follows from it: the
 * name, mark and sign-in screen it goes by, the window's title and icon, the device's memory of it,
 * and what it is drawn with. Part of `TemplateStore` — see `../TemplateStore.ts`.
 *
 * After the library, which holds the agent's own apps and the boot snapshot standing in for them,
 * and the screen, which decides safe mode and holds the working copy of an app being edited.
 */
import { appGrants } from '@shared/bundles/appTier';
import { forgetBootSnapshot } from '@shared/bundles/bootSnapshot';
import {
  type AppFace,
  deviceAppOf,
  resolveAppTheme,
  resolveFace,
  setCurrentProductName,
  svgDataUrl,
  WE_PRODUCT_NAME,
} from '@shared/bundles/brand';
import { readDeviceApp, writeDeviceApp } from '@shared/bundles/deviceApp';
import { appSpacePolicy } from '@shared/bundles/display';
import { displaySourceOf, readInstalledBundles } from '@shared/bundles/installedBundles';
import {
  bootScreenTemplate,
  createSpaceTemplate,
  placesCredentialField,
  spaceGateTemplate,
  spacePanelTemplate,
} from '@shared/bundles/judgeBundle';
import {
  appChoiceToKeep,
  appTemplateRegistry,
  DEFAULT_APP_ID,
  resolveAppTemplate,
} from '@shared/registries/appTemplates';
import { seedBundleAppId, seedBundlePages, seedBundlePieces } from '@shared/registries/seedBundles';
import { slotRegistry } from '@shared/registries/slotRegistry';
import { getSeed } from '@shared/seedRegistry';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { bundlePieceId, templateThemeIds } from '@we/schema-shared';

import { type CapabilityGroup, CHROME_TIER, PRE_SIGN_IN_TIER } from '../../registries/templateSurface';
import { leaveSafeMode } from '../../safeMode';
import { acceptTemplate } from '../../templateAcceptance';
import type { AppBrand, TemplateStore } from '../TemplateStore';
import type { ThemeChoice } from '../theme/choice';
import type { ThemeLibrary } from '../theme/library';
import { signalOn, type TemplateContext } from './context';
import type { TemplateLibrary } from './library';
import type { TemplateScreen } from './screen';

export interface TemplateAppDeps extends TemplateContext {
  /** The themes the agent has, and their default — the theme store's parts built ahead of this one. */
  themes: Pick<ThemeLibrary, 'allThemes'> & Pick<ThemeChoice, 'setDefaultTheme'>;
  library: Pick<TemplateLibrary, 'allTemplates' | 'bootSnapshot' | 'libraryLoaded' | 'isApp' | 'isPage'>;
  screen: Pick<TemplateScreen, 'safe' | 'draftOf'>;
}

export function createTemplateApp(deps: TemplateAppDeps) {
  const { reactivity, toasts, platform, themes, library, screen } = deps;
  const { memo, effect } = reactivity;
  const signal = signalOn(reactivity);
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  const { allTemplates, bootSnapshot, libraryLoaded, isApp, isPage } = library;
  const { safe, draftOf } = screen;

  /** The app the agent's settings name, or the one the snapshot remembers until they arrive. */
  const chosenApp = () => {
    const settings = datasetStore.agentSettings();
    return settings ? settings.appTemplateId : bootSnapshot()?.appTemplateId;
  };
  /** The bundles the agent's settings list, or the ones the snapshot remembers until they arrive. */
  const rememberedBundles = () => {
    const settings = datasetStore.agentSettings();
    return readInstalledBundles(settings ? settings.installedBundles : bootSnapshot()?.installedBundles);
  };

  /*
    The app this agent is in: the template WE's own chrome is drawn from.

    Their own choice, else the deployment's (the seed's `host.ui.app`, else its first bundle's app),
    else WE's. Only WE's apps and
    the agent's own copies are honoured — an app is drawn around every space, so one from a
    stranger waits for an install that asks first, and is then drawn with what that install agreed
    to (`appGrants`). Safe mode always draws WE's, so an app that hides
    every way out is never the only way in. While the app is being edited, its working copy is drawn.
  */
  const ownApps = () => allTemplates().filter((t) => isApp(t) && !t._fromSpace && !!t.id);
  const deploymentAppId = () => getSeed().host?.ui?.app || seedBundleAppId;
  const appTemplate = memo<TemplateSchema>(() => {
    const found = resolveAppTemplate({
      safe: safe.on,
      chosen: chosenApp(),
      seed: deploymentAppId(),
      own: ownApps(),
    });
    return draftOf(found) ?? found;
  });
  /** The apps on offer: what a we-select needs, and what a picker row needs — its icon, and whether it can be edited in place. */
  const appOption = (t: TemplateSchema, editable: boolean) => ({
    label: t.meta?.name ?? t.id ?? '',
    value: t.id ?? '',
    icon: t.meta?.icon ?? '',
    editable,
  });
  const appTemplateOptions = () => [
    ...Object.values(appTemplateRegistry).map((t) => appOption(t, false)),
    // An app that came in a bundle is that bundle's — forked to change, and removed with it.
    ...ownApps().map((t) => appOption(t, !t.source)),
  ];
  const appTemplateId = () => appTemplate().id ?? DEFAULT_APP_ID;
  /**
   * The space template the app the agent is in shows spaces with, and whether every space or only those
   * with none of their own; undefined when spaces keep their own. The app's display policy, from the
   * bundle it came in. See `bundles/display.ts`.
   */
  const appSpaceTemplate = memo(() =>
    appSpacePolicy(appTemplateId(), [...seedBundlePieces, ...rememberedBundles().map(displaySourceOf)]),
  );
  async function setAppTemplate(id: string): Promise<boolean> {
    const saved = await datasetStore.updateAgentSettings({ appTemplateId: appChoiceToKeep(id, deploymentAppId()) });
    /*
      Entering an app adopts its look: the first theme it names becomes the agent's default, at the
      moment they chose the app. A choice they make afterwards wins, as any later choice does — this
      is the app's suggestion made once, not a setting it keeps imposing.
    */
    const app = ownApps().find((t) => t.id === id) ?? appTemplateRegistry[id];
    const theme = templateThemeIds(app?.meta).find((themeId) => themes.allThemes().some((t) => t.id === themeId));
    if (saved && theme) await themes.setDefaultTheme(theme);
    return saved;
  }
  async function leaveSafeModeInto(appId: string): Promise<void> {
    if (typeof appId !== 'string' || !appTemplateOptions().some((option) => option.value === appId)) return;
    if (!(await setAppTemplate(appId))) {
      toasts.error('Could not change the app, so safe mode stays on');
      return;
    }
    // The device remembers the app it last drew, for the next reload's first frame. Forgotten, so
    // that frame cannot be the app just left — the one most likely to be why safe mode is on.
    forgetBootSnapshot(platform.storage, session.me()?.did);
    leaveSafeMode(platform);
  }

  /*
    The app's face — its name, mark and sign-in screen — and what follows from it. See
    `bundles/brand.ts` for the rule and `bundles/deviceApp.ts` for why the device keeps a copy.
  */
  const rememberedApp = readDeviceApp(platform.storage);
  const settled = () => !!datasetStore.agentSettings() && libraryLoaded();
  const face = memo<AppFace>(() =>
    resolveFace({
      safe: safe.on,
      settled: settled(),
      inUseBundle: appTemplate().source?.bundle,
      sources: [
        ...seedBundlePieces,
        ...rememberedBundles().map((entry) => ({
          bundleId: entry.id,
          brand: entry.brand,
          bootScreen: entry.bootScreen,
        })),
      ],
      device: rememberedApp,
    }),
  );
  const brand = memo<AppBrand>(() => {
    const { bundleId, brand: own } = face();
    return {
      active: !!own,
      bundleId,
      name: own?.name || WE_PRODUCT_NAME,
      mark: svgDataUrl(own?.mark),
      wordmark: svgDataUrl(own?.wordmark),
      about: own?.about ?? '',
      aboutPage: own?.aboutPage ?? '',
      words: own?.words ?? {},
    };
  });
  /*
    A page by the id it is kept under — a bundle's pieces are kept under `<bundle>--<piece>` — or by the
    id the app in use gave it in its own bundle. The second is how an app opens its own pages:
    `shell.openView('specs')` from the Coasys app's rail. Its author wrote `specs`, and could not
    write the kept id without knowing how a host keys a bundle's pieces, which is the host's business.
    Only the app in use's own bundle, so one app cannot open another's page by a bare name.
  */
  const bundlePage = (id: string): TemplateSchema | undefined => {
    if (safe.on) return undefined;
    const kept = (key: string) =>
      seedBundlePages[key] ??
      allTemplates().find((t) => t.id === key && isPage(t) && !t._fromSpace && !!t.source?.bundle);
    const own = appTemplate().source?.bundle;
    return kept(id) ?? (own ? kept(bundlePieceId(own, id)) : undefined);
  };

  /**
   * The app's first theme, which stands in for the agent's default until they choose one — see
   * `resolveAppTheme`. Read by the theme store, composed after this one.
   */
  const appTheme = () =>
    resolveAppTheme({
      safe: safe.on,
      settled: settled(),
      appThemeIds: templateThemeIds(appTemplate().meta),
      known: (id) => themes.allThemes().some((t) => t.id === id),
      device: rememberedApp,
    });

  // Kept for the next boot's sign-in screen, once the app in use is known rather than guessed.
  effect(() => {
    if (!settled() || safe.on) return;
    // In the app's order, its default first: that is what the next sign-in screen wears.
    const worn = templateThemeIds(appTemplate().meta).flatMap((id) => {
      const theme = themes.allThemes().find((t) => t.id === id);
      return theme ? [theme] : [];
    });
    writeDeviceApp(platform.storage, deviceAppOf(face(), worn));
  });

  // The window's name and icon, and the name code that is not a template reads.
  const baseTitle = platform.document.title();
  const baseIcon = platform.document.iconHref();
  effect(() => {
    const { active, name, mark } = brand();
    setCurrentProductName(name);
    platform.document.setTitle(active ? name : baseTitle);
    if (baseIcon !== null) platform.document.setIconHref(active && mark ? mark : baseIcon);
  });

  /*
    The sign-in screen: the app's own when it brings one that still passes — accepted at the fixed
    pre-sign-in tier, and placing the host's password field — else whatever was there before (the
    seed's, or WE's). The slot is replaced rather than drawn around, so the boot screen is one thing
    whoever drew it.

    An app's own screen is not put in the slot itself: the slot is drawn with the chrome bag, and this
    screen is a stranger's. The slot holds `AppSignInScreen`, which draws `appBootScreen` with the
    pre-sign-in bag; the seed's and WE's are chrome and go in as they are.
  */
  let baseBootScreen: SchemaNode | undefined;
  const [appBootScreen, setAppBootScreen] = signal<SchemaNode | null>(null);
  const appSignInScreen: SchemaNode = { type: 'AppSignInScreen' };
  effect(() => {
    const own = face().bootScreen;
    baseBootScreen ??= slotRegistry.get('core:bootScreen')?.node;
    let node = baseBootScreen;
    let screen: SchemaNode | null = null;
    if (own && placesCredentialField(own)) {
      const accepted = acceptTemplate(bootScreenTemplate({ bootScreen: own, name: brand().name }), {
        origin: `the app “${brand().name}”`,
        grants: PRE_SIGN_IN_TIER,
      });
      if (accepted.schema) {
        const { meta: _meta, ...rest } = accepted.schema;
        screen = rest;
        node = appSignInScreen;
      }
    }
    setAppBootScreen(screen);
    if (node && slotRegistry.get('core:bootScreen')?.node !== node) slotRegistry.replace('core:bootScreen', node);
  });

  /*
    What the app in use is drawn with — see `bundles/appTier.ts`. `null` is chrome: WE's own app, or
    one somebody made here. Settled by value, so the bag the host builds from it is rebuilt only when
    the answer changes rather than whenever the settings are rewritten.
  */
  const grantsOf = (template: Pick<TemplateSchema, 'source' | '_fromStranger'>) =>
    appGrants(template, {
      builtIn: (id) => seedBundlePieces.some((pieces) => pieces.bundleId === id),
      granted: (id) => rememberedBundles().find((entry) => entry.id === id)?.granted,
      authorship: (id) => rememberedBundles().find((entry) => entry.id === id)?.authorship?.level,
    });
  let lastGrants: readonly CapabilityGroup[] | null = null;
  const appGrantsOf = memo<readonly CapabilityGroup[] | null>(() => {
    const next = grantsOf(appTemplate());
    if (next && lastGrants && next.join() === lastGrants.join()) return lastGrants;
    lastGrants = next;
    return next;
  });

  /*
    The app's own space gate: the one the bundle its app came in brings, accepted at what the app is
    drawn with — chrome for one built in, what was agreed for one installed. Not put in the slot: the
    slot is drawn with the chrome bag, and this is drawn with the app's (see `TemplateProvider`). Safe
    mode, or an app that brings none, leaves the slot's — WE's, or the seed's.
  */
  const appSpaceGate = memo<SchemaNode | null>(() => {
    if (safe.on) return null;
    const bundleId = appTemplate().source?.bundle;
    if (!bundleId) return null;
    const own =
      seedBundlePieces.find((pieces) => pieces.bundleId === bundleId)?.spaceGate ??
      rememberedBundles().find((entry) => entry.id === bundleId)?.spaceGate;
    if (!own) return null;
    const accepted = acceptTemplate(spaceGateTemplate({ spaceGate: own, name: brand().name }), {
      origin: `the app “${brand().name}”`,
      grants: appGrantsOf() ?? CHROME_TIER,
    });
    if (!accepted.schema) return null;
    const { meta: _meta, ...rest } = accepted.schema;
    return rest;
  });

  /*
    The app's own piece of chrome drawn outside its tree — its space panel, its create-space dialog —
    chosen and accepted as its space gate is. Null leaves WE's.
  */
  const appOwn = (piece: 'spacePanel' | 'createSpace', asTemplate: (own: SchemaNode, name: string) => TemplateSchema) =>
    memo<SchemaNode | null>(() => {
      if (safe.on) return null;
      const bundleId = appTemplate().source?.bundle;
      if (!bundleId) return null;
      const own =
        seedBundlePieces.find((pieces) => pieces.bundleId === bundleId)?.[piece] ??
        rememberedBundles().find((entry) => entry.id === bundleId)?.[piece];
      if (!own) return null;
      const accepted = acceptTemplate(asTemplate(own, brand().name), {
        origin: `the app “${brand().name}”`,
        grants: appGrantsOf() ?? CHROME_TIER,
      });
      if (!accepted.schema) return null;
      const { meta: _meta, ...rest } = accepted.schema;
      return rest;
    });
  const appSpacePanel = appOwn('spacePanel', (spacePanel, name) => spacePanelTemplate({ spacePanel, name }));
  const appCreateSpace = appOwn('createSpace', (createSpace, name) => createSpaceTemplate({ createSpace, name }));

  const members = {
    appTemplate,
    appTemplateId,
    appTemplateOptions,
    setAppTemplate,
    brand,
    bundlePage,
    appGrants: appGrantsOf,
    grantsOf,
    appBootScreen,
    appSpaceGate,
    appSpacePanel,
    appCreateSpace,
    leaveSafeModeInto,
  } satisfies Partial<TemplateStore>;

  return { members, appSpaceTemplate, setAppTemplate, deploymentAppId, appTheme };
}

export type TemplateApp = ReturnType<typeof createTemplateApp>;
