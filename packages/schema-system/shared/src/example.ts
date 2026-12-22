/**
 * An example as WE ships it: a whole design to learn from, borrow from or start a space with.
 *
 * The bundle is the design itself, installed through the same consent screen as any app. Beside it
 * sit what an example adds: the labels it is found by, a note on what makes it work, where it came
 * from, and the parts of it worth taking alone (`meta.role: 'part'` templates with their example
 * rows), which go into a space one at a time through the library rather than with the bundle.
 *
 * A catalog entry, not a record: examples are read from files the deployment ships, never stored in
 * anybody's dataset until somebody keeps or installs one.
 */
import type { BundleAssets } from './assets';
import type { Bundle } from './bundle';
import type { TemplateSchema } from './types';

export const EXAMPLE_FORMAT = 'we-example' as const;

export interface ExampleLabels {
  /** What kind of thing it is: `journal`, `manifesto`, `social`. */
  archetype: string[];
  /** Who it suits: `arts collective`, `neighbourhood`, `garden club`. */
  community: string[];
  /** How it feels: `editorial`, `raw`, `calm`, `warm`. */
  mood: string[];
  density: 'airy' | 'balanced' | 'dense';
}

/** What an example is listed by, before it is opened: small enough to hold for every example. */
export interface ExampleSummary {
  id: string;
  name: string;
  description: string;
  icon: string;
  labels: ExampleLabels;
  /** What is inside, by name: its views, themes, parts and record types. */
  contents: { views: string[]; themes: string[]; parts: string[]; recordTypes: string[] };
}

export interface ExampleEntry extends ExampleSummary {
  format: typeof EXAMPLE_FORMAT;
  /** What makes the design work: for somebody choosing it and for a model adapting it. */
  note: string;
  /** Whose work it was studied from, and on what terms. */
  credit?: string;
  parts: Array<TemplateSchema & { id: string }>;
  bundle: Bundle;
  /**
   * What it is drawn with where nothing of it is installed — its card and its page in the library —
   * and what a space started from it may begin with: its people, its records, and where to land.
   * Not in the bundle, which installs a design and never anybody's content.
   */
  sample: { route: string; agents: Array<Record<string, unknown>>; records: Array<Record<string, unknown>> };
  /**
   * Pictures of it drawn with its sample, page by page, at a desktop and a phone's width and in each
   * of its themes: what a composition's card and page show, since a whole space cannot be drawn
   * without a space to read. Not in the checked-in file: the app's build reads them from
   * `bundles/examples/<id>/` and adds them, as files (`assets`).
   */
  screens?: ExampleScreen[];
  /**
   * The files its parts, sample and screens refer to (`asset:sha256-…`), by hash, with each one's
   * type and size. The bundle lists its own. The bytes are served beside the example by the
   * deployment that ships it; see `assets.ts`.
   */
  assets?: BundleAssets;
}

/** One picture of an example. */
export interface ExampleScreen {
  /** The page, as its route names it: `/`, `/essay`. */
  route: string;
  /** What the page is called: "Contents", "An essay". */
  page: string;
  device: 'desktop' | 'mobile';
  /** The theme it is drawn in, by its id in the bundle. Absent: the first. */
  theme?: string;
  /** The picture: a file reference (`asset:sha256-…`) in the catalog, a URL once the app has read it. */
  src: string;
  /** Its size in pixels, so a card can hold its place before it arrives. */
  width: number;
  height: number;
}

/** The summary of an entry: what a listing holds. */
export function summariseExample(entry: Omit<ExampleEntry, 'contents' | 'sample'>): ExampleSummary {
  const { bundle } = entry;
  const named = (items: Array<{ name?: string; meta?: { name?: string } }> | undefined) =>
    (items ?? []).map((item) => item.meta?.name ?? item.name ?? '').filter(Boolean);
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    icon: entry.icon,
    labels: entry.labels,
    contents: {
      views: named((bundle.templates ?? []).filter((t) => t.meta?.role === 'view')),
      themes: named([...(bundle.theme ? [bundle.theme] : []), ...(bundle.themes ?? [])]),
      parts: named(entry.parts),
      recordTypes: (bundle.recordTypes ?? []).map((t) => t.name),
    },
  };
}
