# Host contracts: session

How a template meets **signing in**: a requirement every host has, met at one of three depths. The
template chooses the depth by what it places and reads. The host meets every depth it lists, and the
outcome is the same whichever is chosen.

> **Why depths.** Sign-in is the one screen every app has and every backend does differently: a
> password, a passkey, a hosted provider, a wallet. One fixed model of it (the members WE's own
> screen reads) fits WE's backends and no other. Drawing it only as a host part means an app can
> never look like itself at its own front door. A described step (fields, actions, a message) is the
> middle: the host decides what is asked, the template decides how it looks.

## The requirement

| Term        | Meaning                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Outcome** | The person is signed in to an account (the session is `ready`), or the attempt is abandoned and the screen stays.               |
| **States**  | `starting`, `waitingOnPerson`, `unlock`, `create`, `preparing`, `settingUp`, `setUpAi`, `switching`, `failed`, `ready` (below). |
| **Learns**  | Which state the session is in, what the current step asks for, and why the last attempt failed. Never a secret.                 |

A template MUST NOT read, hold or forward a credential. A credential field is always the host's own
protected piece ([Safety: protected pieces](../template/safety.md#protected-pieces)), placed by the
template and filled by the person; what was typed reaches the host and nothing else.

## The three depths

```
  requirement: sign-in
  ├─ whole    { type: '$part', props: { id: 'host.signIn.form' } }: the host draws it its own way
  ├─ steps    session.signIn describes the current step as data; the template draws it
  └─ redraw   session.signInStep and the host's own members: one model of sign-in
```

**Whole.** The template places the host part and draws nothing of sign-in itself. Every host that
offers sign-in offers this depth.

**Steps.** The host describes the current step as data, in the shape below, and the template draws
it in its own style and answers it through `session.submitSignIn`. The description is the same shape
whatever the backend asks for, so a template written against it works on a host whose sign-in is
nothing like WE's.

**Redraw.** The template reads `session.signInStep` and draws each state itself, calling the host's
own actions. This depth ties a template to one host's model of sign-in, and is listed so a host's
own screens can be written as templates; a template meant to travel uses the steps depth.

## The described step

`session.signIn` answers one object:

| Key       | Value                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| `step`    | The state, as `session.signInStep` answers it.                                                                        |
| `title`   | A heading for the step, in the host's words.                                                                          |
| `message` | A sentence under it, or `''`.                                                                                         |
| `fields`  | What the step asks for, in order: each a **form row** (below).                                                        |
| `actions` | What the person can do: each `{ id, label, primary }`. `primary` marks the one that answers the step; at most one is. |
| `error`   | Why the last attempt failed, in the host's words, or `''`.                                                            |
| `busy`    | `true` while an answer is being acted on: a template disables its actions.                                            |
| `part`    | A host part to place for what the step asks that is not fields (a choice only the host can draw), or `''`.            |

A **form row** is a record form's row ([`recordForm`](../host-functions/catalogs.md)), so a template
that draws record forms draws sign-in with the same fragment: `id`, `name`, `label`, `control`,
`required`, `rules`, `options`, `placeholder`, `accept`, `initial`. Two controls are sign-in's own:

| `control`    | Drawn as                                                                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `credential` | The host's credential field, the element `CredentialField` this contract brings (below), placed with `purpose` (`current` to prove, `new` to set). Its value never reaches the template. |
| `image`      | A picture chosen by the person, held by the host as a file token, as a `file` control with `accept: 'image/*'`.                                                                          |

A step with no fields and no actions is a wait (`starting`, `settingUp`, `switching`): a template
shows `title` and `message` and that something is happening. `waitingOnPerson` is the wait that is on
the person, in a window of their own that the connector opened: its `title` names the window, and it
has one action, `startAgain`, which forgets the remembered connection and reloads.

## The credential field

The contract brings one element, so that a credential is typed where only the host can read it:

| Prop       | Meaning                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------- |
| `purpose`  | `current` to prove who the person is, `new` to set a credential.                            |
| `onSubmit` | Fired when the person finishes typing (Enter), with nothing: the value stays with the host. |

`{ type: 'CredentialField', props: { purpose: { $: 'row.purpose' } } }` draws it. Placing it names
this contract as writing one of its members does: a template that says what it needs of a host
lists `session` in `requires.contracts`, and a host without the contract refuses the template rather
than drawing a field nobody reads. It is not an element of the core catalog.

## Answering a step

`session.submitSignIn(action, values)` answers the current step with the action's `id` and the values
of its non-credential fields, by `name`. It ends as every action does
([How an action ends](../template/handlers.md#how-an-action-ends)): `done` once the host has acted
on it, `refused` with a `why` when it could not (`no-step` when the step has changed since, `invalid`
for a value the step refuses, `failed` when the host tried and could not), and the described step changes to say what comes
next. The credential is read by the host from its own field, never from `values`.

## Members

| Member                                 | Kind   | Group     | Loads | Meaning                      |
| -------------------------------------- | ------ | --------- | ----- | ---------------------------- |
| `session.signInStep`                   | state  | `session` |       | The state the session is in. |
| `session.signIn`                       | state  | `session` |       | The current step, described. |
| `session.submitSignIn(action, values)` | action | `session` |       | Answer the current step.     |

Contract id `session`, version `0.2.0`. A host's own sign-in members (accounts on this
device, switching, the AI step's choices) stay in its own namespace (`weApp.session` in WE).

---

Implemented by: [`signInFlow.ts`](../../../packages/app-shell/src/shared/signInFlow.ts) (the described
step), [`SessionStore.ts`](../../../packages/app-shell/src/shared/stores/SessionStore.ts)
(`submitSignIn`), [`signInSteps.ts`](../../../packages/templates/kit/src/we/signInSteps.ts) (a
template drawing the steps depth).
Pinned by: `session.read-signed-in`, `session.answer-a-step-that-moved-on`;
[`signInFlow.test.ts`](../../../packages/app-shell/tests/signInFlow.test.ts),
[`sessionStore.test.ts`](../../../packages/app-shell/tests/sessionStore.test.ts).
