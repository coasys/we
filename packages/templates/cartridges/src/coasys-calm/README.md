# Coasys calm

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys calm", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-calm.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-calm&app=coasys-calm--app`.

| File                 | What it is                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`           | The cartridge: Coasys's parts, the calm app, space template, settings page and themes                                       |
| `app.ts`             | The app: the bar (logo, path with the space's orb, DNA, search, settings, account) and no other chrome                      |
| `home.ts`            | The holarchy, with no space open or the logo pressed: ringed orbs, striped ribbons for "inside", the lit orb, the zoom      |
| `newSpace.ts`        | The "+ new or join" sheet, the cartridge's `createSpace`: two cards, Start a space and Join a space                         |
| `settings.ts`        | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                           |
| `themes.ts`          | Glow, dark (the default), and Glow light                                                                                    |
| `parts.ts`           | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                             |
| `space/template.ts`  | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                        |
| `space/canvas.ts`    | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on a suggestion), kind chips and the tools |
| `space/panels.ts`    | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot        |
| `coasysCalm.test.ts` | Tests for the bar, settings, the canvas and the slots                                                                       |

## Left for later steps

Calls, views on the bar, the DNA editor, the adoption rule and the space's own settings each go into
one of these slots.

## The holarchy

Spaces inside spaces, with no root and no tiers. A space is inside another when the parent's dataset
holds a `Space` record for it (`putInside` in `packages/app-shell/src/shared/holarchy.ts`, which is
`syncSpaceToParent` with that parent's dataset instead of the global one; the global copy stays). A space may be inside any number of others. The
picture is `shell.holarchy`: `spaces` (each with `id`, `x`, `y`, `r`, `insideOf`, `inside`), `lines`
(the ribbons' paths), `current` (the row id of the space on screen) and `entering` (the space being
zoomed into). Where the orbs sit is a force layout the host works out, the same every time.

- The logo, and the path's first crumb, show the holarchy over the space on screen. Pressing an orb
  lights it, with an "Open" pill and "Spaces inside: N"; pressing it again, or "Open", is
  `shell.enterSpace`: the picture grows from that orb for `ZOOM_MS` (650 ms) while the others fade,
  then the address changes. The path gains a crumb for the space the one on screen is inside.
- "+ new or join" opens `newSpace.ts`. Start uses `weApp.spaces.createSpace`, then
  `weApp.spaces.putSpaceInside` when the person is in a space and leaves "Inside" on. Join uses
  `navigation.joinSpace`.

### For the space settings' "Inside" section

What the section reads and does, all by the row id a space has in `shell.spaces` (`shell.holarchy.current`
is the one on screen; `spaceSettings.currentSpace.id` is the Space _record's_ id, not this):

| Need                        | Member                                                                          |
| --------------------------- | ------------------------------------------------------------------------------- |
| Spaces inside this one      | `spaceStore.spacesInside(id)` or `find(shell.holarchy.spaces, {id}).inside`     |
| Spaces this one is inside   | `spaceStore.spacesInsideOf(id)` or `find(shell.holarchy.spaces, {id}).insideOf` |
| Put a space inside another  | `weApp.spaces.putSpaceInside(childId, parentId)`; refuses a loop and a repeat   |
| Take a space out of another | `weApp.spaces.takeSpaceOut(childId, parentId)`                                  |

The names of the rows come from `find(shell.spaces, { id: x }).name`.

### What it does not do yet

- The orbs show the space's avatar, not a small canvas preview, member faces or a live-call dot:
  nothing gives the holarchy another space's canvas, members or calls without opening it.
- The zoom ends in a cut: the orb is drawn at the stage's size, not the canvas's, and the canvas is
  mounted by the route change that follows. The logo's way back is a plain show, not the zoom reversed.
- "Scan a code" is not offered: no host reads one. Paste the link.
- A space is in the picture once the person holds its dataset and its Space record. A space known
  only as a joinable neighbourhood is not drawn.
