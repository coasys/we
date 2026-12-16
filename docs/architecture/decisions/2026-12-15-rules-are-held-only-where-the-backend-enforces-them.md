# WE holds people to a space's rules only where the backend enforces them

**Status:** Accepted — 2026-12-15. Narrows [A space's policy is an allow-list held in the space, and judged
where every write passes](2026-10-25-a-space-policy-is-an-allow-list-judged-at-the-write.md).

**Decision.** A backend that enforces a space's rules says so (`BackendPorts.enforcesSpaceRules`). Where it
does not, WE keeps, shows and lets people edit the policy and the roles, and refuses nobody by them: every
member counts as administering the space. Moves that need agreement and append-only records are not part
of this, and WE checks those on every backend. [space-policy.md](../space-policy.md) says what holds on
each backend.

**Why.** Governance belongs to the backend. A space's data can be written by other apps, scripts and
agents that never meet WE's write check, so WE refusing some people's writes would only be a rule in one
app, and would look like a protection the space does not have.

**Rejected.**

- _WE enforces the rules until the backend can._ It stops only people who use WE, and a space would look
  protected when it is not.
- _Hide the roles and rules until they are enforced._ A community could not set them up ahead of time.
  They are shown, and the space's People page says they are not enforced yet.

**Revisit when.** A backend that does not enforce the rules starts to. It sets the flag, and the policy
is judged in full there. Roles granted before then still count, so check who holds `admin` first.
