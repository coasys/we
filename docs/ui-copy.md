# UI copy

How the words in WE are written: every title, sentence, button, label and message a person reads, in the schema templates, the identity window, the app and the phone app. `pnpm copy:check` enforces the term list below; the rest is for the writer and the reviewer. The sister repository `coasys/identity-services` keeps the same guide for the identity site, so a word means the same thing on both.

## Rules

1. **Tell the person what to do, not how the system works.** "Enter your recovery phrase" beats "The recovery phrase is verified against the key log".
2. **Buttons are verbs of 1 to 3 words.** "Continue", "Remove device", "Try again". No colon in a button label.
3. **Titles are 2 to 6 words.** They name the screen ("Linked devices") or ask its one question ("Is this your phone?").
4. **One idea per sentence** in a description. Two ideas, two sentences.
5. **An error says what happened and what to do.** No blame ("you entered a wrong code"), and no "please", "sorry", "oops" or "invalid". Say what is wrong instead: "That code has expired. Ask for a new one."
6. **Say the consequence of a permanent action plainly**, next to the button: "This phone can’t sign in again. You can’t undo this."
7. **Everyday verbs.** "Use", "check", "choose", "save"; not "utilise", "verify", "select", "persist".
8. **Sentence case.** No full stop on titles, buttons or menu items. Sentences keep theirs.
9. **Contractions.** "can’t", "didn’t", "isn’t", "you’re".
10. **No "we" in errors.** The error is about what the person sees, not about us.
11. **No internals in UI strings:** store, key log, offer, claim, node, executor, vouch, RPC names, file names of logs.
12. **No colon chains** ("Step: Next: Go"), **no em dashes** (use a full stop), **no "X, not Y" slogans**, **no puffery** ("simply", "seamlessly", "powerful"), **no capitals for emphasis**.

## Terms

| Use                                                                                                                                      | Never                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Recovery phrase.** "12 words" only in an instruction ("Enter the 12 words from your paper") and in the word counter ("3 of 12 words"). | "12 words" as a noun ("your 12 words"), mnemonic, seed phrase |
| **Master key.** "Replace master key", "Master key replaced".                                                                             | rotate, rotated, rotation                                     |
| **Identity**, the product noun in WE settings and the identity window.                                                                   | account, profile, login (for the thing the person owns)       |
| **Continue**                                                                                                                             | "Go on", "Proceed"                                            |
| **Restore**                                                                                                                              | "bring back", "brings back"                                   |
| **Remove** a device you still have                                                                                                       | delete, unlink                                                |
| **Lock out** a lost or stolen device                                                                                                     | cut off, revoke (for a device or a key)                       |
| **Host**                                                                                                                                 | node                                                          |
| **Do everything in your name** / **Sign in as you**                                                                                      | "act as you", "counts as you"                                 |
| **Coasys**, the background service that runs the app’s data                                                                              | executor, node                                                |
| **Linked devices**                                                                                                                       | "counts as you", "your keys"                                  |

"Revoke" stays for what is not a device: an invite ("Revoke invite") and an app’s access ("Revoke access"). "Rotate" stays for a picture or an object in an editor or on a canvas ("Rotate image"). "Unlink" stays for a hyperlink in the editor. "Node" stays for a node of the graph (see "What it reads").

## Before and after

From the copy pass of commits `138a5ebb7` and `a957ba484` in this repository’s history, and the strings the first run of the check found.

| Before                                                                            | After                                                                           |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Rotate master key                                                                 | Replace master key                                                              |
| Devices not revoked yet                                                           | Devices not locked out yet                                                      |
| To remove this phone, use another linked device.                                  | To lock out this phone, use another linked device.                              |
| Revoked d2 / Unlinked d2                                                          | Locked out d2 / Removed d2                                                      |
| Still has your master key. Rotate it to lock this device out.                     | Still has your master key. Replace your master key to lock this device out.     |
| Enter your 12 words.                                                              | Enter your recovery phrase.                                                     |
| Write down these 12 words in order. Only you see them, and only now.              | Write these words down in order. They’re shown only once.                       |
| Paste the invite link, or its code, that the host gave you. You opened {address}. | Paste the invite link or code from the host at {address}.                       |
| That device will be able to act as you. Only continue if you trust it.            | It can then do everything in your name. Only continue if you trust it.          |
| It acts as you in this space only.                                                | It does things in your name in this space only.                                 |
| This phone will sign in at {origin} with its device key.                          | This phone signs in to {origin} as you.                                         |
| This phone can’t unlink itself from here.                                         | This phone can’t remove itself from here.                                       |
| Restart the node now                                                              | Restart host                                                                    |
| Needs your node to be reachable when this computer sleeps.                        | Needs your host to be reachable when this computer sleeps.                      |
| Restart the executor to apply.                                                    | Restart Coasys to apply.                                                        |
| Bring back                                                                        | Restore                                                                         |
| The chat was refused access — it reached for something this account may not use.  | The chat was refused access. It reached for something this account may not use. |

## The check

```sh
pnpm copy:check   # scans the places a person reads, exits 1 on a forbidden phrase
pnpm copy:test    # the check's own tests
```

CI runs both in the Checks job, beside the docs check. A finding looks like `packages/templates/shell/src/HostMode.schema.ts:253: "Node" -> host`. The forbidden phrases are matched as whole words and without regard to case:

| Phrase                                                                                                            | Write instead                                 |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Go on                                                                                                             | Continue                                      |
| proceed                                                                                                           | Continue                                      |
| node, nodes                                                                                                       | host                                          |
| please                                                                                                            | (drop it)                                     |
| invalid                                                                                                           | say what is wrong                             |
| act as you, acts as you                                                                                           | do everything in your name, or sign in as you |
| counts as you, count as you                                                                                       | your devices                                  |
| bring back, brings back                                                                                           | restore                                       |
| 12 words (as a noun)                                                                                              | recovery phrase                               |
| mnemonic, seed phrase                                                                                             | recovery phrase                               |
| rotate, rotated, rotates, rotation                                                                                | replace                                       |
| executor, executors                                                                                               | Coasys                                        |
| unlink, unlinked, unlinking, in a string that also names a device, phone, computer, key, host, identity or master | remove                                        |
| revoke, revoked, revoking, in a string that also names a device, phone, computer, key, host, identity or master   | lock out                                      |
| — (em dash), in the paths listed under "The em dash"                                                              | a full stop                                   |
| `: ` in the label of a button                                                                                     | a verb of 1 to 3 words                        |

"12 words" passes after an instruction verb ("Enter the 12 words", "Write the 12 words") and in "N of 12 words". "Have" and "check" do not count: "You have 12 words" is a finding. "Rotate" passes next to a picture word (image, photo, canvas, degrees, clockwise, shape and the like).

### What it reads, so that it rarely cries wolf

WE has many strings that are not words for a person: CSS, ids, event names, RPC names, log lines, test ids, prompts for the AI. The check reads **user-visible strings only**, in these places:

- `packages/templates` (the schema templates, kit, views and cartridges), `packages/identity-portal/src`, `packages/app-shell/src`, `apps/we-mobile/src` and `apps/we-web/src`. Files that are tests, stories, type declarations or generated, and the folders `tests`, `fixtures`, `dist` and `node_modules`, are not read. The sample content of the demo spaces (`packages/templates/cartridges/src/examples`) is data a template shows, not the product’s words, and is not read.
- Parsed with the TypeScript compiler API, so comments, regular expressions and property names are never strings to it. A string or template literal (its text parts, `${}` left out) is read when it is
  - JSX text, or the value of a UI attribute of a JSX element (`title`, `label`, `placeholder`, `aria-label`, `alt`, `description`, `hint`);
  - the value of a UI property of an object, or an item of a schema node’s `children`, which is how the schema templates carry their words; one word is enough there (`children: ['Proceed']`); the properties are the ones above and `sub`, `subtitle`, `message`, `text`, `summary`, `caption`, `detail`, `lead`, `tooltip`, `heading`, `confirmLabel`, `cancelLabel`, `emptyText` and `helperText`;
  - an argument of a UI call (`setError`, `setStatus`, `failed`, `toast`, `showToast`, `alert`, `confirm`, `settingRow`, `hint`, `heading` and any `...Button(...)` helper), when it has a space or is one capitalised word, so that `rowButton('Remove', ...)` is read and `'weApp.devices.unlink'` is not;
  - the words inside the quotes of a `$` expression of a schema (`$: "open ? 'Hide' : 'Details'"`): the expression is code, its quotes may hold words, and they are read as the place the expression sits in (`{ $: "ready ? 'Proceed' : 'Continue'" }` in `children` or `label` is read word by word), except a value on either side of `==` or `!=`, which is compared and never shown (`status == 'invalid'`);
  - or a sentence anywhere else: two or more words, starting with a capital letter or digit, of letters and ordinary punctuation.
- A string is **not** read when it sits in a quiet call (any call on `console`, `new Error(...)`, `emit`, `postMessage`), or in a property that names a machine thing (`id`, `class`, `style`, `testId`, `query`, `prompt`, `href`, `src`, `role`, `type`, `$invoke`, `interpretationHint`). Ids, event names, css values, urls, paths and comparisons are not sentences, so they are not read anywhere else either.

An error thrown with `new Error(...)` is not read, because most of them go to a log. When one reaches a screen, pass it through `userMessage` or a UI call so that it is read.

### The em dash

The em dash rule applies to the identity, device and first-run surfaces and the app’s components: `packages/identity-portal/src`, `apps/`, `packages/app-shell/src/frameworks/`, `packages/app-shell/src/shared/identityRows.ts`, `packages/templates/shell/src/IdentitySettingsPages.ts`, `packages/templates/shell/src/appSettings/` and `packages/templates/cartridges/src/coasys/` (the list is `EM_DASH_PATHS` in `scripts/copy-check.mjs`). The long prose elsewhere (about pages, vocabulary help, showcase templates) has about two hundred dashes and is reworded as each page is next edited; when a folder is clean, add it to the list. Every other rule applies everywhere in scope.

### The escape and the pending list

When a string must keep a forbidden phrase (a node of the graph, a quoted source path, a quoted error from another system), put `// ui-copy-ignore` on its line or alone on the line before it (`{/* ui-copy-ignore */}` in JSX), with the reason. A run of strings that share a reason sits between `// ui-copy-ignore-start` and `// ui-copy-ignore-end`. Use it rarely; reword instead.

`SKIP_FILES` in `scripts/copy-check.mjs` lists the sample content above and, after it, files whose strings are being reworded in another change and still say "node". The files are not a licence: delete the line when that change lands. A toast (any call on a receiver whose name has "toast" in it: `toasts.error(...)`, `toastService.info(...)`) is a UI call, so even one word is read; only `console` calls are quiet.

### What it cannot judge

**Colon chains, tone, sentence length, title length, contractions and "X, not Y" slogans are left to review.** The one colon rule it can test, a colon in a button label, is checked: in a `button(...)` helper, in the text or `label` of a `we-button` in JSX, and in the `children` or `props.label` of a `we-button` schema node (with the quotes of a `$` expression there).
