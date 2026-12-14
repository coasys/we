/** The parts of `seed.cjs` that TypeScript imports. */
declare const seedFile: {
  /** The seed this run is for (`WE_SEED`, or `we-seed.json`), parsed. */
  readSeed(): unknown;
  /** What the phone app is called and installed as. */
  mobileOf(seed: unknown): { productName: string; appId: string; icon: string | null };
};
export = seedFile;
