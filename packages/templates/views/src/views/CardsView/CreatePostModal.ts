import { composerModal } from '@we/template-kit';

/**
 * The cards route's "new post" modal.
 *
 * Thin because the shape moved to `@we/template-kit`: it was one of two hand-written copies of the
 * composer's save handshake, and the showcase templates would have made a third. The composer writes
 * the post itself; all this says is that it goes in the space's own collection.
 */
export const createPostModal = composerModal({
  title: 'Create Post',
  openLocal: 'createPostOpen',
  writes: { kind: 'post', container: { $: 'spaceSettings.currentSpace.root' } },
  saveLabel: 'Post',
});
