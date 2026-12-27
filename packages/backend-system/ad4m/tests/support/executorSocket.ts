/**
 * The executor's end of the WebSocket, for tests that run the real SDK client against it — so what
 * the SDK keeps, asks again and announces is the SDK's own, and only the executor is stood in for.
 */
import { Ad4mClient } from '@coasys/ad4m';

export interface WirePerspective {
  uuid: string;
  name: string;
  state: string;
  sharedUrl: string | null;
  neighbourhood: null;
  owners: string[] | null;
}

export const wirePerspective = (uuid: string, name = uuid, sharedUrl: string | null = null): WirePerspective => ({
  uuid,
  name,
  state: 'PRIVATE',
  sharedUrl,
  neighbourhood: null,
  owners: null,
});

export type Answers = Record<string, (params: Record<string, string>) => unknown>;

export const DID = 'did:key:zAgent';

export function connectToFakeExecutor(initial: WirePerspective[] = [], answers: Answers = {}) {
  const perspectives = new Map(initial.map((p) => [p.uuid, p]));
  /** Every call the SDK sent, by method name, in order. */
  const calls: string[] = [];
  /** Every connection the client has opened; the last is the one in use. */
  const sockets: Socket[] = [];

  const handlers: Answers = {
    'events.watch': () => null,
    // The SDK asks every new socket which universe the executor runs on (its seed), as a real one answers.
    'runtime.info': () => ({ universe: { seedHash: 'fake-seed' } }),
    'agent.get': () => ({ did: DID, perspective: { links: [] } }),
    // A store of the current form, as `storeFormat.ts` asks.
    'perspective.querySparql': () => '[]',
    'perspective.all': () => [...perspectives.values()],
    'perspective.remove': ({ uuid }) => perspectives.delete(uuid),
    ...answers,
  };

  class Socket {
    readyState = 0;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;

    constructor() {
      sockets.push(this);
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }

    send(text: string): void {
      const { id, type, params } = JSON.parse(text) as { id?: string; type: string; params: Record<string, string> };
      if (type === 'ping') return;
      calls.push(type);
      const answer = handlers[type];
      if (!answer) throw new Error(`The fake executor has no answer for ${type}`);
      let reply: string;
      try {
        reply = JSON.stringify({ id, result: answer(params) });
      } catch (error) {
        // An answer that throws is the executor refusing the call, with the error's `status` or 500.
        const code = (error as { status?: unknown }).status;
        reply = JSON.stringify({ id, error: { code: typeof code === 'number' ? code : 500, message: String(error) } });
      }
      setTimeout(() => this.onmessage?.({ data: reply }));
    }

    close(): void {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.onclose?.();
    }
  }

  const client = new Ad4mClient('http://executor.test', 'token', {
    webSocketImpl: Socket as unknown as new (url: string) => WebSocket,
  });

  const emit = (type: string, event: Record<string, unknown>) =>
    sockets.at(-1)?.onmessage?.({ data: JSON.stringify({ type, ...event }) });

  return {
    client,
    perspectives,
    calls,
    count: (method: string) => calls.filter((c) => c === method).length,
    /** Add or replace a perspective, and say so as the executor does. */
    announce(type: 'perspective-added' | 'perspective-updated', perspective: WirePerspective): void {
      perspectives.set(perspective.uuid, perspective);
      emit(type, { perspectiveUuid: perspective.uuid, perspective });
    },
    announceRemoval(uuid: string): void {
      perspectives.delete(uuid);
      emit('perspective-removed', { perspectiveUuid: uuid });
    },
    /** The connection drops, taking with it whatever the executor would have said meanwhile. */
    dropConnection: () => sockets.at(-1)?.close(),
  };
}
