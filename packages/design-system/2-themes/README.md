# @we/themes

What a theme is in WE, the built-in themes, and the code that applies one.

A theme is a small object of settings, not a stylesheet. It usually names a preset to start from and
says what differs:

```ts
import { applyThemeVars } from '@we/themes/presets';

applyThemeVars(document.documentElement, { themeName: 'dark', accentHue: 160 });
```

`applyThemeVars` writes the theme's variables onto the element it is given, measures the result, and
corrects text and fills that would be hard to read. Give it the document for the whole window, or any
other element to theme only what is inside it. In the app, the theme store calls it for you.

## What is here

- **The presets.** `light`, `dark`, `slate`, `black`, `retro` and `cyberpunk`, in `THEME_PRESETS`.
- **The vocabulary.** `ThemeOverrides` is the type of everything a theme may set.
- **A stylesheet per preset**, for the few effects settings cannot express. `@we/themes` is all of
  them, and `@we/themes/dark` is one. Their rules apply under `[data-we-theme='dark']`, and **they do
  not make a theme on their own**: the settings come from `applyThemeVars`.

The token variables must be loaded first: see [`@we/tokens`](../1-tokens/README.md).

## Where to read more

- [THEME_AUTHORING.md](./THEME_AUTHORING.md): how to write a theme, and how to add a built-in one.
- [Theming](../../../docs/architecture/theming.md): how the system works and how to extend it.
- [AGENTS.md](./AGENTS.md): every setting, generated from the source.

## Working on it

```bash
pnpm --filter @we/themes build
pnpm --filter @we/themes test
```

## License

MIT
