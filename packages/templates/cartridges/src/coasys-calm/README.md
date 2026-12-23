# Coasys calm

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys calm", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-calm.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-calm&app=coasys-calm--app`.

| File                 | What it is                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`           | The cartridge: Coasys's parts, the calm app, space template, settings page and themes                                                               |
| `app.ts`             | The app: the bar (logo, path with the space's orb, DNA, search, settings, account) and no other chrome                                              |
| `home.ts`            | With no space open (or the logo pressed): the spaces as ringed orbs, "New space" and "Join with a link"                                             |
| `settings.ts`        | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                                                   |
| `themes.ts`          | Glow, dark (the default), and Glow light                                                                                                            |
| `parts.ts`           | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                                                     |
| `space/template.ts`  | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                                                |
| `space/canvas.ts`    | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on a suggestion), kind chips and the tools                         |
| `space/panels.ts`    | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot                                |
| `space/dna.ts`       | The DNA panel body: the space’s kinds, and one kind’s editor (name, icon, colour, what it is, fields, flow, and what a call does with one it finds) |
| `coasysCalm.test.ts` | Tests for the bar, settings, the canvas and the slots                                                                                               |

## Left for later steps

Calls, views on the bar, the space's own settings and parent
spaces (the first crumb is "Spaces") each go into one of these slots.
