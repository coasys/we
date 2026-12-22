// A test worker has no Web Locks. This stand-in grants each lock name to one holder at a time, in
// request order, as the browser does across the tabs of an origin. `heldNames` lists what is held now.
const queues = new Map<string, Promise<unknown>>();
export const heldNames = new Set<string>();

if (!(globalThis.navigator as Navigator | undefined)?.locks) {
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
      request: (name: string, work: () => Promise<unknown>) => {
        const run = (queues.get(name) ?? Promise.resolve()).then(async () => {
          heldNames.add(name);
          try {
            return await work();
          } finally {
            heldNames.delete(name);
          }
        });
        queues.set(
          name,
          run.catch(() => undefined),
        );
        return run;
      },
    },
  });
}
