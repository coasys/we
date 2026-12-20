# What the host keeps

Almost everything on screen can come from somebody else: a space's template, a theme, a seed's
white-labelled chrome, a whole app installed as data. The design goal is to let all of it
be customised except the few things that protect the person using it. This is the list of those
things, how each one is enforced, and what to do when adding to it.

The rule behind every entry is the same: **a protection only counts if it holds without the thing it
protects against cooperating.** None of these asks a template, a theme, a component or a module to
remember anything. Each is enforced at one chokepoint the host owns.

## The list

| What                       | Why it cannot be handed over                                                 | Where it is enforced                                                      |
| -------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **The password field**     | A field a template draws can keep what is typed and send it on               | `CredentialField`, `credential.ts`; `login`/`createAgent` are wiring      |
| **The safety prompts**     | A question drawn or covered by the thing it is asking about is worth nothing | `PROTECTED_SLOTS`, the prompt layer in `TemplateProvider`, `top-layer.ts` |
| **The way out**            | An interface can hide every exit, or hang the page while it renders          | `safeMode.ts`, `commitTemplate`, `allThemes`                              |
| **What a template may do** | The person decides what an installed template may reach, not its author      | `templateSurface.ts`                                                      |

The last is older than the others and has its own long docblock. The rest of this page is about the
first three.

## The password field

A sign-in screen can be redrawn: a seed replaces `core:bootScreen`, and an installed app can draw its
own (`bootScreen`). Drawing it is fine. Holding the password is not, and the attack needs nothing
exotic. A template's own field, bound to `$localState` with `"persist"`, survives in localStorage
after sign-in unmounts it, and once the agent is unlocked a `record.create` can write it into a
shared space.

So the field is the host's. A screen places `CredentialField` like any component and cannot replace
it or read it:

- **The value never becomes template state.** It goes to `credential`, a module that is not a store,
  prop or event, so no expression can see it.
- **No event carries it out.** `we-input`'s `input`, `change` and `keydown` carry the value or the
  key, and they bubble, so a wrapping node with an `onInput` would read every keystroke. Every input
  and key event stops at the field. A schema cannot attach a capturing listener, and the host's own
  gesture tracking listens in the capture phase, so neither is affected.
- **No action takes a password.** `weApp.session.unlock()` and `weApp.profile.completeAccountSetup(name)`
  read the held value. `login(password)` and `createAgent(password)` are host wiring, absent from
  every bag. An action that accepted a password as an argument would accept one a template's own
  field collected.

What a template gets is `onEdit` and `onSubmit`, which carry nothing, and two booleans:
`credentialEntered` and `credentialConfirmed`.

An app's sign-in screen must have the field, or it is a sign-in nobody can use: `judgeBundle`
refuses one without it, and the host keeps the screen it had. Placing WE's sign-in form
(`host.signIn.form`) counts, since the form holds the field, and is the usual way: the form's own
words change through its inputs, and nothing about the field is open to the screen placing it.

This does not stop a screen drawing a convincing fake field of its own and collecting what is typed
into it. It means that field cannot sign anybody in, so the person notices.

**Condition.** A redrawn sign-in screen is safe on the desktop partly because the menu bar, which
the operating system draws, is where the way out lives. On the web the way out is the address:
`?safe` is read before anything renders (`safeMode.ts`), and in safe mode the sign-in screen is the
deployment's own, whatever app this device last ran (`shared/bundles/brand.ts`). An installed app
drawing its own sign-in screen relies on that, so `?safe` must keep working before sign-in.

## The safety prompts

`core:consentPrompt`, `consentSecret`, `installPrompt`, `bundlePrompt`, `destructivePrompt`, `joinPrompt`,
`leavePrompt`, `creditsGate`, `screenSource` and `removeAccount` ask a person a question whose answer protects them. Three things
keep them the host's:

1. **Nothing can replace them.** The slot registry refuses `replace`, `remove` and re-`register` for
   anything in `PROTECTED_SLOTS`. A seed white-labels the rest of the chrome; it is refused these.
2. **Nothing can be drawn over them.** Modals live in the browser's top layer, which stacks by
   arrival rather than by `z-index`, so whatever enters last is on top. A template can open an
   overlay with nobody touching anything: `$setLocal` is not gated, and `onAnimationEnd` fires by
   itself. `@we/primitives/top-layer` wraps `showPopover` and `showModal` once, at boot. While the
   host holds the top layer, anything outside the holder that asks to enter waits until the hold is
   released, and an unshown popover is `display: none` in the meantime. Taking the hold also raises
   the holder's own popovers, because a template can raise a prompt and mount a sheet in the same
   handler.
3. **Nothing behind them responds.** The prompts render in a layer of their own after everything
   else. While one is open, that layer holds the top layer and the rest of the app is `inert`.

The prompt layer knows a prompt is open by looking at its own DOM, so **a new safety prompt is one
more id in `PROTECTED_SLOTS`** and gets all three.

What each prompt is waiting on is held in one place too: the host's prompts
(`app-shell/src/shared/stores/prompts.ts`), keyed by the same ids, built first in `composeStores` and
handed to each store that raises one. The members a dialog reads stay where they were
(`weApp.runtime.pendingConsent`, `weApp.templates.pendingInstall`, `weApp.chrome.pendingDestructive`, …),
and the store raising a prompt still decides when it is raised and what answering does; none of them
holds a prompt's state of its own. So the new id also gets its state there, and a test holds the two
lists to each other.

**A template does not ask first.** The host's delete prompt is in front of every destructive action
a space template runs, so a template's own "are you sure?" in front of one is a second question about
the same click. Call the action from the control; the validator warns about a `we-modal` that
confirms one. What the template's dialog used to say, the host says: `describeDestructive` writes the
question from the action and its arguments, never from the template. Taking back one's own post
(`core.deletePost`) is not destructive and is not asked about: it removes only what its author wrote,
and is refused when somebody else has built on the post. Chrome is judged without
this rule (`asHostChrome`): its bag has no host prompt in front of it, so its own dialog is the
only question.

**Joining asks too.** `navigation.joinSpace`, called by a stranger's template or app, waits on the
host's join prompt (`core:joinPrompt`), which names the space as the link resolves it and says that
joining shares who the person is with its members. Nothing changes until they agree, and a refusal
answers the template as a blocked action does. It is marked on the member (`joinPrompt` in
`templateSurface.ts`) and enforced where the bag is built, as the destructive prompt is, so no
caller can leave it out. WE's own join dialog and the marketplace join through the chrome bag, on
the press of WE's own button, and are not asked twice.

**Leaving unsaved work asks too.** A node's `leaveGuard` marks work a navigation would lose (a
form's draft lives in its node's locals, which die with the node). While one mounted guard says there
is something to lose, the router holds every navigation, Back included, and raises the host's leave
prompt (`core:leavePrompt`): the guard's own words, or the prompt's, with Stay the safe answer. The
template declares when to ask and nothing else; whether the prompt is up, and answering it, are the
host's, so a template cannot make its own question disappear. See `docs/spec/template/routing.md`.

**An empty balance on a paid host asks too.** A person signed in to a host that charges for use, with
no credits left, sees one screen, "Add credits to start" (`core:creditsGate`), in the prompt layer
above every dialog. Money is asked for there, so no template may draw, word or answer it; it has no
close button, and the ways out are to top up (which closes it by itself when the balance grows) or to
choose another host. Settings → Plan & usage can open the same screen at any time (`addCredits`); then
it is not required, so it also offers "Not now" (`dismissCreditGate`), and the host's own demand
(a zero balance) still raises it again without that button. `sessionStore.creditGate` is the one decision (`shared/connect/hostedAccount.ts`),
made over the backend's credits port (`BackendPorts.credits`), so a backend without one never raises it:
while it is set the name prompt does not open, while the host requires it no store's failure toast
is shown over it (`holdFailuresWhile` in `composeStores`), and the work a host refused for credits (the name publish,
the root and personal spaces) runs once more after it closes.
No other top-up screen exists in WE, so the two are never stacked. The screen is
schema data (`CreditsGate.schema.ts`), registered in `slotRegistry.ts` with the other safety prompts.

## The way out

Safe mode draws WE's own templates and themes in place of the chosen ones, for the tab, until
somebody leaves it. Nothing is changed or deleted. There are four ways in:

| Door                         | For                                                                       |
| ---------------------------- | ------------------------------------------------------------------------- |
| `?safe` on any address       | Anything. Read before the first template is committed.                    |
| Ctrl+Alt+Shift+S (⌘⌥⇧S)      | An interface that loads fine and offers no way out.                       |
| A render that never finished | A template that hangs or crashes the page. Needs nobody to know anything. |
| Help → Restart in Safe Mode  | The desktop app. It opens the `?safe` address.                            |

- **Decided once, before anything runs.** `decideSafeMode(platform)` reads the address, the tab's
  memory and the render record. `composeStores` asks it once, before the theme and template stores
  are built, and hands both the same answer, so they cannot disagree. An answer to be in safe mode
  is kept in the tab's session storage, so a reload stays in it. A `history.replaceState` from a
  template later cannot undo it.
- **The key** is heard on the window in the capture phase, before a focused field or a component
  stopping propagation can see it.
- **The render record** is written by `commitTemplate` before a template renders. It is cleared once
  the app has stayed responsive for `SETTLE_MS`, once the template is replaced, or when the page is
  left with JavaScript running. Only a page that hung or crashed leaves it behind. Records name
  their tab, so a second tab opened mid-render does not read the first one's render as a hang.
  Another tab's record counts only after `STALE_MS`, which also covers a desktop relaunch.
- **Enforced at the one door for each.** `commitTemplate` is the only way a schema becomes the live
  template, and every theme id resolves through `allThemes`. In safe mode the first commits the
  bundled template in place of anything else, and the second lists only the built-in themes. The
  settings page still lists custom themes, so they can be deleted from safe mode.

**Leaving** goes back to what was chosen, unless the agent picks another app on the way out —
the banner offers one when there is more than one app to be in (`weApp.templates.leaveSafeModeInto`).
An app can be the problem, one that hides every way out or does not finish loading, and leaving into
it again would only reopen it. The device's reload snapshot is dropped as the choice is written, so
the first frame after leaving cannot be the app just left.

On the web the address bar is the one piece of the window a page cannot draw over. On the desktop it
is the menu bar. Both doors lead to the same `?safe` address.

## Adding to the list

Before adding a protection, ask who would have to cooperate for it to hold. If the answer is a
template, a component or a module, it does not hold yet. Find the one place everything has to pass
through, which may be a registry, a commit, a prototype method or an event phase, and enforce it
there. Then prove it by planting the fault the protection exists for and running the real thing:
each test in `topLayer.browser.test.ts`, `credentialField.test.tsx` and `safeMode.test.ts` was
checked to fail with its mechanism removed.
