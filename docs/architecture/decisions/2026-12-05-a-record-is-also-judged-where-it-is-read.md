# A record is also judged where it is read, by its author's person

**Status:** Accepted — 2026-12-05

**Decision.** A space's policy is applied to every record where WE reads it, as well as to every write
WE makes. A record counts if its author's person could have created it when it was made, so a bot's
record is judged as its owner's. One function (`judge` in `spacePolicy.ts`) answers both. A role grant
is held to it too: one its author could not have made gives no role, to a read, a write or the question
who administers the space. See [space-policy.md](../space-policy.md), "Judged where records are read".

While the rules cannot be read, no record counts, and the read says so rather than answering empty;
when they arrive or change, what is on screen is judged again. A page of a longer judged result has
no total, and says there is more. Aggregates the backend works out itself are not judged.

**Why.**

- **A bot writes through the backend.** It never meets the write check, so a space's admins had no say
  over what it wrote in their space.
- **The owner's person and roles.** A bot is somebody's: it may do in a space what they may, and a
  mute or a revoked role reaches it with them. No second set of roles to hand out and take back.
- **Every author, not bots alone.** One rule, with no need to tell a bot's key from a device's, and it
  holds for whatever else writes around WE.
- **Nothing shown that has not been judged.** A failed read of the rules is not "no rules", for a
  read as for a write.
- **As of when it was written.** The same reading as the policy's own history: losing a role does not
  remove what was written while holding it.

**Rejected.**

- _The executor judges writes._ It would have to understand WE's policy and roles, which are WE's
  records in WE's format.
- _Bots write through WE._ A bot runs where WE may not, with a key of its own.
- _Roles for a bot's own key._ Two lists to keep in step, and a muted person's bot would carry on.
- _Judging in stores or templates._ Each reader would have to remember.

**Revisit when.** A backend can judge writes itself, or says which of a record's later changes each
author made, so edits, deletes and relation writes can be judged too.
