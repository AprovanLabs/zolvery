# Icons in a game's top bar, words under More

- **Status**: accepted. Amends [0076](0076-one-dialog-for-the-top-bar.md), [Room for a game's title on phones](2026-12-31-room-for-the-title-on-phones.md), [0041](0041-game-feedback.md), [Save offline on the setup screen](2027-01-01-save-offline-on-setup.md), and [Moderators keep their tools in the Android app](2027-01-01-moderators-in-android-app.md).
- **Date**: 2027-01-01

## Context

On wide screens a game's top bar mixed bare icons with labeled ones. `BarButton` showed its label by default, and Rules, the sound switch, and voice control each opted out one at a time. Below 900px every label was hidden, so a tablet showed a flag for Forfeit and a speech bubble for Feedback with nothing to explain them.

## Decision

No game action in the top bar shows text. One rule sorts them at every width:

- A frequent action with a familiar icon stays in the bar as an icon alone. These are Rules, sound, voice control, Restart, Favorite, Share (or Invite for a private game), and Scores or Details.
- An occasional action, or one whose icon needs words, goes under More with its label. These are Players or Settings, Save offline, Unlist, Feedback, Forfeit, and Cancel invite. Ending a match early comes last.

`BarIcons` in `apps/web/src/app/ui.tsx` draws every `BarButton` inside it as an icon and shows its name in a tooltip on hover and keyboard focus. `useFolded` holds the rest and offers them through `menu`, a floating list like that of `Pick`, or a sheet on a phone's setup screen. The More button appears only when it holds something.

During a match on a phone, More stays the dialog that holds scores and details, and Forfeit joins the row above them. A chat's menu is unchanged. The way back and the account control belong to the app's frame and keep their look.

## Alternatives

- Labeling every action: seven labels crowd out the game's name, and tablets and phones would still need another layout.
- Labeling one or two actions, such as Rules: it keeps the mix, and the rules already open by themselves before a first match.
- Putting rare actions in the Scores dialog on wide screens too: Forfeit would sit among leaderboards, and opening it would load them.
- Moving Restart under More: players of puzzles and short games start over often, and the circular arrow is well known.

## Consequences

- Feedback and Forfeit take two presses on every screen. Forfeit still asks before it acts.
- A new action for the bar needs a familiar icon. Otherwise it belongs in `game.bar`, `secondary`, or `extra`.
- Browser tests reach either kind through `gameAction()` in `e2e/people.ts`.
