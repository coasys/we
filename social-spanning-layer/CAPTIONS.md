# Captions

Every picture wears Coasys Glow. Names are test names. "Executor words" means the text on the screen is
what a real executor answered (five executors, one identity store and one link server, run by
`packages/app-shell/tests/browser/realExecutor/realOutcomes.ts`), put through the app's own
`relationshipMembers` code. The page frames (people, lists, QR code) are drawn by the real schema over
fixed store values: the browser harness has no connection to an executor. "Not connected" means no executor
call exists yet: the screen shows fixed test data from `guardianPort.notConnected.ts` or
`guardianTransport.notConnected.ts`.

Width is 1280 unless the name ends in `-390` (a phone).

## 1. Make a relationship credential in person

- 01-credential-start.png, 01-credential-start-390.png: my code (QR) and a Copy code button; the code text itself is not shown. Page fixed test data. Executor made the real code format; the code shown is a fixture.
- 01-credential-waiting.png, 01-credential-waiting-390.png: waiting for the other device. Fixed test data.
- 01-credential-done.png, 01-credential-done-390.png: credential made with "Ana Test". The real exchange made a credential (context friend); the name is a test fixture.
- 01-credential-refused.png, 01-credential-refused-390.png: code ran out. Fixed test data (the executor's expiry is 300 seconds, so a real expiry needs a five-minute wait).
- 01-credential-refused-key.png, 01-credential-refused-key-390.png: their key is no longer valid. Fixed test data (a real refusal needs a revoked device key).
- 01-credential-refused-own.png, 01-credential-refused-own-390.png: scanning my own code. Executor words (real refusal `vrc-self`).

## 2. People I know

- 02-people-empty.png: nobody yet. Fixed test data.
- 02-people-list.png: three people with contexts. Fixed test data (the real run made one credential, listed by `identity.vrcs`).
- 02-people-checked.png: check results. "Valid" is what the real executor answered for the real credential; "no longer valid" is a fixture.

## 3. Join a space by vouches (newcomer)

- 03-join-asking.png, 03-join-asking-390.png: the gate before asking. The rule is said once, to the newcomer. The count of 3 is the real rule's; the friend context and the 2 known people are fixtures.
- 03-join-sending.png, 03-join-sending-390.png: asking the members. Fixed test data.
- 03-join-refused.png, 03-join-refused-390.png: refused, "2 of 3 vouches counted", said once. Executor words (a real refused join).
- 03-join-admitted.png, 03-join-admitted-390.png: admitted, "Members vouched for you." Executor words (a real admitted join).

## 4. Space admission, the members' view

- 04-admission-open.png: rule open. Fixed test data (the real run set the open rule and it was accepted).
- 04-admission-rule.png: rule is vouches, 3, friend: the chips "3" and "Friend" are drawn as chosen. The count is the real rule's; the friend context is a fixture.
- 04-admission-admitted.png: a member admitted, from the real admitted list; the row words are the app's own.
- 04-admission-refused.png: a refused row beside the admitted one. Fixture: the executor keeps no list of refused requests, so the real card shows admitted members only.

## 5. Guardians (not connected: fixed test data)

- 05-guardians-empty.png: no guardians yet. Not connected (fixed test data).
- 05-guardians-choosing.png: choosing guardians, in the identity window. Not connected (fixed test data).
- 05-guardians-choosing-refused.png: too few people chosen. Not connected (fixed test data).
- 05-guardians-queued.png: change queued, takes 7 days. Not connected (fixed test data).
- 05-guardians-pending.png: pending change with cancel. Not connected (fixed test data).
- 05-guardians-set.png: guardians set. Not connected (fixed test data).
- 05-guardians-request.png: a request to approve, in the settings page. Not connected (fixed test data).

## 6. Approve a recovery as a guardian (not connected: fixed test data)

- 06-approve-request.png: a recovery request, identity window. Not connected (fixed test data).
- 06-approve-approved.png: approved. Not connected (fixed test data).

## 7. Recover my identity (not connected: fixed test data)

- 07-recover-start.png: start, identity window. Not connected (fixed test data).
- 07-recover-waiting-approvals.png: waiting for approvals. Not connected (fixed test data).
- 07-recover-waiting-delay.png: waiting for the delay, with the notice that the old device can cancel. Not connected (fixed test data).
- 07-recover-new-words.png: the new 12 words, in the identity window only. The words are a plain test list. Not connected (fixed test data).
- 07-recover-recovered.png: recovered. Not connected (fixed test data).
- 07-recover-cancelled.png: cancelled. Not connected (fixed test data).
