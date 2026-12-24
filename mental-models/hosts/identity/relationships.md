# Relationships

Two app-shell stores show what a person's identity does with other people. `PeopleStore` makes and lists relationship credentials and runs the vouches that a space asks for. `GuardianStore` shows the guardians, the change that waits and the requests to approve. Settings, the space settings and the join gate draw them from schemas.

**Why:** A credential is made by two people who are together, and the executor checks both keys. So the screens only carry the sealed text from one device to the other (a QR code or a pasted code). The executor holds every key, so the stores hold no secret. The 12 words of a recovery appear only in the identity window, never in the main window.

**Parent:** [Identity](README.md)

<details><summary>How it works</summary>

1. `PeopleStore` reads `IdentityPort.credentials` and makes a row for each person (`personRows`). `check(id)` asks the executor whether a credential still counts, and the row says valid, or that a device was removed.
2. Making a credential has four steps in `step`: `offer`, `waiting`, `done` and `refused`. `startExchange()` asks for a code (`credentialOffer`). `submitCode()` proposes against the other person's code (`credentialPropose`) or receives a reply (`credentialReceive`). When the executor refuses a step, the store keeps its words in `refusal` and the step is `refused`.
3. A space can ask for vouches. `PeopleStore` reads the rule of the space the person opens (`admissionRule`) and, when the person is not yet a member, `admissionNeeded` is true. The gate (`spaceGate/vouches.ts`) asks the executor to admit the person (`requestAdmission`) and shows the answer in `admissionState` (`sending`, `refused` or `admitted`) with its reason. The gate stays on screen after `admitted` until the person chooses Continue (`continueIntoSpace()`).
4. The creator of a space sets the rule in the space settings (`SpaceAdmissionCard`): open, or a number of vouches in one context (`setRuleOpen()`, `setRuleVouches()`). Only the creator can set it.
5. `GuardianStore` reads `GuardianPort`: `guardians`, `pending`, `requests`. `choose()`, `approve()` and `recover()` ask for a change. The settings page (`guardiansPage`) draws the list and the change that waits. A person picks guardians, approves a recovery for someone else, or recovers an identity in the identity window, with these screens: `guardians-choose`, `guardians-queued`, `recovery-request`, `recovery-approved`, `recover-start`, `recover-waiting`, `recover-delay`, `recovered` and `recover-cancelled`. The waiting screen says that a device the person still holds can cancel until the time ends. The new 12 words use the `show-words` screen of the identity window.
6. The executor has calls for credentials and admission (`identity.vrc*`, `neighbourhood.*Admission`). It has no call for guardians or recovery, so `createNotConnectedGuardianPort` (`guardianPort.notConnected.ts`) answers `GuardianPort` with fixed test data, and `createNotConnectedGuardianTransport` (`guardianTransport.notConnected.ts`) does the same for the identity window. The custody service sends none of the guardian screens, and the hosts' allow-lists of steps do not include them.
7. `packages/identity-portal/preview` builds a page that opens the identity window on one guardian screen (`?screen=<name>`), so a picture of each can be taken (`tests/browser/identityPreviewShots.mjs`).

</details>

<details><summary>Where in the code</summary>

- [PeopleStore.ts](../../../packages/app-shell/src/shared/stores/PeopleStore.ts), [GuardianStore.ts](../../../packages/app-shell/src/shared/stores/GuardianStore.ts), [peopleRows.ts](../../../packages/app-shell/src/shared/peopleRows.ts), [qrSvg.ts](../../../packages/app-shell/src/shared/qrSvg.ts).
- [relationships.ts](../../../packages/backend-system/shared/src/relationships.ts): the view types and `GuardianPort`. [relationshipMembers.ts](../../../packages/backend-system/ad4m/src/relationshipMembers.ts): the `IdentityPort` members for credentials and admission. [guardianPort.notConnected.ts](../../../packages/backend-system/ad4m/src/guardianPort.notConnected.ts).
- [PeopleSettingsPages.ts](../../../packages/templates/shell/src/PeopleSettingsPages.ts), [SpaceAdmissionCard.ts](../../../packages/templates/shell/src/spaces/SpaceAdmissionCard.ts), [spaceGate/vouches.ts](../../../packages/templates/shell/src/spaceGate/vouches.ts).
- [guardianTransport.notConnected.ts](../../../packages/identity-portal/src/guardianTransport.notConnected.ts), [preview/](../../../packages/identity-portal/preview/).
- The `IdentityPort` contract: [Backend contract](../../data/backend/README.md).

</details>
