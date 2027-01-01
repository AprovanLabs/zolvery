# Widgets will play a person's turn-based matches with a key of their own

- **Status**: accepted. Extends [Home screen widgets play games the server runs and draws](2027-01-01-game-widgets.md), which set games against friends aside.
- **Date**: 2027-01-01

## Context

Widgets play one person against the computer. People who play friends over hours at [unhurried tables](0050-unhurried-tables.md) would like to see their latest match on the home screen and move from there, and later from a desktop. That takes knowing who the player is and hearing about moves nobody tapped for. Installed widgets can't learn new behavior without an app release, and the first iPhone release includes a widget.

## Decision

The server will offer a player's matches as more entries in the same widget list, through the same routes. [Level 2 of the widget contract](../widget-contract.md) fixes now what installed clients must do. The server side follows separately.

- **Clients stay generic.** They gain a key, refreshing, push registration, one server-chosen button, boards that open the app, server wording, and message cards. Which match is shown and what a tap does remain on the server. A header names the client's level, so older clients keep getting level 1.
- **A key for widgets alone.** The app exchanges its session for a random key that only the widget routes accept. It can show the player's unhurried tables, play moves the widget offers, ask for a rematch, and register for pushes. It belongs to one session and ends with it. Guests get one too. This is a single fixed purpose, unlike the general [API tokens removed earlier](2027-01-01-remove-cli-and-api-tokens.md).
- **Which matches.** Only unhurried tables, which always run on the server, and only games admitted to the phone apps. Matches waiting on the player come first, newest move first. The player can step to the next match or keep one table in place.
- **What is playable.** Casual matches of games with a widget. Ranked matches, other games, and turns the widget can't express are shown and open the app to move, because the widget simplifies some choices and a stray tap can't be undone.
- **Stale taps.** The token names the match and move shown. If either changed, nothing is played and the current board comes back.
- **The same bar.** Matches use the bar that shows each side as a piece, with the player always first. While a match can change on its own, the middle names the opponent in place of the dots meant for a computer's brief turn. The server supplies the words for an ending, because the bar's own say "Computer won" and ignore a note when someone won.
- **Errors.** Clients show fixed words for errors, so whatever a player should read arrives as an ordinary answer. An entry that is gone falls back to the default game.
- **Load.** CPU bounds how many widget taps the server takes. An unchanged board runs no rules and may be answered with a few bytes, work for matches shares the time allowed to taps, and limits count per key because many phones share an address.
- **Updates.** Refreshes on a timer, reloads from the app, taps, and content-free widget pushes where the platform has them. All but taps are rationed by the system, so turn notifications remain the prompt alert.

## Alternatives

- Giving the widget the session: a leak or mistake there would expose the whole account.
- A separate widget and protocol for matches: two clients per platform, and a widget in the gallery before it works.
- Leaving the client work until the server is ready: everyone on the first release would need an update.
- Letting ranked matches be played in the widget: automatic promotion in chess and accidental taps would count on leaderboards.

## Consequences

- The server will store widget keys and push tokens per session, and moves made in a widget will count as the player's. Before this is turned on, the privacy page's account of widgets has to say so, and mention that an opponent's name and picture can appear on a player's home screen.
- A move from a widget sends no chat bubble. Opponents hear through notifications or when they next look.
- Apps that can't read the session, such as one hosted in the browser, will need another way to obtain the same key.
- Installed clients depend on this contract, so later changes add optional fields.
