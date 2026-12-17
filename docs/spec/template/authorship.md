# Template format: authorship

Who made a piece of work, as something a host can check rather than a claim it has to take. A
bundle's `author` is what the file says about itself. Its `authorship` is the part a host can
verify: a hash of the content, and a signature over that hash by a key.

> **Why.** Grants follow authorship ([Safety](safety.md#capability-grants)). If authorship is only
> what a file says, a stranger can say they are anybody. A signature makes "the same author as last
> time" a fact a host can check on its own, on any backend, without asking the place the file came
> from.

## The field

A bundle MAY carry `authorship`:

```json
{
  "authorship": {
    "v": 1,
    "hash": "<SHA-256 of the content, lowercase hex>",
    "key": "did:key:z6Mk…",
    "signature": "<Ed25519 signature, base64url without padding>"
  }
}
```

| Key         | Value                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v`         | REQUIRED. `1`, the format of this field. A host reads a `v` it does not know as unverified.                                                                            |
| `hash`      | REQUIRED. SHA-256 of the work's [canonical content](#the-content), lowercase hexadecimal.                                                                              |
| `key`       | REQUIRED. The signing key, as a [`did:key`](https://w3c-ccg.github.io/did-method-key/) for an Ed25519 public key (multicodec `0xed01`, multibase base58btc).           |
| `signature` | REQUIRED. An [Ed25519](https://www.rfc-editor.org/rfc/rfc8032) signature over the UTF-8 bytes of `we-authorship:v1:` followed by `hash`, in base64url without padding. |

`authorship` MAY also carry `digest`. Absent, the signature is over the bytes above. `"sha-256"`
means the signature is over the SHA-256 of those same bytes, for a key that signs only digests (a
backend whose agent key hashes every message before signing it). A host reads any other value as
unverified: a scheme it does not know is never guessed at.

The field is additive to every bundle format: a host that does not read it installs the bundle as
unverified, and a signed bundle stays readable by any host that reads its `formatVersion`.

### The content

The content is the work without its `authorship` key, written as canonical JSON: object keys in
code-unit order, members whose value is `undefined` left out, an `undefined` array item written
`null`, and every value otherwise as `JSON.stringify` writes it. The same content therefore always
hashes the same, however it was saved or reordered.

The signature is over `we-authorship:v1:<hash>` rather than the hash alone, so a signature made for
this can never be replayed as a signature over anything else the same key signs.

## Levels

A host reads every piece of work it installs at one of three levels, and decides trust by the level
alone, never by `author`:

| Level              | When                                                                                                           | What it earns                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `signed`           | The work carries `authorship`, its `hash` is the content's, and `signature` checks against `key`.              | Grants agreed for the key follow it on any host: an update signed by the same key is the same author's. |
| `backend-attested` | The work is unsigned, and the host says it was made here: the backend that stored it vouches for who wrote it. | Trusted in this space only. Nothing follows it elsewhere.                                               |
| `unverified`       | Anything else: unsigned work from outside, or work whose `authorship` fails any check.                         | The base space tier, labelled as unverified on the install screen, whatever the file claims.            |

A host MUST NOT lift work whose `authorship` fails to `backend-attested`: a signature that fails is a
reason for less trust, not a neutral absence. Where a signature fails, the host SHOULD say why (changed
after signing, a key it cannot read, a signature that does not match) in its own words.

Verifying is pure cryptography (SHA-256 and Ed25519), so every host can do it. Signing needs a key: a
backend that has one lends it through its optional `signer` port, and a host exporting a bundle
signs it when one is there. A backend without one exports unsigned bundles, which install as
unverified.

## The install lock

A host records what each install was, beside what was agreed for it: the work's `id`, its `version`,
its `hash`, its level and, for `signed`, its `key`. An update is the same author's only when its key
is the lock's key; a different key, or a drop from `signed` to anything less, is shown as a new
install, with everything it asks for listed as new. The same `hash` again changes nothing, whatever
its version says.

Every template a bundle installs carries the lock in its `source` (`bundle`, `version`, `piece`, and
the bundle's `hash` and `key`), so wherever a piece is copied (a section copied into a space for its
members, say) the copy records what was installed and by whom. A space therefore holds its own lock,
one entry per piece it holds, without a list kept anywhere else.

### What a space can agree to

Grants beyond the space tier are all about the person: their other spaces, their account, their
library, their clipboard. A space cannot agree to those on its members' behalf, so a space's lock
records provenance and never lifts what a template is drawn with. Work that needs more than the space
tier asks each person, as an app does.

## Conformance

`authorship.json` holds the cases: `{ id, note, work, attested?, expect: { level, hash, key?, problem } }`.
A host checks `work` as it stands in the file, told it was made here when `attested` is true, and
answers `level`, the content's `hash` and, for `signed`, the `key`. `problem` says only whether the
host reports a reason; its wording is the host's own. The works are signed as the file is recorded,
with fixed seeds, which an implementation never needs.

Pinned by: `authorship.signed`, `authorship.signed.key-order`, `authorship.signed.other-author`,
`authorship.signed.digest`, `authorship.digest.unmarked`, `authorship.unknown-digest`,
`authorship.changed`, `authorship.wrong-key`, `authorship.bad-signature`,
`authorship.unknown-key-kind`, `authorship.unknown-version`, `authorship.unsigned`,
`authorship.attested`, `authorship.attested.signed`, `authorship.attested.broken`.

---

Implemented by: [`authorship.ts`](../../../packages/schema-system/shared/src/authorship.ts) (hashing,
signing and checking), [`conformance/src/authorship.ts`](../../../packages/schema-system/conformance/src/authorship.ts)
(the cases).
