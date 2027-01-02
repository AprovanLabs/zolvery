# Feedback keeps where it was sent from

- **Status**: accepted. Amends [0041](0041-game-feedback.md) and [New feedback can go to a webhook](2027-01-02-feedback-webhook.md).
- **Date**: 2027-01-02

## Context

Feedback kept the game's version and the window size. Many problems depend on the browser, the operating system, the phone app, or the release of the site, and whoever read the feedback had to guess those.

## Decision

- Each piece of feedback keeps a `meta` object: `platform`, `os`, `browser`, `appVersion`, `commit`, and `gameVersion`. Moderators see it, and the webhook sends the same object. See [the README](../../apps/server/src/feedback/README.md#metadata).
- `platform` and `appVersion` come from the client detection [release flags use](2027-01-01-web-only-flags.md).
- The server reads `os` and `browser` from the user agent and keeps only fixed names and version numbers.
- The build writes its commit into the page, and the form sends it, so a tab left open across a release names the code it runs. The image build reads the commit from a few files of `.git`, so hosts pass nothing new.
- One nullable JSON column holds it. `gameVersion` is read from the existing `version` column.
- The feedback form and the privacy page mention these details.

## Alternatives

- Storing the whole user agent: it can carry the device model and any text a caller chooses, and would go on to the webhook.
- A build argument for the commit: every host would have to change how it builds.
- The service worker's build id: a hash of the output that nobody can look up in the history.
- Asking the browser for more, such as client hints: more about the device than sorting feedback needs.

## Consequences

- Browsers freeze parts of their user agent, so Windows, macOS, and Chrome on Android have no system version, and an iPad in Safari reads as macOS.
- The Android app reports no release, and the iOS app's build number is left out.
- Callers can forge these values. They help with sorting and prove nothing.
- An image built from a git worktree or outside a checkout carries no commit.
- Feedback sent earlier has `meta: null`.
