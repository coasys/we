/// <reference types="vite/client" />

/*
  The shell's own ambient declarations reach this program through `include` in this app's tsconfig, which
  names `packages/app-shell/src/shared/global.d.ts` directly.

  Every host here compiles the shell's source under its own tsconfig, and an ambient declaration only
  applies to the program that includes it — so each host used to carry its own copy of the shell's `*.glb`
  block, with a comment in each apologising for the duplication. Naming the file in `include` gives one
  list instead, and anything added to it arrives here for nothing. A triple-slash reference would do the
  same job and is what `triple-slash-reference` forbids, which is why this is configuration rather than
  a line of code.
*/

// Experiment (SEMTREE-VIEW.md): the Moss adapter from a local ad4m-spec checkout (vite.config.ts alias).
declare module '@ad4m-spec-local/moss' {
  export const InProcessSemTreeHost: unknown;
  // REAL-MOSS-DEMO.md: typed loosely on purpose; the contract is @theweave/api's SemTreeServices.
  export type SemTreeServices = {
    registerDefinitions(defs: unknown): Promise<void>;
    publishTree(tree: unknown, topic?: string): Promise<void>;
    subscribeByPattern(pattern: string, topic?: string): Promise<string>;
    unsubscribe(id: string): Promise<void>;
    onSemTreeData(cb: (e: unknown) => void): () => void;
  };
  export type MossRec = {
    id: string;
    shape: string;
    source: string;
    version: number;
    fields: Map<string, { values: unknown[] }>;
  };
  export const createMossSemtreeScope: (o: {
    services: SemTreeServices;
    appletId: string;
    agent: string;
    topic: string;
  }) => import('@ad4m-spec/core').Scope & {
    pool: Map<string, MossRec>;
    ops: Map<string, unknown>;
    invocations: { id: string; name: string; instance: string; by: string; outcome: string }[];
  };
}
declare module '@msgpack/msgpack' {
  export function decode(b: Uint8Array): unknown;
}
declare module 'js-base64' {
  export function toUint8Array(s: string): Uint8Array;
}

// REAL-MOSS-DEMO.md: adapter-ad4m from the local ad4m-spec checkout, and the host's Ad4mClient.
declare module '@ad4m-spec-local/ad4m' {
  export const createAd4mScope: (o: {
    perspective: unknown;
    agent: string;
    address?: string;
  }) => import('@ad4m-spec/core').Scope;
}
declare module '@coasys/ad4m' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const Ad4mClient: new (url: string, token: string) => any;
}
