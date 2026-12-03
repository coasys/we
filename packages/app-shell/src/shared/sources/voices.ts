/**
 * Whose reactions a weighted score was made from, and how much each of them counts — for the list a
 * reader turns voices up and down in.
 *
 * The canvas seed reports the voices — who answered with the reaction the tree is ordered by, on how many
 * cards, and what they gave on average — as a summary beside the graph; how much each counts is held in
 * the address as `did=50,did=0`, whole percent, anyone not named in full. These two functions are the
 * joins a schema cannot write: the one to a face and a name, and the one back to that address form.
 */
import { parseWeights, voiceSetting } from '@we/graph-expanders';

import { selfDids } from '../personProfile';

interface ProfileRow {
  did?: string;
  name?: string;
  avatar?: string;
}

interface VoiceRow {
  author?: string;
  cards?: number;
  mean?: number;
  name?: string;
}

/** One voice as a list draws it. */
export interface VoiceView {
  did: string;
  name: string;
  avatar: string;
  /** Cards they answered on, and their average answer there. */
  cards: number;
  mean: number;
  /** How much their voice counts, 0–100. */
  weight: number;
  /** Their share of everybody's say, 0–100 — what "Ana 60%" reads. */
  share: number;
  mine: boolean;
  /** A pretend person, from the development tool — never a real agent. */
  pretend: boolean;
}

/** A DID as something to call a person whose profile has not arrived. */
const shortDid = (did: string) => (did.length > 16 ? `${did.slice(0, 12)}…${did.slice(-4)}` : did);

/**
 * The voices from a seed's summary, each with its face, its weight from the address and its share of
 * the say. Options: summary (what `onSeedSummary` reported), param (the address form), profiles
 * (identity.profiles, which answers a device's DID with its person's profile), me (identity.ownDids,
 * or one DID).
 */
export function voices(options: unknown): VoiceView[] {
  const { summary, param, profiles, me } = (options ?? {}) as {
    summary?: { voices?: unknown };
    param?: unknown;
    profiles?: unknown;
    me?: unknown;
  };
  const rows = Array.isArray(summary?.voices) ? (summary.voices as VoiceRow[]) : [];
  const byDid = new Map<unknown, ProfileRow>();
  for (const profile of Array.isArray(profiles) ? (profiles as ProfileRow[]) : []) {
    if (profile && !byDid.has(profile.did)) byDid.set(profile.did, profile);
  }
  const self = selfDids(me);
  // The reader's own voice is listed under their person; its weight may be under any of their DIDs.
  const selves = [...self];
  const weights = parseWeights(param);
  const listed = rows
    .filter((row) => typeof row.author === 'string' && row.author)
    .map((row) => {
      const did = row.author as string;
      const profile = byDid.get(did);
      const pretend = typeof row.name === 'string' && !!row.name;
      return {
        did,
        name: pretend ? (row.name as string) : profile?.name || shortDid(did),
        avatar: pretend ? '' : profile?.avatar || '',
        cards: Number(row.cards) || 0,
        mean: Number(row.mean) || 0,
        weight: Math.round((voiceSetting(weights, did, selves) ?? 1) * 100),
        share: 0,
        mine: self.has(did),
        pretend,
      };
    });
  const total = listed.reduce((sum, voice) => sum + voice.weight, 0);
  for (const voice of listed) voice.share = total ? Math.round((voice.weight / total) * 100) : 0;
  return listed;
}

/**
 * The address form with one voice changed — or, with `only`, every listed voice at nothing but that one.
 * A voice back at full is left out, so a reader who puts everything back has a clean address. Options:
 * param (the address form now), did and weight (0–100), or only (a DID) with voices (the listed rows or
 * their DIDs), and me (identity.ownDids).
 *
 * The reader's own voice is written under the DID it is listed by — their person, which reads the same
 * on every computer of theirs — and whatever stood under their other DIDs goes, so a voice put back to
 * full is not turned down again by an entry another device left.
 */
export function voicesParam(options: unknown): string {
  const {
    param,
    did,
    weight,
    only,
    voices: listed,
    me,
  } = (options ?? {}) as {
    param?: unknown;
    did?: unknown;
    weight?: unknown;
    only?: unknown;
    voices?: unknown;
    me?: unknown;
  };
  const weights = parseWeights(param);
  const selves = [...selfDids(me)];
  /** Every key one voice's weight may stand under — all of the reader's DIDs, for their own. */
  const keysOf = (voice: string) => (selves.includes(voice) ? selves : [voice]);
  if (typeof only === 'string' && only) {
    const dids = (Array.isArray(listed) ? listed : []).map((entry) =>
      typeof entry === 'string' ? entry : (entry as { did?: unknown })?.did,
    );
    for (const other of dids) if (typeof other === 'string' && other) weights.set(other, 0);
    for (const key of keysOf(only)) weights.delete(key);
  } else if (typeof did === 'string' && did) {
    const share = Math.min(100, Math.max(0, Math.round(Number(weight))));
    for (const key of keysOf(did)) weights.delete(key);
    if (Number.isFinite(share) && share < 100) weights.set(did, share / 100);
  }
  return [...weights].map(([who, share]) => `${who}=${Math.round(share * 100)}`).join(',');
}
