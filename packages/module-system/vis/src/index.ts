/**
 * The Visualisation feature module.
 *
 * Charts are drawn from a spec in a small grammar (`@we/vis-core`) by a renderer the host lends
 * (`VisChart`, from `@we/vis-solid`), so a marketplace author composes a new kind of chart as data —
 * a spec — rather than as a code island. What the module owns is what a template needs around that:
 * the component's name, a catalogue of the grammar for authors and the AI context, a function that
 * names what a spec uses outside the grammar, and placeable parts.
 *
 * It takes the component from the host for the reason the graph and globe modules do: a module
 * package importing a framework would bring a second runtime. It has no store: a chart is a view
 * over data the template hands it, and what is selected or in view belongs to the template's own
 * state or a clock.
 */
import { defineModule, type ModuleDefinition, type ModuleHost } from '@we/module-shared';
import { validateSpec } from '@we/vis-core';

import { sampleActivity, sampleRoadmap, sampleTimeline, seasonsWheel } from './fragments';
import { LIBRARY_PARTS } from './parts';

export { VIS_CATALOG } from './catalog';
export * from './library';
export { LIBRARY_PARTS, type LibraryPart } from './parts';
export {
  activityChart,
  eventsTimeline,
  ringChart,
  roadmap,
  sampleActivity,
  sampleRoadmap,
  sampleTimeline,
  seasonsWheel,
  type ActivityChartOptions,
  type EventsTimelineOptions,
  type Ring,
  type RingChartOptions,
  type RoadmapOptions,
} from './fragments';

/** Build the module definition around the host's chart component. */
export function createVisModule(visChartComponent: unknown): ModuleDefinition {
  return defineModule({
    manifest: {
      id: 'vis',
      name: 'Charts',
      description:
        'Charts drawn from a declarative spec — bars, lines, areas, rings and timelines, with template nodes placed in them and time axes that scroll a clock.',
      icon: 'chart-bar',
      requires: { frameworks: ['solid'] },
    },
    contributes: {
      components: { VisChart: visChartComponent },
      functions: [
        {
          name: 'visProblems',
          options: [{ name: 'spec', type: 'VisSpec', doc: 'A VisChart spec.' }],
          answers: '{ path, message }[]',
          doc: 'What a VisChart spec uses that the chart grammar does not draw, each with where it is and what to do instead. Empty when the spec is drawn as written.',
          example: 'visProblems({ spec: local.chart })',
          fn: (options: { spec?: unknown } = {}) => validateSpec(options.spec),
        },
      ],
      parts: {
        seasonsWheel: {
          node: seasonsWheel,
          // The library's designed charts say the same thing better.
          unlisted: true,
          label: 'Ring chart',
          description: 'Rings around a centre — seasons around months, with a node in the middle.',
        },
        eventsTimeline: {
          node: sampleTimeline,
          // The library's designed charts say the same thing better.
          unlisted: true,
          label: 'Scrolling timeline',
          description: 'Moments and stretches on a time axis that scrolls the main clock.',
        },
        activityChart: {
          node: sampleActivity,
          // The library's designed charts say the same thing better.
          unlisted: true,
          label: 'Activity chart',
          description: 'Counts over time, stacked by kind.',
        },
        roadmap: {
          node: sampleRoadmap,
          // The library's designed charts say the same thing better.
          unlisted: true,
          label: 'Work in lanes',
          description: 'Work in lanes on a time axis, coloured by state.',
        },
        ...LIBRARY_PARTS,
      },
    },
  });
}

/** The one factory shape every module package exports — the generated registry imports it. */
export const createModule = (host: ModuleHost): ModuleDefinition => createVisModule(host.components.VisChart);
