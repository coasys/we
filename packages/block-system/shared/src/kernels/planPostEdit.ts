/**
 * An edit of a composed document as `core.updatePost` writes it: which blocks changed or are new, the
 * order each collection's blocks now sit in, and which the author took out.
 *
 * Data in, data out — no stores, no registry, no imports — so a second host plans an edit the same way
 * against the recorded vectors beside this file (`vectors/planPostEdit.json`), or runs it as is.
 *
 * What it compares is three things, and the third is what keeps an edit from destroying anybody's work:
 *
 * - **the document** the author is saving, each block carrying the id it was loaded with, or none for
 *   a block written in this edit;
 * - **what is stored now** under the post, every block in its collection's order;
 * - **the base**: the ids of the blocks the author loaded. A block is taken out only when the author
 *   loaded it and left it out. A stored block the base does not hold is somebody else's, added while
 *   the author was editing; it is in no list here, and keeps its place after the author's blocks.
 *
 * And one more thing, for a post written by several people: a block the person may not edit
 * (`editable: false`). An edit of it, or taking it out, is left out of what is written and counted in
 * `withheld`, so the rest of the save lands and the host can say what did not. One refused write
 * would otherwise refuse the whole edit, since an operation lands whole or not at all.
 *
 * What the caller works out first, because only it can: which entity each block is written as, its
 * fields, and whether the person may edit a stored block. A block nothing can write (no `entity`) is
 * kept where it is when it was stored, and left out when it was not.
 */

/** A block stored under the post now. */
export interface StoredBlock {
  id: string;
  entity: string;
  /** The collection it sits in: the post's id at the top level. */
  parent: string;
  fields: Record<string, unknown>;
  /** Whether the person saving may edit it. Absent means they may. */
  editable?: boolean;
}

/** A block of the document being saved. */
export interface EditedBlock {
  /** The id it was loaded with; absent for a block written in this edit. */
  id?: string;
  /** The entity it is written as; absent for a block nothing can write. */
  entity?: string;
  fields: Record<string, unknown>;
  /** The blocks inside it, for a collection. */
  content?: readonly EditedBlock[];
}

export interface PostEditInput {
  /** The post's id. */
  post: string;
  /** Every block stored under it now, each collection's in that collection's order. */
  stored: readonly StoredBlock[];
  /** The ids of the blocks the author loaded. */
  base: readonly string[];
  /** The document being saved. */
  document: readonly EditedBlock[];
}

/** A block named in an order: one that exists by id, one made in this edit by its key. */
export type BlockRef = { id: string } | { key: string };

/** One block as `core.updatePost` takes it: a changed one by id, a new one by key. */
export interface Upsert {
  id?: string;
  /** For a new block: where it sits in the document — positions joined with a dot, `0`, `1.0`. */
  key?: string;
  entity: string;
  /** For a block that exists, only the fields that changed. */
  fields: Record<string, unknown>;
  /** The stored collection it sits in, absent at the top of the post. */
  parent?: string;
  /** The key of a collection made in this edit that it sits in. */
  parentKey?: string;
  /** For a block that moved to another collection: the collection it leaves. */
  from?: string;
}

export interface PostEdit {
  upserts: Upsert[];
  /** Each stored collection whose blocks are now in another order, or gained one: its blocks in order. */
  orders: { id: string; children: BlockRef[] }[];
  /** The blocks the author loaded and took out, the deepest first. */
  removes: { entity: string; id: string }[];
  /** What the person may not write: edits and removals of blocks somebody else wrote, by id. */
  withheld: { edits: string[]; removes: string[] };
  /** Every block of the document as it is saved, in document order: where it is, and what names it. */
  placed: { path: number[]; ref: BlockRef }[];
}

/** No value, an empty one and a cleared one are the same to a field. */
const same = (a: unknown, b: unknown): boolean => {
  const blank = (v: unknown) => v === undefined || v === null || v === '';
  if (blank(a) && blank(b)) return true;
  return JSON.stringify(a) === JSON.stringify(b);
};

export function planPostEdit(input: PostEditInput): PostEdit {
  const stored = new Map(input.stored.map((block) => [block.id, block]));
  const base = new Set(input.base);
  const claimed = new Set<string>();
  const out: PostEdit = { upserts: [], orders: [], removes: [], withheld: { edits: [], removes: [] }, placed: [] };

  /**
   * One collection's blocks, as the author left them. `holder` is the collection: a stored one by id,
   * or one made in this edit by key, whose blocks are made in order and need no order of their own.
   */
  const walk = (nodes: readonly EditedBlock[], holder: BlockRef, path: number[]) => {
    const children: BlockRef[] = [];
    nodes.forEach((node, index) => {
      const at = [...path, index];
      const key = at.join('.');
      const known = node.id && !claimed.has(node.id) ? stored.get(node.id) : undefined;
      let ref: BlockRef | undefined;
      if (known) {
        claimed.add(known.id);
        ref = { id: known.id };
        const holderId = 'id' in holder ? holder.id : undefined;
        const moved = known.parent !== (holderId ?? '\u0000');
        const changed: Record<string, unknown> = {};
        if (node.entity) {
          for (const [field, value] of Object.entries(node.fields)) {
            if (!same(value, known.fields[field])) changed[field] = value;
          }
        }
        const editable = known.editable !== false;
        if (Object.keys(changed).length && !editable) out.withheld.edits.push(known.id);
        const fields = editable ? changed : {};
        if (Object.keys(fields).length || moved) {
          out.upserts.push({
            id: known.id,
            entity: known.entity,
            fields,
            ...placeUnder(holder, input.post),
            ...(moved ? { from: known.parent } : {}),
          });
        }
      } else if (node.entity) {
        ref = { key };
        out.upserts.push({ key, entity: node.entity, fields: node.fields, ...placeUnder(holder, input.post) });
      }
      if (!ref) return;
      children.push(ref);
      out.placed.push({ path: at, ref });
      if (node.content) walk(node.content, ref, at);
    });

    // A stored collection keeps its order unless the author's changed it or added to it.
    if ('id' in holder) {
      const holderBlock = holder.id === input.post ? undefined : stored.get(holder.id);
      if (holderBlock?.editable === false) return;
      const before = input.stored
        .filter((block) => block.parent === holder.id && children.some((c) => 'id' in c && c.id === block.id))
        .map((block) => block.id);
      const now = children.map((c) => ('id' in c ? c.id : `\u0000${c.key}`));
      if (now.length !== before.length || now.some((id, i) => id !== before[i])) {
        out.orders.push({ id: holder.id, children });
      }
    }
  };

  walk(input.document, { id: input.post }, []);

  for (const block of [...input.stored].reverse()) {
    if (claimed.has(block.id) || !base.has(block.id)) continue;
    if (block.editable === false) out.withheld.removes.push(block.id);
    else out.removes.push({ entity: block.entity, id: block.id });
  }
  return out;
}

/** Which collection a block sits in, as an upsert names it: none for the post itself. */
function placeUnder(holder: BlockRef, post: string): Pick<Upsert, 'parent' | 'parentKey'> {
  if ('key' in holder) return { parentKey: holder.key };
  return holder.id === post ? {} : { parent: holder.id };
}
