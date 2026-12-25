/**
 * The wizard draft ↔ stored manifest conversion. The properties that matter:
 *
 * - a lowered draft passes the real gate (`validateManifest`) — the wizard can never produce a
 *   definition the adoption path refuses for structural reasons;
 * - predicates are minted once and preserved through edit round-trips — a rename in the form must
 *   never re-mint the storage key existing data lives under;
 * - the additive guard names exactly what an edit would break, including the redefinitions that
 *   keep a predicate but change what it means.
 */
import { validateManifest } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  additiveViolations,
  authoredFields,
  draftMember,
  draftToManifest,
  emptyDraftProperty,
  emptyDraftRelationship,
  emptyShapeDraft,
  type GeneratedOutput,
  manifestToDraft,
  memberSignature,
  NO_DEFAULT,
  type ShapeDraft,
  syncDerived,
} from '../src/shared/shapes/shapeDraft';

const UUID = 'abc-123';

/** The canonical mixed draft: scalars of every flavour, plus a relationship. */
function sightingDraft(): ShapeDraft {
  const species = { ...emptyDraftProperty(), name: 'species', type: 'text' as const, required: true };
  const draft: ShapeDraft = {
    name: 'Sighting',
    label: '',
    description: 'A bird sighting',
    icon: 'binoculars',
    classHint: 'A specific observation of a bird.',
    identityMember: species.rowId,
    nameMember: '',
    extractable: false,
    members: [
      { ...species, hint: 'The common name.' },
      { ...emptyDraftProperty(), name: 'seenAt', type: 'date', required: true },
      {
        ...emptyDraftProperty(),
        name: 'certainty',
        type: 'select',
        options: 'certain, probable, unsure',
        defaultValue: 'certain',
      },
      { ...emptyDraftProperty(), name: 'count', type: 'number', defaultValue: '1' },
      { ...emptyDraftRelationship(), name: 'location', target: 'LocationBlock' },
    ],
  };
  return draft;
}

describe('draftToManifest', () => {
  it('lowers a mixed draft onto a manifest the real gate accepts', () => {
    const result = draftToManifest(sightingDraft(), UUID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateManifest(result.manifest, { externalEntities: ['LocationBlock', 'WeNode'] }).valid).toBe(true);

    const entity = result.manifest.entities.Sighting;
    // A community's model is a node, so it can be commented on and reacted to like any post.
    expect(entity.extends).toBe('WeNode');
    // Its records say what they are with `rdf:type` and its class IRI, which the backend writes.
    expect(entity).not.toHaveProperty('typed');
    expect(entity.interpretationHint).toBe('A specific observation of a bird.');
    expect(entity.properties.species).toMatchObject({
      type: 'string',
      required: true,
      identity: true,
      interpretationHint: 'The common name.',
      predicate: 'we://shape/abc-123/species',
    });
    expect(entity.properties.seenAt).toMatchObject({ type: 'datetime', predicate: 'we://shape/abc-123/seenAt' });
    expect(entity.properties.certainty).toMatchObject({
      options: ['certain', 'probable', 'unsure'],
      default: 'certain',
    });
    expect(entity.properties.count).toMatchObject({ type: 'number', default: 1 });
    expect(entity.relations.location).toEqual({
      target: 'LocationBlock',
      cardinality: 'one',
      predicate: 'we://shape/abc-123/location',
    });
    // Only the chosen member carries identity — the picker can express nothing else.
    expect(Object.values(entity.properties).filter((p) => p.identity)).toHaveLength(1);
  });

  /*
    Interpretation eligibility survives the round trip, and is absent rather than false when off.

    The whole point of the flag is that a community can mark its own model as something an
    interpreter may write into — so a form that took the tick and dropped it at lowering would
    reproduce, one layer down, the exact gap it exists to close.
  */
  it('carries the interpretation flag onto the entity when it is set', () => {
    const draft = { ...sightingDraft(), extractable: true };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.manifest.entities.Sighting.extractable).toBe(true);
  });

  it('omits the interpretation flag rather than writing false', () => {
    const result = draftToManifest(sightingDraft(), UUID);
    expect(result.ok).toBe(true);
    // Same rule as `required` and `identity`: a stored definition reads as the declarations
    // somebody made, not as every field the IR has.
    if (result.ok) expect('extractable' in result.manifest.entities.Sighting).toBe(false);
  });

  it('keeps the adoption rule through the wizard, and writes nothing for ask', () => {
    const kept = draftToManifest({ ...sightingDraft(), extractable: true, adoption: 'auto' }, UUID);
    expect(kept.ok).toBe(true);
    if (kept.ok) {
      expect(kept.manifest.entities.Sighting.adoption).toBe('auto');
      expect(manifestToDraft('Sighting', kept.manifest).adoption).toBe('auto');
    }
    const asking = draftToManifest({ ...sightingDraft(), adoption: 'ask' }, UUID);
    expect(asking.ok).toBe(true);
    if (asking.ok) expect('adoption' in asking.manifest.entities.Sighting).toBe(false);
  });

  it('lowers a to-many relationship as a many cardinality', () => {
    const draft = sightingDraft();
    draft.members.push({ ...emptyDraftRelationship(), name: 'photos', target: 'ImageBlock', many: true });
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.manifest.entities.Sighting.relations.photos.cardinality).toBe('many');
  });

  it('refuses the form-level mistakes with wizard-facing messages', () => {
    const draft: ShapeDraft = {
      ...emptyShapeDraft(),
      name: 'my model',
      members: [
        { ...emptyDraftProperty(), name: 'due date' },
        { ...emptyDraftProperty(), name: 'status', type: 'select' },
        { ...emptyDraftProperty(), name: 'count', type: 'number', defaultValue: 'many' },
        { ...emptyDraftProperty(), name: 'dupe' },
        { ...emptyDraftRelationship(), name: 'dupe', target: 'ImageBlock' },
        { ...emptyDraftRelationship(), name: 'orphan' },
      ],
    };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const all = result.errors.join('\n');
    expect(all).toContain('Model');
    expect(all).toContain('"due date"');
    expect(all).toContain('Choice field "status"');
    expect(all).toContain('Default for "count"');
    // Properties and relationships share one namespace, since both become predicates.
    expect(all).toContain('Duplicate name "dupe"');
    expect(all).toContain('Field "orphan" needs the kind of record it links to');
  });

  it('names the fixed spelling rather than restating the rule', () => {
    // "must be a single identifier" read as "one word only", when multi-word names are the normal
    // case and need only their spaces closing up. The message now does that transformation.
    const draft: ShapeDraft = {
      ...emptyShapeDraft(),
      name: 'Book Recommendation',
      members: [{ ...emptyDraftProperty(), name: 'due date' }],
    };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const all = result.errors.join('\n');
    expect(all).toContain('try "BookRecommendation" instead of "Book Recommendation"');
    expect(all).toContain('try "dueDate" instead of "due date"');
  });

  it('asks for a name rather than suggesting one when the field is empty', () => {
    const result = draftToManifest({ ...emptyShapeDraft(), members: [{ ...emptyDraftProperty(), hint: 'x' }] }, UUID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join('\n')).toContain('Model needs a name');
  });

  it('offers no suggestion it would refuse again', () => {
    // Joining words cannot rescue a name that starts with a digit, so the rule is stated instead.
    const result = draftToManifest({ ...emptyShapeDraft(), name: '2 good things' }, UUID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const message = result.errors.find((e) => e.startsWith('Model')) ?? '';
    expect(message).toContain('must start with a letter');
    expect(message).not.toContain('try "');
  });

  it('refuses an identity pointing at a relationship, or at a deleted row', () => {
    const withRelationIdentity = sightingDraft();
    withRelationIdentity.identityMember = withRelationIdentity.members[4].rowId; // the relationship
    const a = draftToManifest(withRelationIdentity, UUID);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.errors.join(' ')).toContain('is a relationship');

    const dangling = sightingDraft();
    dangling.identityMember = 'gone';
    const b = draftToManifest(dangling, UUID);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.errors.join(' ')).toContain('no longer exists');
  });

  it('refuses an empty draft rather than minting an empty entity', () => {
    const result = draftToManifest({ ...emptyShapeDraft(), name: 'Empty' }, UUID);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('at least one property');
  });

  it('keeps a stored predicate through a display rename', () => {
    const draft = sightingDraft();
    draft.members[0] = { ...draft.members[0], name: 'speciesName', predicate: 'we://shape/abc-123/species' };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.entities.Sighting.properties.speciesName.predicate).toBe('we://shape/abc-123/species');
  });
});

describe('typed defaults', () => {
  it('treats the picker sentinel as no default at all', () => {
    // The default pickers open on "No default", which must not reach the manifest as a value.
    const draft = sightingDraft();
    draft.members[3] = { ...draft.members[3], defaultValue: NO_DEFAULT };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.manifest.entities.Sighting.properties.count).not.toHaveProperty('default');
  });

  it('builds a three-valued picker for a boolean, since unset is not false', () => {
    const row = syncDerived({ ...emptyDraftProperty(), type: 'boolean' });
    expect(row.defaultOptions.map((o) => o.value)).toEqual([NO_DEFAULT, 'true', 'false']);
  });

  it("builds a select's picker from the values it declares", () => {
    const row = syncDerived({ ...emptyDraftProperty(), type: 'select', options: 'fiction, poetry' });
    expect(row.defaultOptions.map((o) => o.value)).toEqual([NO_DEFAULT, 'fiction', 'poetry']);
  });

  /*
    The factory derives; a spread does not. Building a row by spreading a blank one and assigning
    over it left the picker describing the blank until the values were edited — a select arrived
    with its allowed values and a default picker offering only "None".
  */
  it('derives the picker when the row is built, not when it is first edited', () => {
    const row = draftMember({ type: 'select', options: 'fiction, poetry' });
    expect(row.defaultOptions.map((o) => o.value)).toEqual([NO_DEFAULT, 'fiction', 'poetry']);
    expect(draftMember({ type: 'boolean' }).defaultOptions.map((o) => o.value)).toEqual([NO_DEFAULT, 'true', 'false']);
  });

  it('carries a stored select back into the wizard with its picker already built', () => {
    const stored = draftToManifest(
      {
        ...emptyShapeDraft(),
        name: 'Book',
        members: [draftMember({ name: 'genre', type: 'select', options: 'a, b' })],
      },
      UUID,
    );
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    const [row] = manifestToDraft('Book', stored.manifest).members;
    expect(row.defaultOptions.map((o) => o.value)).toEqual([NO_DEFAULT, 'a', 'b']);
  });

  it('lowers a picked boolean to a real boolean', () => {
    const draft = sightingDraft();
    draft.members.push({ ...emptyDraftProperty(), name: 'signed', type: 'boolean', defaultValue: 'false' });
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.manifest.entities.Sighting.properties.signed.default).toBe(false);
  });
});

/*
  The line between what the author asked for and what a generation answered.

  Both halves of the re-run turn on it: what the next prompt is built from, and what survives the
  answer. Getting it wrong is not a subtle failure — feeding a generated description back in
  returned a model half about the previous subject.
*/
describe('authored fields', () => {
  const generated = (over: Partial<GeneratedOutput> = {}): GeneratedOutput => ({
    name: '',
    description: '',
    icon: '',
    classHint: '',
    members: '',
    ...over,
  });

  it('treats a field still holding the last generation as the machine, not the author', () => {
    const draft = { ...emptyShapeDraft(), name: 'MovieNight', description: 'A book someone recommended' };
    const authored = authoredFields(draft, generated({ description: 'A book someone recommended' }));
    // The name was typed, so it asks the next question; the description was answered, so it does not.
    expect(authored.name).toBe('MovieNight');
    expect(authored.description).toBe('');
  });

  it('hands a field back the moment the author edits it', () => {
    const last = generated({ description: 'A book someone recommended' });
    const edited = { ...emptyShapeDraft(), description: 'A film the group wants to watch' };
    expect(authoredFields(edited, last).description).toBe('A film the group wants to watch');
  });

  it('claims everything when no generation has run — a stored model is all its own', () => {
    const draft = { ...emptyShapeDraft(), name: 'Sighting', description: 'A bird sighting', icon: 'binoculars' };
    expect(authoredFields(draft, null)).toEqual({
      name: 'Sighting',
      description: 'A bird sighting',
      icon: 'binoculars',
      classHint: '',
    });
  });
});

describe('member signature', () => {
  it('ignores a blank row, so adding one and stopping is not an edit', () => {
    const rows = [draftMember({ name: 'species' })];
    expect(memberSignature([...rows, draftMember()])).toBe(memberSignature(rows));
  });

  it('changes when a row is edited, and when rows are reordered', () => {
    const a = draftMember({ name: 'species' });
    const b = draftMember({ name: 'count', type: 'number' });
    expect(memberSignature([b, a])).not.toBe(memberSignature([a, b]));
    expect(memberSignature([{ ...a, hint: 'The common name.' }, b])).not.toBe(memberSignature([a, b]));
  });

  it('does not collide when a field contains the text of its neighbours', () => {
    // The delimiters are control characters precisely so no typed value can imitate the join.
    const split = [draftMember({ name: 'a' }), draftMember({ name: 'b' })];
    const merged = [draftMember({ name: 'a b' })];
    expect(memberSignature(split)).not.toBe(memberSignature(merged));
  });
});

describe('error attribution', () => {
  it('names the rows a refusal is about, so a collapsed one can be opened', () => {
    const bad = { ...emptyDraftProperty(), name: 'due date' };
    const fine = { ...emptyDraftProperty(), name: 'notes' };
    const result = draftToManifest({ ...emptyShapeDraft(), name: 'Thing', members: [fine, bad] }, UUID);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.rows).toEqual([bad.rowId]);
  });

  it('attributes nothing to a row for a model-level complaint', () => {
    const result = draftToManifest({ ...emptyShapeDraft(), name: 'bad name' }, UUID);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.rows).toEqual([]);
  });
});

describe('manifestToDraft', () => {
  it('round-trips: lower, lift, lower again — identical manifest', () => {
    const first = draftToManifest(sightingDraft(), UUID);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const lifted = manifestToDraft('Sighting', first.manifest, { description: 'A bird sighting', icon: 'binoculars' });
    expect(lifted.members.map((m) => m.name)).toEqual(['species', 'seenAt', 'certainty', 'count', 'location']);
    expect(lifted.members.map((m) => m.kind)).toEqual(['property', 'property', 'property', 'property', 'relationship']);
    const second = draftToManifest(lifted, UUID);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.manifest).toEqual(first.manifest);
  });

  it('lifts the interpretation flag back onto the draft, so editing does not silently clear it', () => {
    const first = draftToManifest({ ...sightingDraft(), extractable: true }, UUID);
    if (!first.ok) throw new Error('fixture failed');
    // Opening a stored model in the wizard and saving it again must not turn interpretation off — the
    // one direction this could fail in that nobody would notice until a pass stopped finding things.
    expect(manifestToDraft('Sighting', first.manifest).extractable).toBe(true);
  });

  it('lifts identity onto the row that holds it, not onto its name', () => {
    const first = draftToManifest(sightingDraft(), UUID);
    if (!first.ok) throw new Error('fixture failed');
    const lifted = manifestToDraft('Sighting', first.manifest);
    const identity = lifted.members.find((m) => m.rowId === lifted.identityMember);
    expect(identity?.name).toBe('species');
  });

  it('survives a re-save of the naming field, which is what the picker is for', () => {
    /*
      The trap this closes. `display` was always readable — `displayFor` honours it whatever wrote
      it — but the wizard could not represent it, so lowering the draft dropped the key: a model
      whose naming field somebody (or an LLM) had declared lost it the next time anybody opened it
      in the wizard and pressed save. Nothing would have said so.
    */
    const draft = sightingDraft();
    // `certainty`: a select, and nothing a guess would ever pick — `species` is the required
    // string, so both the conventional and the structural pass would answer that.
    draft.nameMember = draft.members.find((m) => m.name === 'certainty')!.rowId;
    const first = draftToManifest(draft, UUID);
    if (!first.ok) throw new Error('fixture failed');
    expect(first.manifest.entities.Sighting.display).toEqual({ title: 'certainty' });

    const lifted = manifestToDraft('Sighting', first.manifest);
    expect(lifted.members.find((m) => m.rowId === lifted.nameMember)?.name).toBe('certainty');

    const again = draftToManifest(lifted, UUID);
    if (!again.ok) throw new Error('round trip failed');
    expect(again.manifest.entities.Sighting.display).toEqual({ title: 'certainty' });
  });

  it('declares nothing when the naming field is left to be worked out', () => {
    // The default, and it must stay absent rather than being written as the guess's answer: a
    // stored key would freeze today's guess into the model and stop tracking a later rename.
    const first = draftToManifest(sightingDraft(), UUID);
    if (!first.ok) throw new Error('fixture failed');
    expect(first.manifest.entities.Sighting.display).toBeUndefined();
    expect(manifestToDraft('Sighting', first.manifest).nameMember).toBe('');
  });

  it('refuses a naming field pointing at a relationship, or at a deleted row', () => {
    const relation = sightingDraft();
    relation.nameMember = relation.members.find((m) => m.kind === 'relationship')!.rowId;
    const a = draftToManifest(relation, UUID);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.errors.join(' ')).toContain('is a relationship');

    const dangling = sightingDraft();
    dangling.nameMember = 'gone';
    const b = draftToManifest(dangling, UUID);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.errors.join(' ')).toContain('no longer exists');
  });
});

describe('additiveViolations', () => {
  /** Lower two drafts and diff them, the way an edit does. */
  const diff = (before: ShapeDraft, after: ShapeDraft) => {
    const a = draftToManifest(before, UUID);
    const b = draftToManifest(after, UUID);
    if (!a.ok || !b.ok) throw new Error(`fixture failed: ${[...(a.ok ? [] : a.errors), ...(b.ok ? [] : b.errors)]}`);
    return additiveViolations(a.manifest, b.manifest);
  };

  it('accepts a pure addition', () => {
    const after = sightingDraft();
    after.members.push({ ...emptyDraftProperty(), name: 'notes' });
    expect(diff(sightingDraft(), after)).toEqual([]);
  });

  it('names the storage key a removal would orphan', () => {
    const after = sightingDraft();
    after.members = after.members.filter((m) => m.name !== 'count');
    const violations = diff(sightingDraft(), after);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('Sighting.count');
    expect(violations[0]).toContain('we://shape/abc-123/count');
  });

  it('treats a rename without its stored predicate as a removal', () => {
    const after = sightingDraft();
    after.members[3] = { ...after.members[3], name: 'howMany' }; // count → howMany, no predicate carried
    expect(diff(sightingDraft(), after).join(' ')).toContain('Sighting.count');
  });

  it('catches a type change that keeps the predicate', () => {
    // The hazard the predicate check alone misses: same storage key, different reading of every
    // value already written under it.
    const after = sightingDraft();
    after.members[3] = { ...after.members[3], type: 'text', defaultValue: '' };
    const violations = diff(sightingDraft(), after);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('changed type from number to string');
  });

  it('catches a property becoming a relationship under the same predicate', () => {
    const after = sightingDraft();
    after.members[1] = { ...after.members[1], kind: 'relationship', target: 'ImageBlock' };
    expect(diff(sightingDraft(), after).join(' ')).toContain('from a property to a relationship');
  });

  it('catches a relationship re-pointed at a different model', () => {
    const after = sightingDraft();
    after.members[4] = { ...after.members[4], target: 'ImageBlock' };
    expect(diff(sightingDraft(), after).join(' ')).toContain('now points at ImageBlock');
  });

  it('allows one → many but refuses many → one', () => {
    const widened = sightingDraft();
    widened.members[4] = { ...widened.members[4], many: true };
    expect(diff(sightingDraft(), widened)).toEqual([]);
    expect(diff(widened, sightingDraft()).join(' ')).toContain('changed from many to one');
  });

  it('is unmoved by reordering — order is not a storage fact', () => {
    const after = sightingDraft();
    after.members = [...after.members].reverse();
    expect(diff(sightingDraft(), after)).toEqual([]);
  });
});

describe('a new draft', () => {
  it('opens with no members — the empty state, not a presumed blank property, is the starting point', () => {
    expect(emptyShapeDraft().members).toEqual([]);
  });

  it('still refuses to save without at least one', () => {
    const result = draftToManifest({ ...emptyShapeDraft(), name: 'Note' }, UUID);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/at least one property/);
  });
});

describe('link and paragraph properties', () => {
  it('store as text with the control that edits and draws them, and read back as the same type', () => {
    const draft = {
      ...emptyShapeDraft(),
      name: 'Recipe',
      members: [draftMember({ name: 'method', type: 'paragraph' }), draftMember({ name: 'source', type: 'link' })],
    };
    const result = draftToManifest(draft, UUID);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { properties } = result.manifest.entities.Recipe;
    expect(properties.method).toMatchObject({ type: 'string', control: 'textarea' });
    expect(properties.source).toMatchObject({ type: 'string', control: 'url' });

    const back = manifestToDraft('Recipe', result.manifest);
    expect(back.members.map((m) => m.type)).toEqual(['paragraph', 'link']);
  });

  it('may be switched to and from text, since the stored meaning is unchanged', () => {
    const asText = draftToManifest(
      { ...emptyShapeDraft(), name: 'Recipe', members: [draftMember({ name: 'source', type: 'text' })] },
      UUID,
    );
    const asLink = draftToManifest(
      { ...emptyShapeDraft(), name: 'Recipe', members: [draftMember({ name: 'source', type: 'link' })] },
      UUID,
    );
    if (!asText.ok || !asLink.ok) throw new Error('both drafts should lower');
    expect(additiveViolations(asText.manifest, asLink.manifest)).toEqual([]);
  });
});
