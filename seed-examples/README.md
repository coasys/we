# Seed examples

Small seeds to start a deployment of your own from. For a full one, read
[`seeds/coasys.seed.json`](../seeds/coasys.seed.json).

- **`we-native.seed.json`**: WE with its default template and no embedded apps.
- **`we-with-apps.seed.json`**: the same, with one external app (Flux) embedded. The app runs in an iframe
  that stays loaded while you move around WE, so a call in it is not cut off.

## Using one

1. Copy it into `seeds/`, under a name of your own. `we-seed.json` is WE's own seed, so leave that alone.

   ```bash
   cp seed-examples/we-native.seed.json seeds/my-app.seed.json
   ```

2. Edit it. Change `project`, and give the deployment its own `ad4m.dataPath`, so that it does not share
   data with another WE on the same computer. Paths are relative to the repository root.

3. Build and run with `WE_SEED` naming it:

   ```bash
   export WE_SEED=seeds/my-app.seed.json
   pnpm build
   pnpm validate:seed
   pnpm dev:web
   ```

Every key is described in [The Seed System](../docs/getting-started/seed-system.md). For an embedded app,
see [Embedding External Apps](../docs/guides/embedding-external-apps.md).
