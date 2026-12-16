/**
 * The theme chosen: the one on screen, and this agent's default as they chose it. Part of
 * `ThemeStore` — see `../ThemeStore.ts`.
 *
 * Built ahead of the template store with the library, because entering an app adopts its look: the
 * app's first theme becomes the agent's default the moment they choose the app, and the template
 * store is where the app is chosen.
 */
import { readDeviceApp } from '@shared/bundles/deviceApp';
import { appTemplateRegistry } from '@shared/registries/appTemplates';
import { seedBundleAppId, seedBundleApps } from '@shared/registries/seedBundles';
import { getSeed } from '@shared/seedRegistry';
import type { ReactivityPort } from '@we/reactivity';
import { templateThemeId } from '@we/schema-shared';

import { distinctSignal } from '../../distinctSignal';
import type { PlatformStorage } from '../../platform/port';
import type { DatasetStore } from '../DatasetStore';
import type { ThemeStore } from '../ThemeStore';

export const THEME_KEY = 'we.theme';

/**
 * What `AgentSettings.defaultThemeId` holds for an agent who has never chosen: the model's default
 * (`'default'`, which names no theme) or nothing. Read as "no choice", so the app's own theme can
 * stand in for it.
 */
const UNCHOSEN_THEME_IDS = new Set(['', 'default']);

/** The first theme the deployment's own app names (the seed's `host.ui.app`, or its first bundle's app). */
function seedAppThemeId(): string | undefined {
  let appId: string | undefined;
  try {
    appId = getSeed().host?.ui?.app || seedBundleAppId;
  } catch {
    appId = seedBundleAppId;
  }
  if (!appId) return undefined;
  const app = seedBundleApps[appId] ?? appTemplateRegistry[appId];
  return templateThemeId(app?.meta);
}

export function getInitialThemeId(storage: PlatformStorage): string {
  const saved = storage.getItem(THEME_KEY);
  if (saved && !UNCHOSEN_THEME_IDS.has(saved)) return saved;
  // Nobody has chosen on this device: the app it last ran, else the app the deployment opens in.
  return readDeviceApp(storage)?.themes?.[0]?.id ?? seedAppThemeId() ?? 'dark';
}

export function createThemeChoice(deps: {
  reactivity: ReactivityPort;
  platform: { storage: PlatformStorage };
  datasetStore: Pick<DatasetStore, 'agentSettings' | 'updateAgentSettings'>;
}) {
  const { reactivity, datasetStore } = deps;
  const { storage } = deps.platform;

  /*
    The theme an agent who has not chosen one wears: the one the app in use offers first, else what
    this device last wore. Their own choice, once made, always wins — see `UNCHOSEN_THEME_IDS`.
  */
  const chosenDefaultThemeId = (): string | undefined => {
    const own = datasetStore.agentSettings()?.defaultThemeId;
    return own && !UNCHOSEN_THEME_IDS.has(own) ? own : undefined;
  };

  const [currentThemeId, setCurrentThemeId] = distinctSignal<string>(reactivity, getInitialThemeId(storage));

  function setDefaultTheme(themeId: string): Promise<boolean> {
    storage.setItem(THEME_KEY, themeId);
    setCurrentThemeId(themeId);
    return datasetStore.updateAgentSettings({ defaultThemeId: themeId });
  }

  const members = { currentThemeId, setDefaultTheme } satisfies Partial<ThemeStore>;

  return { members, currentThemeId, setCurrentThemeId, chosenDefaultThemeId, setDefaultTheme };
}

export type ThemeChoice = ReturnType<typeof createThemeChoice>;
