# Coasys calm

The Coasys app with one bar across the top and a space drawn as its canvas, with panels over it. It
is built beside `coasys` and `coasys-next` (`seeds/coasys.seed.json`), chosen in the app picker as
"Coasys calm", and changes neither. Its brand, sign-in, first run, base screens, conversation DNA and
record types are `coasys`'s, imported rather than copied, so a space set up by any of them holds one
`ActionItem`. The bundle is `bundles/coasys-calm.bundle.json`, a build output.

Open it in the preview with `?fixture=coasys-calm&app=coasys-calm--app`.

| File                   | What it is                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`             | The cartridge: Coasys's parts, the calm app, space template, settings page and themes                                       |
| `app.ts`               | The app: the bar (logo, path with the space's orb, DNA, search, settings, account) and no other chrome                      |
| `home.ts`              | With no space open (or the logo pressed): the spaces as ringed orbs, "New space" and "Join with a link"                     |
| `settings.ts`          | Settings as a page under the bar: Profile, Appearance, Devices and connection, and a Back control                           |
| `themes.ts`            | Glow, dark (the default), and Glow light                                                                                    |
| `parts.ts`             | Small pieces the files above share: rows, columns, the space's orb, bar buttons                                             |
| `space/template.ts`    | A space: the canvas kept mounted, with a left panel slot, a right panel slot and a page slot over it                        |
| `space/canvas.ts`      | The canvas graph (relations on, `force` layout for unplaced cards, Keep and Skip on a suggestion), kind chips and the tools |
| `space/cardDisplay.ts` | What a card carries: each kind's title alone                                                                                |
| `space/panels.ts`      | The slots: the DNA panel (left), the card panel (right: where it stands, where it came from, replies), the page slot        |
| `coasysCalm.test.ts`   | Tests for the bar, settings, the canvas and the slots                                                                       |

## The canvas

**A card** says its kind in its colour, its title large, and where it has got to in its flow, and
nothing else (`space/cardDisplay.ts` limits each kind's `display.fields` to its title; the card's own
panel reads the whole record). Each kind has a box (`CARD_SIZES` in `space/canvas.ts`): topics are the
largest, questions smaller, action items the smallest, and a topic's words grow a little with the lines
it holds. The card's type is the cartridge's (`graph-card*` tokens in `themes.ts`); WE's shared card is
not changed. A suggested card keeps its dashed border, with Keep and Skip.

**The shape** comes from what each card is about. Placed cards stay where they were put; the rest are
laid out by `force`, with a declared relation (`about`) kept short and a drawn connection longer, so a
topic's questions and action items cluster round it, and boxes kept apart by their size. Unplaced
cards gather round the placed ones, not round the middle of the window (`force`'s `placedBy`).

**Arrange children** (a card's menu, and a button in its panel) lays the cards under one card out as a
tree below it, with the card staying where it is, and writes where each now stands with
`ops.core.placeCards`, as one undo. What is "under" a card is the canvas read as an outline along the
lines each card is about (`onOutline` into `local.outlineRows`). The layout is the graph module's
`graphArrangeChildren` (`packages/module-system/graph/src/arrange.ts`), which runs `treeLayout` on that
subtree alone. It needs the card to be placed (a card in the tray has no place to hang from), so the
panel's button is off until it is.

## Left for later steps

Calls, views on the bar, the DNA editor, the adoption rule, the space's own settings and parent
spaces (the first crumb is "Spaces") each go into one of these slots.
