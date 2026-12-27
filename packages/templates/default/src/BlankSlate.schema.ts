/**
 * Blank slate — a space with nothing in it, so that what it becomes is said rather than chosen.
 *
 * A new space made from it holds its own copy of this template and opens on the space's assistant,
 * which asks what the space is for and builds it while people answer: views, a look, kinds of record,
 * the records themselves. So this template is empty, and on purpose: whatever the space shows first is
 * what its people asked for, not a starting layout the assistant has to work around.
 *
 * What a new space still needs before anybody has said what it is for (its name, who is here, a way
 * to talk) is the assistant's, drawn by the host over this template while the space is new and in its
 * panel afterwards. Never this template's: a template the assistant is rewriting must not be able to
 * remove the thing rewriting it.
 */
export const blankSlateTemplate = {
  schemaVersion: 2,
  meta: {
    name: 'Blank slate',
    description: 'An empty space, built by its assistant from what people say it is for.',
    icon: 'magic-wand',
    // A blank page: the assistant draws what the space becomes.
    thumbnail: [],
    // Nothing: everything a new space shows is the assistant's, drawn by the host.
    requires: { catalogs: { core: '^1' }, contracts: {} },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', minHeight: '100%' },
  children: [{ type: '$routes' }],
  // Empty until the assistant builds something.
  routes: [{ path: '/', type: 'Column', props: { width: '100%', flex: '1' }, children: [] }],
};
