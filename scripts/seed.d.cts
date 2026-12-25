/** The parts of `seed.cjs` that TypeScript imports. */
declare const seedFile: {
  /** The seed this run is for (`WE_SEED`, or `we-seed.json`), parsed. */
  readSeed(): unknown;
  /** The universe this build belongs to (`WE_UNIVERSE`; development when unset). */
  universeOf(env?: Record<string, string | undefined>): 'development' | 'staging' | 'production';
  /** The port the Electron app serves its UI on: production 9080, staging 9081, development 9082. */
  launcherPortOf(universe?: 'development' | 'staging' | 'production'): number;
  /** Where the desktop app's executor keeps its data, on this build's universe. */
  ad4mDataPathOf(seed: unknown): string;
  /** What the desktop app is called and installed as. */
  desktopOf(seed: unknown): { productName: string; appId: string; icon: string | null };
  /** The Tauri app's name, identifier and the identifier it moves data from. */
  tauriOf(seed: unknown): {
    productName: string;
    identifier: string;
    mainBinaryName: string;
    formerIdentifier: string | null;
  };
  /** What the phone app is called and installed as. */
  mobileOf(seed: unknown): { productName: string; appId: string; icon: string | null };
};
export = seedFile;
