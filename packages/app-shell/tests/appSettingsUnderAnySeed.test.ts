/**
 * An app keeps what it has not taken on, in whichever deployment builds it in.
 *
 * WE's own seed builds Coasys's app in, and everyone who has not chosen an app opens in it, so what
 * Coasys's team has not agreed to (the space's assistant, cursors on arrival, their trails) has to be
 * the app's to decline. Tested here under WE's own seed, provided as it ships, through
 * the same two readers the composition uses.
 */
import { appTemplateRegistry, DEFAULT_APP_ID } from '@shared/registries/appTemplates';
import { bundledModules } from '@shared/registries/bundledModules.generated';
import { getSeed, provideSeed } from '@shared/seedRegistry';
import type { ModuleDefinition } from '@we/module-shared';
import { describe, expect, it } from 'vitest';

import weSeed from '../../../we-seed.json';
import { deploymentSettings, resolveGroup } from '../src/shared/moduleSettings';
import { activityOffered } from '../src/shared/stores/ActivityStore';
import { assistantOffered } from '../src/shared/stores/AssistantStore';
import type { WeSeedFile } from '../src/types/seed';

provideSeed(weSeed as unknown as WeSeedFile);

/** Coasys's app as WE's build installs it: `<bundle>--<app>`. */
const COASYS_APP = 'coasys--app';

const live = Object.values(bundledModules)
  .map((factory) => factory({ components: {} }) as ModuleDefinition)
  .find((definition) => definition.manifest.id === 'live');

const liveGroup = { id: 'live', label: 'Live', settings: live?.contributes?.settings ?? [] };

/** The live module's settings as they resolve with nobody but the deployment having spoken. */
const liveSettingsIn = (appId: string) =>
  resolveGroup(liveGroup, {
    deployment: deploymentSettings(getSeed().settings, appTemplateRegistry[appId]?.meta?.settings),
  });

describe('Coasys’s app, drawn in WE’s own deployment', () => {
  it('is built in, and the seed says nothing about the assistant or the live module', () => {
    expect(appTemplateRegistry[COASYS_APP]).toBeDefined();
    expect(getSeed().host?.ui?.assistant).toBeUndefined();
    expect((getSeed().settings as Record<string, unknown> | undefined)?.live).toBeUndefined();
  });

  it('does not offer the assistant', () => {
    expect(assistantOffered(appTemplateRegistry[COASYS_APP].meta, getSeed().host?.ui?.assistant)).toBe(false);
  });

  // `activityStore.test.ts` says what that means: no space read, none watched.
  it('has no Activity', () => {
    expect(activityOffered(appTemplateRegistry[COASYS_APP].meta)).toBe(false);
  });

  it('keeps cursors off on arrival and draws them without trails', () => {
    expect(liveSettingsIn(COASYS_APP)).toMatchObject({ cursorsOnArrival: false, trails: false });
  });
});

describe('WE’s own app, in the same deployment', () => {
  it('offers the assistant, starts cursors on arrival, without trails', () => {
    expect(assistantOffered(appTemplateRegistry[DEFAULT_APP_ID].meta, getSeed().host?.ui?.assistant)).toBe(true);
    expect(liveSettingsIn(DEFAULT_APP_ID)).toMatchObject({ cursorsOnArrival: true, trails: false });
  });
});

describe('Activity', () => {
  it('is offered by WE’s own app', () => {
    expect(activityOffered(appTemplateRegistry[DEFAULT_APP_ID].meta)).toBe(true);
  });

  // Coasys redesigned is WE's own app under Coasys's name, so it offers what WE's does.
  it('is offered by no other app WE ships but Coasys redesigned', () => {
    const offering = Object.entries(appTemplateRegistry).filter(([, app]) => activityOffered(app.meta));
    expect(offering.map(([id]) => id)).toEqual([DEFAULT_APP_ID, 'coasys-next--app']);
  });
});

describe('the deployment’s word where the app says nothing', () => {
  it('declines the assistant when the seed does', () => {
    expect(assistantOffered(appTemplateRegistry[DEFAULT_APP_ID].meta, false)).toBe(false);
  });

  it('is overruled by the app where the app says yes', () => {
    expect(assistantOffered({ offersAssistant: true }, false)).toBe(true);
  });
});
