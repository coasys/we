/**
 * What Field Notes is about: dispatches (articles and features) filed under a discipline by a
 * contributor, the chapters a feature is told in, and the issue that arranges them on the front page.
 *
 * Five shapes a community could make in the model wizard. The front page is not a feed: an `Issue`
 * names which dispatch sits in which slot (`cover`, `portrait`, `signal`…), so the editors arrange an
 * edition the way a printed one is laid out, and only two blocks ("Recent soundings", "On the radar")
 * are worked out from every dispatch.
 *
 * The plates are drawn by the design's own generator (contour sheets, field patchworks, horizons, sea
 * charts) and carried here as small JPEGs, standing in for photographs.
 */
import { readFileSync } from 'node:fs';

import type { FixtureAgent, FixtureRecord } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';

const plate = (name: string) =>
  `data:image/jpeg;base64,${readFileSync(new URL(`./assets/plates/${name}.jpg`, import.meta.url)).toString('base64')}`;

/** A recording, carried the same way: a short MP3 made for the example, standing in for a field tape. */
const recording = (name: string) =>
  `data:audio/mpeg;base64,${readFileSync(new URL(`./assets/recordings/${name}.mp3`, import.meta.url)).toString('base64')}`;

export const GLYPHS = ['square', 'bars', 'triangle', 'outline', 'diamond', 'circle'] as const;

export const disciplineShape = shape('Discipline', {
  icon: 'shapes',
  description: 'A line of work the journal files under, with the mark it is printed with.',
  hint: 'A category of dispatch, by name, with a small printed mark and an optional spot colour.',
  title: 'name',
  properties: {
    name: { type: 'string', required: true, identity: true },
    glyph: { type: 'string', options: [...GLYPHS], default: 'square' },
    // A palette tone (`blue`, `teal`…) the mark lights up in, or none.
    spot: { type: 'string' },
    position: { type: 'number', default: 0 },
  },
});

export const contributorShape = shape('Contributor', {
  icon: 'pen-nib',
  description: 'Somebody in the collective who files dispatches.',
  title: 'name',
  summary: 'role',
  properties: {
    name: { type: 'string', required: true, identity: true },
    role: { type: 'string' },
    home: { type: 'string' },
    bio: { type: 'string', control: 'textarea' },
  },
});

export const chapterShape = shape('Chapter', {
  icon: 'paragraph',
  description: 'One chapter of a feature: a heading, its paragraphs, and the plate beside it.',
  title: 'heading',
  properties: {
    heading: { type: 'string', required: true },
    // The paragraphs, in order.
    paragraphs: { type: 'json' },
    position: { type: 'number', default: 0 },
    caption: { type: 'string' },
  },
  relations: { figure: { target: 'ImageBlock', cardinality: 'one' } },
});

export const articleShape = shape('Dispatch', {
  icon: 'newspaper',
  description: 'An article or a feature: what somebody went out and measured, and what they found.',
  hint: 'A piece of writing about a place or a method, filed under one discipline by one contributor.',
  title: 'title',
  summary: 'dek',
  properties: {
    title: { type: 'string', required: true },
    kind: { type: 'string', options: ['article', 'feature'], default: 'article' },
    // How a feature's reader is laid out.
    layout: { type: 'string', options: ['plates', 'spatial', 'listening'], default: 'plates' },
    dek: { type: 'string' },
    excerpt: { type: 'string', control: 'textarea' },
    date: { type: 'datetime', required: true, control: 'date' },
    tags: { type: 'json' },
    caption: { type: 'string' },
  },
  relations: {
    discipline: { target: 'Discipline', cardinality: 'one' },
    author: { target: 'Contributor', cardinality: 'one' },
    plate: { target: 'ImageBlock', cardinality: 'one' },
    chapters: { target: 'Chapter', cardinality: 'many' },
    // The recordings a listening piece carries, played in the reader.
    recordings: { target: 'AudioBlock', cardinality: 'many' },
  },
});

export const pitchShape = shape('Pitch', {
  icon: 'paper-plane-right',
  description: 'An idea for a dispatch, sent to the editors from the submission form on the front page.',
  hint: 'Who is pitching, how to reach them, and the place or field note they want to write about.',
  title: 'note',
  summary: 'name',
  properties: {
    name: { type: 'string' },
    email: { type: 'string' },
    note: { type: 'string', required: true, control: 'textarea' },
  },
});

export const issueShape = shape('Issue', {
  icon: 'book-open',
  description: 'An edition: its framing copy, and which dispatch sits in each slot of the front page.',
  title: 'tagline',
  properties: {
    number: { type: 'string', required: true, identity: true },
    month: { type: 'string' },
    year: { type: 'string' },
    tagline: { type: 'string' },
    weekStart: { type: 'datetime', control: 'date' },
    weekEnd: { type: 'datetime', control: 'date' },
  },
  relations: {
    cover: { target: 'Dispatch', cardinality: 'one' },
    portrait: { target: 'Dispatch', cardinality: 'one' },
    signal: { target: 'Dispatch', cardinality: 'one' },
    spatial: { target: 'Dispatch', cardinality: 'one' },
    chroma: { target: 'Dispatch', cardinality: 'one' },
    survey: { target: 'Dispatch', cardinality: 'one' },
    essay: { target: 'Dispatch', cardinality: 'one' },
    cabin: { target: 'Dispatch', cardinality: 'one' },
    deskLead: { target: 'Dispatch', cardinality: 'one' },
    week: { target: 'Dispatch', cardinality: 'many' },
    desk: { target: 'Dispatch', cardinality: 'many' },
    features: { target: 'Dispatch', cardinality: 'many' },
    // The print on the map table.
    boardPlate: { target: 'ImageBlock', cardinality: 'one' },
  },
});

export const shapes = [disciplineShape, contributorShape, chapterShape, articleShape, issueShape, pitchShape];

export const agents: FixtureAgent[] = [
  { did: 'did:fn:ines', firstName: 'Ines', lastName: 'Abara', handle: 'ines', bio: 'Keeps the tide books.' },
];

/* ---------- content, from the design's own sample data ---------- */

const disciplines: Array<[name: string, glyph: (typeof GLYPHS)[number], spot: string]> = [
  ['Archive', 'square', ''],
  ['Instruments', 'bars', 'lime'],
  ['Practice', 'square', ''],
  ['Routes', 'triangle', 'teal'],
  ['Settlement', 'outline', 'purple'],
  ['Terrain', 'diamond', 'red'],
  ['Water', 'circle', 'blue'],
];

const contributors: Array<[id: string, name: string, role: string, home: string]> = [
  ['ines', 'Ines Abara', 'Editor, tides & estuaries', 'Wash, Lincolnshire'],
  ['tobin', 'Tobin Hale', 'Instruments desk', 'Sheffield'],
  ['maud', 'Maud Okonkwo', 'Settlements & streets', 'Leeds'],
  ['ruth', 'Ruth Calloway', 'Routes & rights of way', 'Hay-on-Wye'],
  ['per', 'Per Lindqvist', 'Sound & field recording', 'Glasgow'],
  ['anwen', 'Anwen Price', 'Terrain & geology', 'Blaenau Ffestiniog'],
  ['samir', 'Samir Haddad', 'Archive & letters', 'Bristol'],
  ['jo', 'Jo Merriweather', 'Guest writer', 'Isle of Bute'],
];

interface Chapter {
  heading: string;
  paragraphs: string[];
  figure?: string;
  caption?: string;
}

interface Dispatch {
  id: string;
  kind: 'article' | 'feature';
  layout?: 'plates' | 'spatial' | 'listening';
  discipline: string;
  title: string;
  dek: string;
  excerpt: string;
  author: string;
  date: string;
  tags: string[];
  plate: string;
  caption?: string;
  recordings?: Array<{ title: string; file: string; duration: number }>;
  chapters?: Chapter[];
}

const dispatches: Dispatch[] = [
  {
    id: 'salt-marsh-low-water',
    kind: 'feature',
    layout: 'plates',
    discipline: 'Water',
    title: 'Walking the salt marsh at low water',
    dek: 'Two hours, one tape, and a creek system that redraws itself every spring tide.',
    excerpt:
      'The marsh at Freiston is mapped twice a year by people who know it will be wrong by the next big tide. That is the point: the survey is a record of a moment, and the creeks are the clock.',
    author: 'ines',
    date: '2026-12-09',
    tags: ['Tides', 'Estuary', 'Plane table'],
    plate: 'sheet-11',
    caption: 'Contact sheet, Freiston Shore',
    chapters: [
      {
        heading: 'Out past the sea wall',
        paragraphs: [
          'We start where the grass gives up. Beyond the last fence the ground is a lattice of creeks, each one a little deeper than you think, each one draining towards a sea that is two kilometres away and coming back.',
          'The method is old: a plane table, an alidade, and someone holding a staff in a place they would rather not stand. We fix the creek mouths first, then walk the banks and sketch, correcting the sketch against the fixes.',
        ],
        figure: 'chart-12',
        caption: 'Creek chart, spring survey',
      },
      {
        heading: 'What moves and what stays',
        paragraphs: [
          'Comparing this spring’s sheet with last autumn’s, the main channel has shifted eleven metres east. The samphire beds have not moved at all. The marsh keeps its plants and loses its paths.',
          'There is a temptation to call the older sheet wrong. It is not wrong; it is earlier. We file both, and the drawer gets heavier.',
        ],
        figure: 'horizon-13',
        caption: 'Low water, 07:42',
      },
    ],
  },
  {
    id: 'surveyor-paces-hedges',
    kind: 'feature',
    layout: 'spatial',
    discipline: 'Practice',
    title: 'This surveyor only draws what he can pace out',
    dek: 'Field book, no satellite',
    excerpt:
      'Hal Morrow has never used GPS. His maps of the Clun valley are drawn from paces, bearings and the occasional argument with a farmer, and they are more useful than anything on a phone.',
    author: 'ruth',
    date: '2026-12-10',
    tags: ['Pacing', 'Field book', 'Clun'],
    plate: 'horizon-21',
    caption: 'Hal Morrow above Clun',
    chapters: [
      {
        heading: 'Two paces to the yard',
        paragraphs: [
          'Hal’s pace is 0.81 metres on the flat and shortens predictably uphill; he has a table for it, pencilled inside the cover of every field book since 1994.',
          'He will not draw what he has not walked. Where a field is fenced off, the sheet goes blank and a note says why.',
        ],
        figure: 'topo-22',
        caption: 'Sheet 4, paced contours',
      },
    ],
  },
  {
    id: 'weirs-by-ear',
    kind: 'feature',
    layout: 'listening',
    discipline: 'Water',
    title: 'Recordists map a river by the sound of its weirs',
    dek: 'Eleven weirs, eleven pitches, one long walk down the Calder.',
    excerpt:
      'Every weir has a note. Walk the Calder from source to confluence with a recorder and the river becomes a score: the drop, the pool, the long hiss of the race.',
    author: 'per',
    date: '2026-12-08',
    tags: ['Field recording', 'Calder', 'Weirs'],
    plate: 'night-31',
    caption: 'Brearley, 23:10',
    recordings: [
      { title: 'Calder weirs, source to confluence (excerpt)', file: 'calder-weirs', duration: 16 },
      { title: 'Brearley weir at night', file: 'brearley-night', duration: 12 },
    ],
    chapters: [
      {
        heading: 'Tuning the river',
        paragraphs: [
          'We stood at each weir for exactly four minutes, recorder at knee height, and noted the dominant pitch. The upper weirs sing; the lower ones roar.',
          'Laid on a map, the pitches fall as the river widens. It is not a surprise, but it is a pleasure to hear the map before you see it.',
        ],
        figure: 'horizon-32',
        caption: 'Weir no. 6',
      },
    ],
  },
  {
    id: 'terraces-ashby-cross',
    kind: 'feature',
    layout: 'spatial',
    discipline: 'Settlement',
    title: 'Before the bypass: measuring the terraces at Ashby Cross',
    dek: 'Forty-two houses, measured door to door before the road comes through.',
    excerpt:
      'The bypass will take the end of Mill Row and the whole of Spring Terrace. Before it does, a team of six measured every frontage, step and boot scraper.',
    author: 'maud',
    date: '2026-11-27',
    tags: ['Terraces', 'Measured drawing', 'Demolition'],
    plate: 'aerial-41',
    caption: 'Spring Terrace from the chapel tower',
    chapters: [
      {
        heading: 'Door to door',
        paragraphs: [
          'Every house was measured twice by different pairs. Where the two disagreed by more than a centimetre we went back with a third.',
          'The drawings go to the local archive, and a set goes to each household. Most of them framed it.',
        ],
        figure: 'chart-42',
        caption: 'Elevation, nos. 1–14',
      },
    ],
  },
  {
    id: 'scrap-theodolite',
    kind: 'article',
    discipline: 'Instruments',
    title: 'A theodolite printed from scrap, accurate to a minute of arc',
    dek: 'Bike parts, a lens from a car boot sale and a lot of patience.',
    excerpt:
      'Tobin’s scrap theodolite reads to one minute of arc on a good day. On a bad day it reads to the nearest pub, which is also useful information.',
    author: 'tobin',
    date: '2026-12-10',
    tags: ['Instruments', 'Making', 'Optics'],
    plate: 'specimen-51',
    caption: 'The scrap theodolite',
  },
  {
    id: 'drawer-unfinished-sheets',
    kind: 'feature',
    layout: 'plates',
    discipline: 'Archive',
    title: 'The drawer of unfinished sheets',
    dek: 'Maps nobody completed, and why we keep them.',
    excerpt:
      'In the bottom drawer of the plan chest are fifty-three maps that stop halfway. Some ran out of daylight, some out of patience, one out of country.',
    author: 'samir',
    date: '2026-12-07',
    tags: ['Archive', 'Plan chest', 'Incomplete'],
    plate: 'chart-61',
    caption: 'Sheet 17, abandoned 1988',
    chapters: [
      {
        heading: 'Where the line stops',
        paragraphs: [
          'An unfinished map tells you where someone stood last. The final pencil line is a footprint.',
          'We have started a register of last lines: date, place, and the reason given, if one was.',
        ],
        figure: 'topo-62',
        caption: 'Sheet 31',
      },
    ],
  },
  {
    id: 'hill-from-inside',
    kind: 'feature',
    layout: 'plates',
    discipline: 'Terrain',
    title: 'What a hill looks like from the inside',
    dek: 'A quarry face is a cross-section nobody drew on purpose.',
    excerpt:
      'Stand at the foot of a working quarry and you are looking at a geological map turned on its edge. We drew one face, bed by bed, over a winter.',
    author: 'anwen',
    date: '2026-12-06',
    tags: ['Quarry', 'Section', 'Geology'],
    plate: 'topo-71',
    caption: 'Penrhyn east face',
    chapters: [
      {
        heading: 'Bed by bed',
        paragraphs: [
          'Each bed got a colour, a thickness and a hand sample. Some beds were three centimetres thick and some were three metres; the drawing does not care.',
          'By March the drawing was four metres long and pinned along the bothy wall.',
        ],
        figure: 'horizon-72',
        caption: 'Galleries in mist',
      },
    ],
  },
  {
    id: 'bothy-rebuilt-from-survey',
    kind: 'feature',
    layout: 'spatial',
    discipline: 'Settlement',
    title: 'A bothy rebuilt from its own survey',
    dek: 'The 1952 measured drawing was all that survived the fire.',
    excerpt:
      'When the bothy at Corrour Burn burned, the only record of its shape was a measured drawing made by a student in 1952. The rebuild followed it to the inch.',
    author: 'jo',
    date: '2026-11-17',
    tags: ['Bothy', 'Rebuild', 'Measured drawing'],
    plate: 'horizon-81',
    caption: 'Corrour Burn, rebuilt',
    chapters: [
      {
        heading: 'To the inch',
        paragraphs: [
          'The builders worked from a photocopy of a photocopy. Where the line was unclear, they asked the student, who is now ninety-one and remembered.',
        ],
        figure: 'chart-82',
        caption: 'The 1952 drawing',
      },
    ],
  },
  {
    id: 'drove-roads-hawthorn',
    kind: 'article',
    discipline: 'Routes',
    title: 'Mapping the old drove roads by their hawthorns',
    dek: 'Count the species in thirty yards of hedge and you can date the road.',
    excerpt:
      'A drove road is wider than a lane and older than the fields it runs between. The hedges give it away: more species, more centuries.',
    author: 'ruth',
    date: '2026-12-11',
    tags: ['Hedges', 'Drove roads'],
    plate: 'aerial-91',
  },
  {
    id: 'canal-benches-indexed',
    kind: 'article',
    discipline: 'Settlement',
    title: 'Every bench on the canal, indexed',
    dek: 'Two hundred and six benches, forty-one dedications, one sofa.',
    excerpt:
      'The Rochdale canal has two hundred and six benches between Sowerby Bridge and Littleborough. We sat on all of them and wrote down what they faced.',
    author: 'maud',
    date: '2026-12-11',
    tags: ['Benches', 'Canal'],
    plate: 'horizon-101',
  },
  {
    id: 'counting-lighthouses',
    kind: 'article',
    discipline: 'Water',
    title: 'The night we counted the lighthouses',
    dek: 'From one headland, on one clear night: nine.',
    excerpt:
      'From Strumble Head on a clear January night you can count nine lights. We timed every one of them against the almanac.',
    author: 'ines',
    date: '2026-12-10',
    tags: ['Lighthouses', 'Night'],
    plate: 'night-111',
  },
  {
    id: 'drystone-gaps',
    kind: 'article',
    discipline: 'Terrain',
    title: 'A field guide to drystone gaps',
    dek: 'Sheep creeps, water smoots and the hole nobody can explain.',
    excerpt:
      'A gap in a drystone wall is rarely an accident. Most are for sheep, some for water, and one on Malham Moor is for reasons nobody alive remembers.',
    author: 'anwen',
    date: '2026-12-09',
    tags: ['Walls', 'Pennines'],
    plate: 'horizon-121',
  },
  {
    id: 'tide-tables-poetry',
    kind: 'article',
    discipline: 'Archive',
    title: 'Tide tables as a form of poetry',
    dek: 'Read aloud, a month of tides has a metre.',
    excerpt:
      'High water 04:12, 5.9 metres. Low water 10:31, 0.8. Read a month of these aloud and the numbers start to scan.',
    author: 'samir',
    date: '2026-12-09',
    tags: ['Tides', 'Reading'],
    plate: 'chart-131',
  },
  {
    id: 'beating-the-bounds',
    kind: 'article',
    discipline: 'Routes',
    title: 'The parish beats its bounds, 2026',
    dek: 'Willow wands, boundary stones and a stile nobody had crossed since 1962.',
    excerpt:
      'Once a year the parish walks its own edge, striking each boundary stone with a willow wand. This year the walk found a stone that was not on any map.',
    author: 'ruth',
    date: '2026-12-08',
    tags: ['Boundaries', 'Parish'],
    plate: 'topo-141',
  },
];

const img = (name: string) => `fn-img-${name}`;
const rec = (id: string) => `fn-${id}`;

/** Every plate a record points at, once. */
const plates = [
  ...new Set([
    ...dispatches.map((d) => d.plate),
    ...dispatches.flatMap((d) => (d.chapters ?? []).map((c) => c.figure).filter((f): f is string => !!f)),
  ]),
];

export const records: FixtureRecord[] = [
  ...disciplines.map(([name, glyph, spot], position) => ({
    entity: 'Discipline',
    id: `fn-discipline-${name.toLowerCase()}`,
    fields: { name, glyph, ...(spot ? { spot } : {}), position },
  })),
  ...contributors.map(([id, name, role, home]) => ({
    entity: 'Contributor',
    id: `fn-contributor-${id}`,
    fields: { name, role, home },
  })),
  ...plates.map((name) => ({ entity: 'ImageBlock', id: img(name), fields: { src: plate(name), altText: '' } })),
  ...dispatches.flatMap((d) =>
    (d.recordings ?? []).map((r) => ({
      entity: 'AudioBlock',
      id: `fn-audio-${r.file}`,
      fields: { title: r.title, audioUrl: recording(r.file), duration: r.duration },
    })),
  ),
  ...dispatches.flatMap((d) =>
    (d.chapters ?? []).map((c, position) => ({
      entity: 'Chapter',
      id: `${rec(d.id)}-chapter-${position + 1}`,
      fields: { heading: c.heading, paragraphs: c.paragraphs, position, ...(c.caption ? { caption: c.caption } : {}) },
      ...(c.figure ? { relations: { figure: img(c.figure) } } : {}),
    })),
  ),
  ...dispatches.map((d, i) => ({
    entity: 'Dispatch',
    id: rec(d.id),
    fields: {
      title: d.title,
      kind: d.kind,
      layout: d.layout ?? 'plates',
      dek: d.dek,
      excerpt: d.excerpt,
      date: d.date,
      tags: d.tags,
      ...(d.caption ? { caption: d.caption } : {}),
    },
    relations: {
      discipline: `fn-discipline-${d.discipline.toLowerCase()}`,
      author: `fn-contributor-${d.author}`,
      plate: img(d.plate),
      ...(d.chapters?.length ? { chapters: d.chapters.map((_, i) => `${rec(d.id)}-chapter-${i + 1}`) } : {}),
      ...(d.recordings?.length ? { recordings: d.recordings.map((r) => `fn-audio-${r.file}`) } : {}),
    },
    author: 'did:fn:ines',
    // Same-day dispatches keep the order they are listed in, newest first.
    createdAt: `${d.date}T12:${String(59 - i).padStart(2, '0')}`,
  })),
  {
    entity: 'Issue',
    id: 'fn-issue-053',
    fields: {
      number: '053',
      month: 'Dec',
      year: '2026',
      tagline: 'Unmapped ground & field obsessive',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
    },
    relations: {
      cover: rec('salt-marsh-low-water'),
      portrait: rec('surveyor-paces-hedges'),
      signal: rec('weirs-by-ear'),
      spatial: rec('terraces-ashby-cross'),
      chroma: rec('scrap-theodolite'),
      survey: rec('drawer-unfinished-sheets'),
      essay: rec('hill-from-inside'),
      cabin: rec('bothy-rebuilt-from-survey'),
      deskLead: rec('hill-from-inside'),
      week: ['drove-roads-hawthorn', 'counting-lighthouses', 'surveyor-paces-hedges', 'weirs-by-ear'].map(rec),
      desk: ['canal-benches-indexed', 'scrap-theodolite', 'drystone-gaps', 'tide-tables-poetry'].map(rec),
      features: [
        'salt-marsh-low-water',
        'surveyor-paces-hedges',
        'weirs-by-ear',
        'terraces-ashby-cross',
        'drawer-unfinished-sheets',
      ].map(rec),
      boardPlate: img('chart-12'),
    },
    createdAt: '2026-12-01T09:00',
  },
];

/** A few rows for a part's sample: a dispatch as the front page reads it, its plate only when asked. */
export function sampleDispatch(id: string, withPlate = false): Record<string, unknown> {
  const d = dispatches.find((x) => x.id === id)!;
  return {
    id: rec(d.id),
    title: d.title,
    kind: d.kind,
    dek: d.dek,
    excerpt: d.excerpt,
    date: d.date,
    tags: d.tags,
    discipline: {
      id: `fn-discipline-${d.discipline.toLowerCase()}`,
      name: d.discipline,
      glyph: disciplines.find(([n]) => n === d.discipline)![1],
    },
    author: { id: `fn-contributor-${d.author}`, name: contributors.find(([c]) => c === d.author)![1] },
    ...(withPlate ? { plate: { id: img(d.plate), src: plate(d.plate) } } : {}),
  };
}

export const QR = `data:image/png;base64,${readFileSync(new URL('./assets/index-code.png', import.meta.url)).toString('base64')}`;
