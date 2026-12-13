/**
 * The field guide's sections: what lives here, what has been seen, and where.
 *
 * Each reads the cartridge's own shapes — `Species`, `Sighting` — exactly as a built-in section
 * reads a core model, with a `$query` and an `include` for the places and photos they point at.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { emptyState } from '@we/template-kit';

import { ADD_LOCALS, addButton, addForm } from '../parts.ts';
import { GROUPS } from './model.ts';

const GROUP_ICON =
  "{ bird: 'bird', mammal: 'paw-print', insect: 'bug', plant: 'flower', fungus: 'tree', reptile: 'feather' }";
const page = { width: '100%', maxWidth: 'var(--we-layout-lg)', px: '600', py: '500', gap: '500' };

const filteredSpecies = "local.species.filter(s, local.group == '' || s.group == local.group)";

export const speciesView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-guide-species',
  meta: {
    name: 'Species',
    description: 'What the group records',
    icon: 'leaf',
    role: 'view',
    segment: 'species',
    requires: { catalogs: { core: '^1' }, contracts: { 'record-types': '^0.6' } },
  },
  type: 'Column',
  props: { width: '100%', ax: 'center' },
  $queries: {
    species: { entity: 'Species', include: { photo: true }, order: { commonName: 'asc' }, limit: 200 },
    sightings: { entity: 'Sighting', select: ['species'], limit: 1000 },
  },
  $localState: { group: { type: 'string', initial: '', syncParam: 'group' }, ...ADD_LOCALS },
  children: [
    {
      type: 'Column',
      props: page,
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center', ax: 'between', wrap: true },
          children: [
            {
              type: 'Row',
              props: { gap: '200', wrap: true, flex: '1', minWidth: '0' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: { $: "local.group == '' ? 'soft' : 'ghost'" },
                    size: 'sm',
                    onClick: { $setLocal: 'group', value: '' },
                  },
                  children: ['All'],
                },
                {
                  type: '$each',
                  props: { items: [...GROUPS], as: 'g' },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        variant: { $: "local.group == g ? 'soft' : 'ghost'" },
                        size: 'sm',
                        onClick: { $setLocal: 'group', value: { $: 'g' } },
                      },
                      children: [
                        { type: 'we-icon', props: { name: { $: `${GROUP_ICON}[g]` } } },
                        { type: 'we-text', props: { textTransform: 'capitalize' }, children: [{ $: 'g' }] },
                      ],
                    },
                  ],
                },
              ],
            },
            addButton('Add a species', 'Species', 'plus'),
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `answered(local.speciesStatus) && !count(${filteredSpecies})` },
            then: emptyState({
              icon: 'leaf',
              label: 'species',
              message: {
                $: "local.group ? `No ${local.group} species yet — add the first one.` : 'No species yet — add the first one.'",
              },
            }),
          },
        },
        {
          type: 'Grid',
          props: { minChildWidth: '220px', gap: '400', width: '100%' },
          children: [
            {
              type: '$each',
              props: { items: { $: filteredSpecies }, as: 'sp' },
              children: [
                {
                  type: 'Column',
                  props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
                  children: [
                    {
                      type: 'we-image',
                      props: {
                        src: { $: 'sp.photo.src' },
                        alt: { $: 'sp.commonName' },
                        fit: 'cover',
                        height: '140px',
                        width: '100%',
                      },
                    },
                    {
                      type: 'Column',
                      props: { p: '400', gap: '200' },
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'heading-sm', tag: 'h3' },
                          children: [{ $: 'sp.commonName' }],
                        },
                        {
                          type: 'we-text',
                          props: { italic: true, color: 'text-muted' },
                          children: [{ $: 'sp.scientificName' }],
                        },
                        {
                          type: 'Row',
                          props: { gap: '200', ay: 'center', wrap: true },
                          children: [
                            { type: 'we-badge', props: { size: 'sm' }, children: [{ $: 'sp.group' }] },
                            {
                              type: 'we-badge',
                              props: {
                                size: 'sm',
                                tone: {
                                  $: "sp.status == 'rare' || sp.status == 'protected' ? 'warning' : ''",
                                },
                              },
                              children: [{ $: 'sp.status' }],
                            },
                          ],
                        },
                        {
                          type: 'we-text',
                          props: { variant: 'footnote', color: 'text-muted' },
                          children: [
                            {
                              $: "`${count(local.sightings.filter(x, x.species == sp.id))} ${plural(count(local.sightings.filter(x, x.species == sp.id)), 'sighting', 'sightings')}`",
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    addForm,
  ],
};

export const sightingsView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-guide-sightings',
  meta: {
    name: 'Sightings',
    description: 'What has been seen, newest first',
    icon: 'binoculars',
    role: 'view',
    segment: 'sightings',
    requires: { catalogs: { core: '^1' }, contracts: { 'record-types': '^0.6' } },
  },
  type: 'Column',
  props: { width: '100%', ax: 'center' },
  $queries: {
    sightings: { entity: 'Sighting', include: { species: true, place: true }, order: { seenAt: 'desc' }, limit: 200 },
  },
  $localState: ADD_LOCALS,
  children: [
    {
      type: 'Column',
      props: { ...page, maxWidth: 'var(--we-layout-md)', gap: '300' },
      children: [
        {
          type: 'Row',
          props: { ax: 'end' },
          children: [addButton('Log a sighting', 'Sighting', 'binoculars')],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'answered(local.sightingsStatus) && !count(local.sightings)' },
            then: emptyState({
              icon: 'binoculars',
              label: 'sightings',
              message: 'No sightings yet — log the first one.',
            }),
          },
        },
        {
          type: '$each',
          props: { items: { $: 'local.sightings' }, as: 's' },
          children: [
            {
              type: 'Row',
              props: { bg: 'surface', r: 'surface', border: '1px solid border', p: '400', gap: '400', ay: 'start' },
              children: [
                {
                  type: 'Column',
                  props: { width: '56px', minWidth: '56px', ax: 'center', gap: '100' },
                  children: [
                    { type: 'we-text', props: { variant: 'heading-md' }, children: [{ $: 's.count' }] },
                    { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['seen'] },
                  ],
                },
                {
                  type: 'Column',
                  props: { flex: '1', minWidth: '0', gap: '200' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: '300', ay: 'center', wrap: true },
                      children: [
                        {
                          type: 'we-text',
                          props: { fontWeight: 'semibold' },
                          children: [{ $: 's.species.commonName' }],
                        },
                        {
                          type: 'we-badge',
                          props: {
                            size: 'sm',
                            tone: {
                              $: "s.certainty == 'certain' ? 'success' : s.certainty == 'likely' ? '' : 'warning'",
                            },
                          },
                          children: [{ $: 's.certainty' }],
                        },
                      ],
                    },
                    {
                      type: 'Row',
                      props: { gap: '200', ay: 'center' },
                      children: [
                        { type: 'we-icon', props: { name: 'map-pin', color: 'text-muted' } },
                        { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: 's.place.name' }] },
                      ],
                    },
                    { type: 'we-text', children: [{ $: 's.notes' }] },
                    {
                      type: '$agent',
                      props: { did: { $: 's.author' }, as: 'by' },
                      children: [
                        {
                          type: 'Row',
                          props: { gap: '200', ay: 'center' },
                          children: [
                            {
                              type: 'we-avatar',
                              props: { size: 'xs', image: { $: 'by.avatar' }, hash: { $: 'by.did' } },
                            },
                            { type: 'we-text', props: { variant: 'footnote' }, children: [{ $: 'by.name' }] },
                            {
                              type: 'we-timestamp',
                              props: { value: { $: 's.seenAt' }, relative: true, color: 'text-muted' },
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    addForm,
  ],
};

export const mapView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-guide-map',
  meta: {
    name: 'Map',
    description: 'Where things have been seen',
    icon: 'map-trifold',
    role: 'view',
    segment: 'map',
    requires: { catalogs: { core: '^1' }, contracts: { 'record-types': '^0.6' } },
    keepAlive: true,
  },
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $queries: {
    sightings: { entity: 'Sighting', include: { species: true, place: true }, limit: 500 },
  },
  $localState: ADD_LOCALS,
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', ax: 'between', px: '400', py: '300', wrap: true },
      children: [
        {
          type: 'we-text',
          props: { color: 'text-muted', flex: '1', minWidth: '0' },
          children: [
            {
              $: "!answered(local.sightingsStatus) ? '' : count(local.sightings) ? `${count(local.sightings)} ${plural(count(local.sightings), 'sighting', 'sightings')}` : 'No sightings yet — log the first one to see it here.'",
            },
          ],
        },
        addButton('Log a sighting', 'Sighting', 'binoculars'),
      ],
    },
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0' },
      children: [
        {
          type: 'CesiumGlobe',
          props: {
            backgroundLayers: [{ factory: 'proceduralStarsLayer', options: { count: 1500 } }],
            planetLayers: [
              {
                factory: 'pointLocationsLayer',
                id: 'sightings',
                options: {
                  locations: {
                    $: 'local.sightings.map(s, { id: s.id, name: s.title, latitude: s.place.latitude, longitude: s.place.longitude })',
                  },
                  markerSize: 18,
                  defaultColor: '#2f9e6b',
                },
              },
              { factory: 'countryOutlinesLayer', options: { color: '#ffffff', opacity: 0.4, width: 1 } },
            ],
          },
        },
      ],
    },
    addForm,
  ],
};
