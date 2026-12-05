//! The secret channel: field values that never reach the template or the
//! FFI tree — the `CredentialField` rule (`docs/architecture/
//! protected-pieces.md`) carried onto native. Values sit in [`Zeroizing`]
//! and are wiped on clear, on unmount, and when the session drops.
use std::collections::{HashMap, HashSet};

use we_expr::Value;
use we_template::StoreBag;
use zeroize::Zeroizing;

/// Which half of a `purpose: "new"` field a write is for.
#[derive(Debug)]
pub(crate) enum SecretField {
    /// The password itself.
    Value,
    /// The repeat — only the equality ever becomes visible.
    Confirmation,
}

/// The template-visible booleans for one field — what the web's
/// `credential` object exposes (`credential.ts`), mirrored onto
/// `sessionStore.credentialEntered`/`credentialConfirmed`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, uniffi::Record)]
pub struct SecretFlags {
    /// Something has been typed — what a submit button is gated on.
    pub entered: bool,
    /// A new password, typed twice and the same both times.
    pub confirmed: bool,
}

/// One field's held value (and its confirmation, for `purpose: "new"`).
#[derive(Debug, Default)]
pub(crate) struct SecretEntry {
    value: Option<Zeroizing<String>>,
    confirmation: Option<Zeroizing<String>>,
}

impl SecretEntry {
    fn set(&mut self, field: SecretField, value: Zeroizing<String>) {
        match field {
            SecretField::Value => self.value = Some(value),
            SecretField::Confirmation => self.confirmation = Some(value),
        }
    }

    fn flags(&self) -> SecretFlags {
        let entered = self.value.as_ref().is_some_and(|v| !v.is_empty());
        SecretFlags {
            entered,
            confirmed: entered && self.value == self.confirmation,
        }
    }
}

/// The session's held secrets, by node id.
#[derive(Debug, Default)]
pub(crate) struct Secrets {
    entries: HashMap<String, SecretEntry>,
}

impl Secrets {
    pub(crate) fn set(&mut self, node: &str, field: SecretField, value: Zeroizing<String>) {
        self.entries
            .entry(node.to_string())
            .or_default()
            .set(field, value);
    }

    /// Forget one field's value — the web's `credential.clear()`.
    pub(crate) fn clear(&mut self, node: &str) {
        self.entries.remove(node);
    }

    pub(crate) fn flags(&self, node: &str) -> SecretFlags {
        self.entries.get(node).map_or(
            SecretFlags {
                entered: false,
                confirmed: false,
            },
            SecretEntry::flags,
        )
    }

    /// Read-and-wipe — the consuming action's path (a future host's
    /// `sessionStore.unlock`). Nothing on the FFI surface returns a value;
    /// the FFI verb is [`crate::WeSession::take_secret`]'s bool.
    pub(crate) fn take(&mut self, node: &str) -> Option<Zeroizing<String>> {
        self.entries.get_mut(node)?.value.take()
    }

    /// Fields absent from the last resolved tree forget what they held —
    /// the web clears the credential when the field unmounts.
    pub(crate) fn retain_live(&mut self, live: &HashSet<String>) {
        self.entries.retain(|id, _| live.contains(id));
    }

    /// Publish the template-visible booleans — a host-member write bumps
    /// the data revision, waking the frontend exactly like a store write.
    /// `sessionStore` sees one credential at a time on the web, so the
    /// flags aggregate across fields.
    pub(crate) fn publish(&self, bag: &StoreBag) {
        let (mut entered, mut confirmed) = (false, false);
        for entry in self.entries.values() {
            let flags = entry.flags();
            entered |= flags.entered;
            confirmed |= flags.confirmed;
        }
        bag.set_host_member("sessionStore", "credentialEntered", Value::Bool(entered));
        bag.set_host_member(
            "sessionStore",
            "credentialConfirmed",
            Value::Bool(confirmed),
        );
    }
}
