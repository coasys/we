/** The parts of `seed.cjs` that TypeScript imports. */
declare const seedFile: {
  /** The seed this run is for (`WE_SEED`, or `we-seed.json`), parsed. */
  readSeed(): unknown;
  /** The network this build belongs to (`WE_NETWORK`; staging when unset). The one reader of it. */
  networkOf(env?: Record<string, string | undefined>): 'dev' | 'staging' | 'production';
  /** The network the app runs as: `production`, or `staging` for `staging` and `dev` builds. */
  appNetworkOf(env?: Record<string, string | undefined>): 'staging' | 'production';
  /** Where the desktop app's executor keeps its data, on this build's network. */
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
