# Coasys calm

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys calm", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-calm.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-calm&app=coasys-calm--app`.

| File                     | What it is                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`               | The cartridge: Coasys's parts, the calm app, space template, settings page and themes                                       |
| `app.ts`                 | The app: the bar (logo, path with the space's orb, DNA, mounted views, Call, search, settings, account) and no other chrome |
| `home.ts`                | With no space open (or the logo pressed): the spaces as ringed orbs, "New space" and "Join with a link"                     |
| `settings.ts`            | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                           |
| `themes.ts`              | Glow, dark (the default), and Glow light                                                                                    |
| `parts.ts`               | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                             |
| `space/template.ts`      | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                        |
| `space/canvas.ts`        | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on a suggestion), kind chips and the tools |
| `space/call.ts`          | Calls: the Call button, the call panel (start, join, earlier calls), the call on the left, suggestions on the right         |
| `space/panels.ts`        | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot        |
| `space/views.ts`         | Views on the bar: the buttons and their menu, the mounted view (panel or page), the DNA panel's "Add to the bar", The bar   |
| `space/spaceSettings.ts` | The space's settings panel: its sections, and the row the holarchy fills                                                    |
| `coasysCalm.test.ts`     | Tests for the bar, settings, the canvas and the slots                                                                       |

## Views on the bar

The bar draws the space's `placedViews` (`<slot>|<view>`) as buttons after DNA. A press opens the view as a
panel on the left (`left=view`, `mount=<slot>|<view>`); the header's "Open as page" makes it cover the canvas
and "Back to a panel" undoes that. The choice is kept per person per view on this device (the persisted
local `coasys.calm.viewPages`). One `$viewSlot` serves both, so a view keeps its state across the switch.
The arrow beside a button is a menu: Move left, Move right, Remove from the bar (`core.placeView` with an
index, `core.removePlacedView`), for people who may change the space. The DNA panel's list of views and The
bar section of the settings both offer "Add to the bar".

A view's first-time hint is not wired: the options a `$viewSlot` lists do not carry `meta.contexts`, so the
bar cannot yet tell a view made for a panel from one made for a page.

## A space's settings

A press on the space's name or orb in the path opens a small menu: Space settings, Invite people, Leave.
Settings opens as a wide panel on the right over the canvas (`settings=<section>` in the address): About,
People, Rules, Calls, The bar, Inside, Leave or delete. The sections are WE's own space-settings parts
(`@we/template-shell/space-sections`), so a fix to one reaches every arrangement. The app draws the panel,
not the space's template, because those parts read `shell.spaces`, which only an app template reaches.
Inside is a placeholder row for the holarchy. WE has no setting for who may start a call, so Calls offers
only what exists (interpreting calls as they happen); a switch with nothing behind it is not added.

## Left for later steps

The DNA editor, the adoption rule and parent spaces (the first crumb is "Spaces") each go into one of
these slots.
