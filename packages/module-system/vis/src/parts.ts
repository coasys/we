/**
 * The chart library as placeable parts: each fragment in `./library` drawn over the sample workspace
 * in `./samples`, so a part shows what it is the moment it is placed. Binding one to a space's own
 * records is a matter of replacing its `data` with a query.
 */
import type { SchemaNode } from '@we/schema-shared';

import {
  activityHeatmap,
  beeswarm,
  collectionTree,
  cycleWheel,
  donutChart,
  gantt,
  histogram,
  kpiTiles,
  rangeLine,
  scatterChart,
  slopeChart,
  sparklineList,
  stackedBars,
  streamgraph,
  treemapChart,
  waffleChart,
  yearTimeline,
} from './library';
import {
  ATTENDANCE,
  CHANNELS,
  CHECKINS_BY_MONTH,
  COLLECTIONS,
  CONTRIBUTIONS,
  DAILY_ACTIVE,
  DAYS_TO_CLOSE,
  EVENTS,
  HOW_FOUND,
  MEMBER_RHYTHM,
  MEMBERS,
  MILESTONES,
  ONBOARDING,
  POSTS_BY_CHANNEL,
  POSTS_BY_TAG,
  POSTS_BY_TOPIC,
  PROGRAMMES,
  ROADMAP,
  TARGETS,
  TOPIC_SHARE,
} from './samples';

export interface LibraryPart {
  node: SchemaNode;
  label: string;
  description: string;
}

export const LIBRARY_PARTS: Record<string, LibraryPart> = {
  stackedBars: {
    label: 'Stacked bars',
    description: 'Counts per week split by series, stacked, with the peak week totalled.',
    node: stackedBars({
      data: POSTS_BY_CHANNEL,
      order: ['Discussion', 'Events', 'Help'],
      highlight: '2026-12-07',
      summary:
        'Weekly posts grew from **59** to **89** over 12 weeks, the highest week in the period. Discussion carries **63%** of all posts; the dip in the week of Nov 9 is the half-term break.',
    }),
  },
  rangeLine: {
    label: 'Line with a range',
    description: 'A measure over time with its low–high range as a band and last year dashed.',
    node: rangeLine({
      data: DAILY_ACTIVE,
      compare: 'lastYear',
      subtitle: 'Weekly mean with the daily low–high range, Jun–Dec 2026',
      summary:
        'Daily actives averaged **81** in the latest week, up **52%** since June and **33%** above the same week last year. The summer low was **46** (Aug 10); the widest day range came with the Harvest fair.',
    }),
  },
  sparklineList: {
    label: 'Sparklines in a list',
    description: 'A row per item with its number, its change and a small line of the last 30 days.',
    node: sparklineList({
      rows: CHANNELS,
      summary:
        '**773** posts across six channels. Garden club grew fastest (**+44%**); Events fell most (**−19%**). Weekend dips show in every channel.',
    }),
  },
  donut: {
    label: 'Donut and progress rings',
    description: 'Parts of a whole as a donut with the total in the middle, and steps as progress rings.',
    node: donutChart({
      parts: MEMBER_RHYTHM,
      steps: ONBOARDING,
      summary:
        '**43%** of 276 members are active every week; **33** have not been seen in 90 days. Onboarding drops off at events: **84%** completed a profile but only **47%** have attended one.',
    }),
  },
  activityHeatmap: {
    label: 'Activity heatmap',
    description: 'A year of days as a grid of weeks, each day coloured by its count.',
    node: activityHeatmap({
      data: CONTRIBUTIONS,
      summary:
        '**1,144** contributions over the year, about **3.1** a day. Saturdays are busiest (avg **5.2**) thanks to the market; the peak was **26** on May 16, the spring fair. August and the holidays go quiet; 65 days had no activity.',
    }),
  },
  scatter: {
    label: 'Scatter and bubbles',
    description: 'Two measures against each other, sized by a third, coloured by group, with a ratio line.',
    node: scatterChart({
      data: MEMBERS,
      groups: ['Founding members', 'Joined 2025', 'Joined 2026'],
      ratio: { k: 2, label: '2 replies per post' },
      summary:
        '**26** of 60 members draw two or more replies per post. **Rosa** posts little but gets the most replies per post (4.4); **Theo** posts most but draws under one reply each. Founding members cluster up and to the right and attend more events.',
    }),
  },
  histogram: {
    label: 'Histogram',
    description: 'How values spread, in equal bins, with the median and 90th percentile marked.',
    node: histogram({
      data: DAYS_TO_CLOSE,
      summary:
        'Half of tasks close within **5.3 days** and **60%** within a week. A second hump around two weeks is the longer projects; **10%** take more than 17 days, and 1 ran past 40 (pale bar).',
    }),
  },
  gantt: {
    label: 'Roadmap',
    description: 'Work in streams on a time axis: each bar its progress, milestones as diamonds.',
    node: gantt({
      tasks: ROADMAP,
      milestones: MILESTONES,
      streams: ['Space', 'Events', 'People'],
      view: { from: '2026-11-01', to: '2027-06-01' },
      summary:
        '**8** projects across three workstreams; **4** are in flight today. The Winter market and tool inventory are nearly done; the Lending system is **20%** through, with its launch milestone on Feb 14. January is the busiest month ahead, with **4** projects overlapping.',
    }),
  },
  yearTimeline: {
    label: 'Events timeline',
    description: 'A year of events sized by turnout, the named ones on stems, programmes in lanes above.',
    node: yearTimeline({
      events: EVENTS,
      programmes: PROGRAMMES,
      types: ['Meetup', 'Workshop', 'Social'],
      view: { from: '2026-01-01', to: '2027-01-01' },
      summary:
        '**22** events drew **1,062** check-ins this year. The two fairs and the Winter market account for **49%** of attendance; monthly meetups ran every month except the August break.',
    }),
  },
  cycleWheel: {
    label: 'Cycle wheel',
    description: 'A year as a wheel: radial bars per month, coloured by season, the total in the middle.',
    node: cycleWheel({
      data: CHECKINS_BY_MONTH,
      summary:
        '**1,697** check-ins in 2026. Spring is the busiest season (**30%**); May peaks at **294** with the spring fair, and Aug is the quietest month at **43**. Seasons are northern-hemisphere meteorological.',
    }),
  },
  streamgraph: {
    label: 'Streamgraph',
    description: 'Series over time as flowing layers around a moving centre line.',
    node: streamgraph({
      data: POSTS_BY_TOPIC,
      order: ['Garden', 'Events', 'Repair café', 'Kids & families', 'Housing'],
      summary:
        'Garden is the biggest topic over the year (**25%** of posts), peaking in May. Events spike around the fairs and the December market. Housing grew from about **2** to **9** posts a week since the autumn rent review.',
    }),
  },
  slopeChart: {
    label: 'Slope chart',
    description: 'Two periods side by side, a line per item between them; the risers in the accent.',
    node: slopeChart({
      data: TOPIC_SHARE,
      summary:
        '**Housing** more than doubled its share (**4.9% → 10.8%**) and **Repair café** rose 4.4 points as the weekly sessions settled in. Most other topics lost a little ground; Garden fell most (−2.3 pts) but remains the largest.',
    }),
  },
  kpiTiles: {
    label: 'Targets',
    description: 'A tile per measure: its value and change, and a bullet against bands and a target.',
    node: kpiTiles({
      data: TARGETS,
      summary:
        '**1** of 4 targets met so far. Event attendance is already past target (**34** vs 30). First replies have slowed to **5.3 h**, above the 4 h goal; volunteer hours need **88** more in the last three weeks.',
    }),
  },
  waffle: {
    label: 'Waffle',
    description: 'A whole as a hundred squares, each group one block, with its share beside it.',
    node: waffleChart({
      data: HOW_FOUND,
      summary:
        'Word of mouth dominates: **38%** were invited by an existing member and another **24%** first came to an event, so **62%** arrived through someone they met. Only **10%** found the workspace through social media.',
    }),
  },
  treemap: {
    label: 'Treemap',
    description: 'A two-level whole as nested tiles: groups with a header, items sized by value.',
    node: treemapChart({
      data: POSTS_BY_TAG,
      groups: ['Projects', 'Events', 'Neighbourhood', 'Help'],
      summary:
        '**2,553** posts across 16 tags. Projects lead with **38%**; the Community garden alone is **16%** of everything. Housing is the biggest neighbourhood tag at **214** posts.',
    }),
  },
  beeswarm: {
    label: 'Beeswarm',
    description: 'Every value a dot, swarmed in a row per group without overlap, each group’s median marked.',
    node: beeswarm({
      data: ATTENDANCE,
      groups: ['Workshops', 'Meetups', 'Socials'],
      summary:
        'Socials draw the biggest and most variable crowds (median **54**, up to **212** at the Spring fair). Meetups are steady around **20**; workshops are small by design, median **15**, with the Seed swap the outlier at 61.',
    }),
  },
  collectionTree: {
    label: 'Collection tree',
    description: "A space's collections nested as a list, each with its share of the items and its count.",
    node: collectionTree({
      data: COLLECTIONS,
      branches: { space: 'text', garden: 'green', repair: 'teal', tools: 'orange', meet: 'blue', events: 'purple' },
      title: 'Collections',
      subtitle: '19 collections · 167 items',
      summary:
        'The **Garden** holds the most, 48 items across four collections; the Repair café follows with 38, most of them fix logs.',
    }),
  },
};
