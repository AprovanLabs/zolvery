# Release flags can reach the website alone

- **Status**: accepted. Supersedes the lines in [Friends lists are private and mutual](2027-01-01-friends-lists.md) and [Players can look for others to play with](2027-01-01-matchmaking.md) that hold those flags back until the app stores have reviewed them.
- **Date**: 2027-01-01

## Context

Friends lists and finding players were ready on the website before the app stores had reviewed them. A flag knew only the account, so turning one on released it everywhere.

## Decision

A flag can declare the platforms it reaches. `zolvery-friends` and `zolvery-matchmaking` declare the website alone. A `flag_platform` condition in PostHog can later add an app, or an app from one release on, without a deploy. [Flags](../../apps/server/src/flags/README.md#platforms) describes it.

- The web app names its client and the app's release in a header on every API request. The server also reads the iOS app's user agent. A request that names no client gets none of these flags.
- The server enforces it on routes, in `Session.flags`, and wherever another feature reads one, such as the friends a table offers to invite. Checks about other players and work in the background ask about the account alone.
- Notification devices remember their client. News of a feature goes only to devices where it is offered, and links to a page only the website offers leave off the mark that lets the Android app claim them.
- The privacy policy describes these features everywhere and says when they are on the website alone.

## Alternatives

- Hiding them in the web app, as `webOnly` does: notifications and the server's answers would still carry them.
- A second flag for each feature's release in the apps: twice the flags, and no way to name one app or release.
- Treating requests without a header as the website: older pages and native Android requests would get the features.

## Consequences

- Anyone can claim to be a browser, and anyone can open the website on their phone. This keeps features out of the apps. It protects nothing secret.
- Tables carry over. A matched game and an invitation from a friend show up in the apps like any other.
- A player who uses only the apps can receive a friend request they see only on the website.
- Chrome shares notifications with the Android app, so a browser the app has run in gets no notifications of website-only features.
- The Android app and FCM devices report no release, so a condition with a release doesn't reach them.
- Releasing either feature in an app still needs the stores' listings and review notes updated first.
