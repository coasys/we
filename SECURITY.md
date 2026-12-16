# Security

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a security problem.** Report it
privately on GitHub:

1. Open the [Security tab](https://github.com/coasys/we/security) of this repository.
2. Choose **Report a vulnerability**.
3. Say what you found, how to reproduce it, and what somebody could do with it. Include the commit or
   release, and whether you were using the web, desktop or phone app.

Only you and the repository's maintainers can see the report. Please keep the problem private until a
fix is available. If you are not sure whether the fault
is in WE or in AD4M, report it here.

WE is pre-release software, so a fix goes into the next release rather than into older ones.

## What to report

We most want to hear about a way to:

- make a template, theme or installed app reach data or actions it was not given, run code, or send
  what it reads to another site;
- get an AD4M credential, a password or a key out of the app, including from an embedded page;
- make the app act for somebody without their agreement, or draw a convincing copy of one of its
  safety prompts;
- reach an identity or its data on the same device from another app or page.

How these are meant to be held is described in
[What an installed app may do](./docs/architecture/apps-as-data.md#what-an-installed-app-may-do),
[What the host keeps](./docs/architecture/protected-pieces.md) and
[Embedding External Apps](./docs/guides/embedding-external-apps.md).

## Known limits

- On AD4M, a space's roles and rules are saved and shown but not enforced yet. See
  [Space policy](./docs/architecture/space-policy.md).
- Feature modules are code that a deployment chooses to include. They are not sandboxed.
