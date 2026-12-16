# @we/tokens

The design values everything in WE is drawn with: the colour ramps and the roles over them, spacing,
type, sizes, radii, shadows, breakpoints, stacking layers and transitions. They are written once in
TypeScript and built into CSS custom properties (`--we-*`).

The packages in this repository use it as a workspace dependency.

## Using it

Import the stylesheets once, where the app starts:

```ts
import '@we/tokens/css'; // every token, as variables on :root
import '@we/tokens/css/fonts'; // the webfonts the font families name
```

Then read the variables:

```css
.panel {
  background: var(--we-role-surface);
  color: var(--we-role-text);
  padding: var(--we-space-300);
  border-radius: var(--we-radius-400);
}
```

Take colours from roles (`--we-role-*`) rather than from the ramps (`--we-color-*`). A role says what
a colour is for, so a theme can change it everywhere at once.

In a template, or on a `we-*` element, name the token itself (`bg: 'surface'`, `p: '300'`) and the
design system finds the variable.

The same values and their types can be imported from `@we/tokens`, for code that needs the lists
rather than the CSS.

## Where to read more

- [AGENTS.md](./AGENTS.md): the token names, generated from the source.
- [CONVENTIONS.md](./CONVENTIONS.md): how to add or change a token, and when a colour is a role.
- [Theming](../../../docs/architecture/theming.md): how a theme changes these values.
- [Authoring a theme](../2-themes/THEME_AUTHORING.md): how to write one. Do not set the token
  variables by hand to restyle an app.

## Working on it

```bash
pnpm --filter @we/tokens build   # compiles the tokens and writes dist/css
pnpm --filter @we/tokens test
```

## License

MIT
