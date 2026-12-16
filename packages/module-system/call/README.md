# @we/module-call

Audio, video and screen share between the people in a space. The module holds the call's store, its
window, bar and controls, and a small peer-to-peer engine for backends that run no calls themselves.
It is an ordinary feature module ([the module system](../README.md)), written as data and stores with no
framework component.

## How a call connects

1. **Starting makes a record.** A `CollectionBlock` of kind `call` is written first, and the call's id
   comes from it (`recordCallId`). The transcript is written into that record.
2. **Presence says who is in it.** Each person in a call publishes a `call` activity. There is no join or
   leave message, so somebody whose laptop closes drops out when their presence expires.
3. **A session carries the media.** Where the `call` kernel is available, the backend runs the session;
   on AD4M that is the SDK's own (`packages/backend-system/ad4m/src/callPort.ts`). Otherwise
   `createCallMesh` does it here, sending offers and answers over the `ephemeral` kernel.

| Route           | Media travels                           | Suits                                                      |
| --------------- | --------------------------------------- | ---------------------------------------------------------- |
| Direct (`mesh`) | From each person to every other         | Small calls                                                |
| Relayed (`sfu`) | Through the executor, which forwards it | Larger calls, where everyone is signed in to that executor |

A space's settings choose the route new calls start on. A running call keeps its own: joiners adopt it,
and it changes only when somebody uses "Turn on relay" or "Turn off relay", which reconnects everyone.

## What a deployment configures

A direct call still needs help to cross some networks. STUN finds an address; a TURN server carries the
media when no direct path exists. Both are set on the executor, not in the seed: see
[the seed system](../../../docs/getting-started/seed-system.md), which names the key. With none set, calls
use public STUN, and two people both behind strict (symmetric) NAT cannot connect directly. The
module's own mesh always uses public STUN.

"Turn on relay" is the `sfu` route above. It is a different thing from a TURN server.

## Tracing a call that does not connect

- **Is the person in the call at all?** If they have no tile, look at presence, not at WebRTC.
- **Read `modules.call.tileStates`.** Each entry has `connection`, `attempts` (repairs tried), `failed` and
  `transport`: `host` on one network, `srflx` through NAT, `relay` through TURN. Only a direct call
  fills these in. An empty `transport` on a pair that never connects means no route was found.
- **Read the console.** This module's lines start with `call:`. The AD4M SDK's start with `mesh:`, `SFU:`
  or `session:`.
- **Repair stops.** A direct pair is retried `MAX_RECOVERY_ATTEMPTS` times, then shows as failed. The
  tile's reconnect button starts again.

## Changing it

- On AD4M the SDK's engine carries calls; `src/mesh.ts` serves only a backend with no call port.
- Assume messages are lost and arrive out of order. The top of `src/mesh.ts` explains each safeguard.
- Keep changing state in `tileStates`, not on the tile. A changed tile rebuilds its video.

## Testing

```bash
pnpm --filter @we/module-call test
```

[`AGENTS.md`](./AGENTS.md) says how to add pretend people to look at the layout. Real calls are covered by
the `calls` suite in [End-to-end tests](../../../docs/testing/e2e.md).
