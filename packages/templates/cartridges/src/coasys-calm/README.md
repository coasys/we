# coasys-calm

Mockups of a calmer Coasys as a WE cartridge: **one graph, everything on top of it.** One graph per
universe (the holarchy); each space holds its own canvas (the group's brain); calls, DNA, settings and a
selected card float over the canvas. One horizontal app bar, no sidebar.

The cartridge is exported twice from `../index.ts`: `coasysCalm` (light) and `coasysCalmDark` (dark,
id `coasys-calm-dark`). They share every screen; only the look differs.

## Files

| File              | Holds                                                                          |
| ----------------- | ------------------------------------------------------------------------------ |
| `index.ts`        | The two cartridges, the sample (space "October pilot", agents Ana, Josh, Nico) |
| `screens.ts`      | `calmSpace()`: the space template, one route per screen                        |
| `graphs.ts`       | The canvas from primitives: `brainGraph`, `holarchyGraph`, `orbOverlay`        |
| `orbs.ts`         | Orbs, striped ribbons, the app-bar orb                                         |
| `parts.ts`        | App bar, panel, sheet, card, field and the small parts inside them             |
| `data.ts`         | Sample content: cards, links, spaces, transcript, suggestions                  |
| `layout-brain.ts` | Run once to place the brain's cards from their links; writes `brain-layout.ts` |
| `brain-layout.ts` | Generated positions and sizes (do not edit)                                    |
| `themes.ts`       | `coasysGlowDark` (the shipping Glow), `coasysGlowLight`, the kind colours      |

Routes: `/mock/holarchy`, `/mock/opening`, `/mock/settings`, `/mock/new-space`, `/mock/empty-space`,
`/mock/dna`, `/mock/calls`, `/mock/in-call`, `/mock/brain`, `/mock/card-selected`.
`/mock/opening` is the exact midpoint of the zoom between `/mock/holarchy` and `/mock/brain`.

## Looks

- Dark is `glowTheme` from `../coasys/themes.ts`, imported as it is.
- Light, `coasys-glow-light`, is built from Glow's own overrides. Carried over unchanged: hues and
  saturations (accent 156/63), the 22px surface radius, pill controls, 14px inputs, flat shadows, strong
  glow, Bricolage Grotesque, the type roles (heading 300, control 600, badge 700, tracked uppercase
  overline), the outline button, tree rows and the tinted role families. Changed: polarity and lightness
  range, the neutral hue (165, Connect's cool grey-green), the roles for page, surfaces, borders, text and
  accent ink (Connect's light paper: page #f5faf8, surface #fff, text #131533, muted #50586b, line #cfe0d9,
  accent #4fd6a0, accent ink #0b7a4b), a darker palette, no page haze, and an overline in accent ink.

## Brain layout

Cards are placed from their links, not on a grid. WE's `forceLayout` runs inside GraphView, which bare mode
does not mount, so `layout-brain.ts` is a small deterministic force simulation (fixed starts, springs along
links, repulsion, a wider-than-tall pull, box collision by card size; 24 starts tried, the least tangled
kept). Topics are hubs and larger (more with more links), questions smaller, action items compact; items two
topics share are the bridges. Run `node layout-brain.ts` after changing `BRAIN` or `BRAIN_LINES`.

## Rendering

```sh
pnpm --silent --filter @we/template-cartridges fixture coasys-calm > calm.json
# extract templates[0], set schemaVersion to 1 (the CLI rejects 2), save as calm-template.json
node packages/cli/dist/we-render.js calm-template.json --fixture-file calm.json --bare \
  --route /mock/holarchy --viewport 1440x900 --scale 1 --wait 4000 -o mockups/light/01-holarchy.png
```

## Gaps

- **GraphView is a feature module** and `we-render --bare` mounts none, so the canvas is drawn from
  `we-shape` marks plus positioned boxes; nothing is live or draggable.
- **Bare mode does not apply a fixture's theme**, so the template's root node carries `theme`.
- **The zoom is two screens plus a midpoint**: no animation exists. `/mock/opening` is drawn by hand at
  t = 0.5: no blur is available, so the other spaces are scaled to 85% and faded to about half instead.
- Call tiles are initials tiles, not video.
- Sample data is static in `data.ts`; `sample.records` is empty.
- Positions in the brain are precomputed, not computed by a live layout.
