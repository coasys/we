# Capture

The capture module (`@we/module-capture`) gives a composer one recorder for voice, photos and films, and takes files too. An **outbox** on the device holds each capture until the space has stored it.

**Why:** A recording cannot be made again, and the network or the backend can be absent when it ends. So a capture goes into the outbox first, and is sent from there.

**Parent:** [Bundled modules](README.md)

<details><summary>How it works</summary>

1. The part `bar` is the recorder. Its input `parent` names the record that a capture belongs to. The part `item` draws one capture.
2. The store gets the stream from the `media` kernel and records it (`recorder.ts`).
3. The outbox keeps the capture in IndexedDB (`outbox.ts`). The panel `outbox` lists what waits.
4. The `files` kernel stores the file, and the `records` kernel writes the record that names it ([Kernels](../contract/kernels.md)).
5. `photo.ts` and `exif.ts` prepare a photo and read the data in it.

The manifest asks for the `microphone` and `camera` permissions.

</details>

<details><summary>Where in the code</summary>

- [packages/module-system/capture/src/index.ts](../../../packages/module-system/capture/src/index.ts): the manifest, parts and panel.
- [packages/module-system/capture/src/store.ts](../../../packages/module-system/capture/src/store.ts): the store.
- [recorder.ts](../../../packages/module-system/capture/src/recorder.ts), [outbox.ts](../../../packages/module-system/capture/src/outbox.ts), [photo.ts](../../../packages/module-system/capture/src/photo.ts), [exif.ts](../../../packages/module-system/capture/src/exif.ts).

</details>
