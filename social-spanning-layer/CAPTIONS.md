# Captions

Every picture wears Coasys Glow. Names are test names, one cast for all screens: Ana (the owner and the
newcomer), Ben, Cy, Eli, Gus (people she knows), Dee (met 2 days ago). The page frames (people, lists, QR
code) are drawn by the real schema over fixed store values: the browser harness has no connection to an
executor. "Real-run words" means the fixture repeats what a real executor answered in the run of
`packages/app-shell/tests/browser/realExecutor/realOutcomes.ts` (five executors, one identity store and one
link server) at the earlier pin 4f3a8ad41, put through the app's own `relationshipMembers` code. That run
does not start at cfcc19795 (its test languages need a fresh build), so these pictures were taken without
it. "Not connected" means the screen shows fixed test data from `guardianFlows.notConnected.ts` or
`guardianTransport.notConnected.ts`.

Width is 1280 unless the name ends in `-390` (a phone).

## 1. Make a relationship credential in person

- 01-credential-start.png, 01-credential-start-390.png: my code (QR) and a Copy code button; the code text itself is not shown. Page fixed test data. Executor made the real code format; the code shown is a fixture.
- 01-credential-waiting.png, 01-credential-waiting-390.png: waiting for the other device. Fixed test data.
- 01-credential-done.png, 01-credential-done-390.png: credential made with "Ben". The real run made a credential (context friend); the name is a test fixture.
- 01-credential-refused.png, 01-credential-refused-390.png: code ran out. Fixed test data (the executor's expiry is 300 seconds, so a real expiry needs a five-minute wait).
- 01-credential-refused-key.png, 01-credential-refused-key-390.png: their key is no longer valid. Fixed test data (a real refusal needs a revoked device key).
- 01-credential-refused-own.png, 01-credential-refused-own-390.png: scanning my own code. Real-run words (refusal `vrc-self`).

## Pin note (ad4m cfcc19795)

Every picture was taken at this pin. In the app, the people list reads from `credentialRecord.notConnected.ts`: credentials kept in memory for one session, because WE has no path to the identity's private record yet. The executor still makes and checks each credential. The pending changes in Settings are read from `identity.status` in the app. Every picture here uses fixed test data.

## 2. People I know

- 02-people-empty.png: nobody yet. Fixed test data.
- 02-people-list.png: four people with contexts. Fixed test data.
- 02-people-checked.png: check results. "Checks out" is what the real run answered for a real credential; "no longer counts" (Gus) is a fixture.

## 3. Join a space by vouches (newcomer)

- 03-join-asking.png, 03-join-asking-390.png: the gate before asking. The rule is said once, to the newcomer. The rule (3 vouches, friend) and the 2 known people are fixtures.
- 03-join-sending.png, 03-join-sending-390.png: asking the members. Fixed test data.
- 03-join-refused.png, 03-join-refused-390.png: refused, "2 of 3 vouches counted", said once. Real-run words (a refused join).
- 03-join-admitted.png, 03-join-admitted-390.png: admitted, "Members vouched for you." Real-run words (an admitted join).

## 4. Space admission, the members' view

- 04-admission-open.png: rule open. Fixed test data (the real run set the open rule and it was accepted).
- 04-admission-rule.png: rule is vouches, 3, friend: the chips "3" and "Friend" are drawn as chosen. Fixed test data.
- 04-admission-admitted.png: Ana admitted; the row words are the app's own. Fixed test data.
- 04-admission-refused.png: a refused row (Dee) beside the admitted one. Fixture: the executor keeps no list of refused requests, so the real card shows admitted members only.

## 5. Guardians (not connected to the identity client: fixed test data)

The screens in this part are drawn from `guardianFlows.notConnected.ts` (Settings) and `guardianTransport.notConnected.ts` (identity window). Both say so in their file names. A person whose credential is younger than the change delay is shown as not yet eligible, with the reason.

- 05-guardians-empty.png: no guardians yet. Not connected (fixed test data).
- 05-guardians-choosing.png, 05-guardians-choosing-390.png: choosing guardians, in the identity window. Three people can be chosen. The fourth (Dee) can't, because the credential is 2 days old and the delay is 7. Not connected (fixed test data).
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
- 07-recover-waiting-approvals.png, 07-recover-waiting-approvals-390.png: waiting for approvals. Each guardian who has not approved gets one ask: a QR code and a Copy code button (a fresh nonce and the share key of the recovery). The code text shows only when the copy fails. The code is made up and opens nothing. Not connected (fixed test data).
- 07-recover-waiting-delay.png: waiting for the delay, with the notice that the old device can cancel. Not connected (fixed test data).
- 07-recover-new-words.png: the new 12 words, in the identity window only. The words are a plain test list. Not connected (fixed test data).
- 07-recover-recovered.png, 07-recover-recovered-390.png: recovered, and what the record holds again (3 people you know, 3 guardians). Not connected (fixed test data).
- 07-recover-cancelled.png: cancelled. Not connected (fixed test data).

## 8. The custody service's screens (Electron)

On the Electron app the identity window runs these screens from the custody service (`ad4m-custody`), which holds the record and the 12 words. The pictures come from the preview with fixed test data: the codes are made up and open nothing.

- 08-guardians-handovers.png, 08-guardians-handovers-390.png: after choosing guardians, one code for each guardian to give in person (a QR code and Copy code), and the recovery card to keep.
- 08-guardian-enter-share.png: a guardian keeps the code the person gave them.
- 08-guardian-share-kept.png: the code is kept.
- 08-guardian-enter-ask.png: a guardian enters the ask the recovering computer shows.
- 08-guardian-approval-code.png, 08-guardian-approval-code-390.png: approved, with the approval code to give back.
- 08-recover-enter-identity.png: a recovery starts from the identity.
- 08-recover-waiting-entry.png: waiting for the guardians, with a field for each approval code they give back.
