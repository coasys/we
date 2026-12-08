# A record is also judged where it is read, by its author's person

**Status:** Accepted — 2026-12-05

**Decision.** A space's policy is applied to every record where WE reads it, as well as to every write
WE makes. A record counts if its author's person could have created it, so a bot's record is judged
as its owner's. One function (`judge` in `spacePolicy.ts`) answers both. A person's record is judged
by the rules and roles held at its `createdAt`. A bot's (`PersonPort.isBot`) is judged by its owner's
standing **now**, since a bot sets its own `createdAt`: once the owner is muted or loses a role,
everything their bot wrote stops counting, whenever it is dated. Unlinking or revoking the bot's key
does not make it a device's: the key log keeps the mark. A role grant is held to the rule
too: one its author could not have made gives no role, to a read, a write or the question who
administers the space. Each link that sets `RoleGrant.revokedAt` is a revoke of its own, judged by
its link's author as things stood then; a link with no valid author is not judged at all. See
[space-policy.md](../space-policy.md), "Judged where records are read".

While the rules cannot be read, no record counts, and the read says so rather than answering empty;
when they arrive or change, what is on screen is judged again. The same holds while it cannot be
told whether an author's key is a bot's (the identity lookup failed): that is not "no", so the
record is held and judged again once the lookup succeeds. A key that resolved to no person, or to a
person's device, is a definite "not a bot". A page of a longer judged result has no total, and says
there is more. Aggregates the backend works out itself are not judged.

**What remains open.** A bot can still backdate a **governance** record (a `Policy` or a `RoleGrant`)
into a window in which its owner was an admin. Those records are ordered by `createdAt` in the walk
that works out the rules (`policyHistory`), which has to place them in time, so a bot's date is
believed there. Everything else a bot writes is judged by its owner's standing now.

**Why.**

- **A bot writes through the backend.** It never meets the write check, so a space's admins had no say
  over what it wrote in their space.
- **The owner's person and roles.** A bot is somebody's: it may do in a space what they may, and a
  mute or a revoked role reaches it with them. No second set of roles to hand out and take back.
- **Every author, not bots alone.** One rule for everyone, and it holds for whatever else writes
  around WE. Only the moment differs: a bot's key is told from a device's, because a bot's date is its
  own word.
- **Nothing shown that has not been judged.** A failed read of the rules is not "no rules", for a
  read as for a write.
- **A person's record as of when it was written.** The same reading as the policy's own history:
  losing a role does not remove what the person wrote while holding it.
- **A bot's by the owner's standing now.** Its date is the bot's to choose, so it cannot show when
  the owner held the role; a bot whose owner was muted must not date its next record before the mute.

**Rejected.**

- _The executor judges writes._ It would have to understand WE's policy and roles, which are WE's
  records in WE's format.
- _Bots write through WE._ A bot runs where WE may not, with a key of its own.
- _Roles for a bot's own key._ Two lists to keep in step, and a muted person's bot would carry on.
- _Judging in stores or templates._ Each reader would have to remember.

**Revisit when.** A backend can judge writes itself, or says which of a record's later changes each
author made, so edits, deletes and relation writes can be judged too.
