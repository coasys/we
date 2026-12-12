import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: { entry: ['src/index.ts'] },
  // The ad4m-spec packages ship TypeScript sources behind a `link:` dep —
  // bundling them is what keeps dist loadable under plain node.
  noExternal: [/^@ad4m-spec\//],
  clean: true,
});
