---

id: design
title: Design system
summary: The look every Zolvery game and page follows.
version: alpha
name: Zolvery
description: Bold ink inside games, on a quiet white app.
tags: [design]
---

## Overview

Ink on white. A game is a simple, self-contained widget drawn with thick near-black outlines, flat color, and a hard shadow under anything you can press. The app around it is quiet and white, with hairline dividers and one dark button, so the game is the page.

The two layers have separate tokens. Game tokens are the `--z-*` variables in `packages/kit/src/ui/tokens.css`. App tokens are in `apps/web/src/app/app.css`. Names below starting with `game-` belong inside games; the rest belong to the app.

## Colors

```yaml
colors:
  primary: "#18181b"
  on-primary: "#ffffff"
  primary-hover: "#3f3f46"
  surface: "#ffffff"
  surface-soft: "#f3f3f5"
  on-surface: "#18181b"
  muted: "#71717a"
  muted-strong: "#5f5f68"
  line: "#eeeef0"
  line-strong: "#e7e7ea"
  brand: "#3059d4"
  brand-soft: "#e6ecfb"
  gold: "#ffd84d"
  game-ink: "#161616"
  game-paper: "#ffffff"
  game-muted: "#5c5c63"
  game-faint: "#a1a1aa"
  game-rule: "#e3e3e7"
  game-used: "#dcdce0"
  game-soft: "#eeeef1"
  game-hold: "#ffd84d"
  game-good: "#5fcf95"
  game-bad: "#ff7b72"
  game-red: "#d42a2a"
  game-seat-0: "#7aa2ff"
  game-seat-1: "#ff9a62"
  game-seat-2: "#5fcf95"
  game-seat-3: "#c3a6ff"
  game-seat-4: "#ff9ec4"
  game-seat-5: "#6fd3e0"
```

The app is nearly colorless. `brand` marks keyboard focus, the logo, and the signed-in player. `gold` marks a place in the top five of a public leaderboard and nothing else.

The logo is a rounded Z with a separate dot, in white on a `brand` tile. [`logo.svg`](apps/web/src/app/logo.svg) is its only drawing, and `Logo` shows it in the app. Beside it the name is set in Inter at weight 700, four fifths the height of the tile, with tight letter spacing. After changing the drawing, run `pnpm icons` to redraw the icons for browsers, Android, and iOS. The sign-in email shows one of those icons, so [apply it again](apps/server/src/auth/README.md#branded-email) once the site is deployed.

Inside a game, color carries meaning and everything else is ink, paper, and grey. Each seat keeps one color, from `seatColor(seat)`. `game-hold` marks a held or selected piece, `game-good` and `game-bad` mark outcomes, and `game-used` marks something spent. `game-soft` is a neutral grey for card tables, hovers, and quiet highlights. Text on these fills is always `game-ink`. `game-faint` is only for spent or inactive items.

A new game gives its `Board` one `accent`: `sky`, `leaf`, `sand`, `rose`, `lilac`, `sea`, `clay`, or `stone`. Choose `stone`, the neutral one, when seat colors or other meaningful colors already fill the board. The accent sets `--z-accent` for pieces, `--z-tint` for a highlighted surface, and `--z-deep` for lines and text. Pieces take a `tone` (`accent`, `good`, `hold`, `bad`, `soft`) or a `seat` in place of raw colors, and only when that color tells the player something. Panels, stats, badges, controls, and the ground of a real-time `Playfield` stay neutral by default.

Players can turn on High contrast in a game's details or on their account page. It marks the root with `data-contrast`, and both sets of tokens take stronger values: darker text and lines, and fills of the same hues that sit further apart for color-blind players. Anything drawn with the tokens follows. `--z-bold` strengthens faded marks and pale tints inside the kit. Canvas drawing reads the tokens with `readTokens` and `watchTokens`.

## Typography

```yaml
typography:
  headline-md:
    { fontFamily: "Inter, system-ui, sans-serif", fontSize: 17px, fontWeight: 600, lineHeight: 1.3 }
  title-md:
    { fontFamily: "Inter, system-ui, sans-serif", fontSize: 15px, fontWeight: 600, lineHeight: 1.3 }
  body-md:
    {
      fontFamily: "Inter, system-ui, sans-serif",
      fontSize: 14px,
      fontWeight: 400,
      lineHeight: 1.45,
    }
  body-sm:
    {
      fontFamily: "Inter, system-ui, sans-serif",
      fontSize: 12.5px,
      fontWeight: 400,
      lineHeight: 1.45,
    }
  label-md:
    { fontFamily: "Inter, system-ui, sans-serif", fontSize: 14px, fontWeight: 550, lineHeight: 1.2 }
  game-display-lg:
    {
      fontFamily: "Bricolage Grotesque, system-ui, sans-serif",
      fontSize: 52px,
      fontWeight: 800,
      lineHeight: 1,
    }
  game-display-md:
    {
      fontFamily: "Bricolage Grotesque, system-ui, sans-serif",
      fontSize: 20px,
      fontWeight: 800,
      lineHeight: 1.2,
    }
  game-body:
    {
      fontFamily: "DM Sans, system-ui, sans-serif",
      fontSize: 15px,
      fontWeight: 500,
      lineHeight: 1.45,
    }
  game-label:
    {
      fontFamily: "DM Sans, system-ui, sans-serif",
      fontSize: 15px,
      fontWeight: 700,
      lineHeight: 1.2,
    }
```

The app uses Inter alone and builds hierarchy with weight and `muted`. Games use Bricolage Grotesque for scores, letters, and card faces, and DM Sans for everything else. Numbers use tabular figures, also where a `font` shorthand is set. Every board gives plain headings, paragraphs, and lists the house type without margins, and `Text` sets other words as body, quiet, label, title, or number. Text inputs in games are 16px so phones don't zoom.

## Layout

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
```

The app has a 64px top bar (56px on phones). The home list is one column up to 560px wide. Once there are more than ten games it shows short shelves, a grid of every category, and a row of featured tags that turns one card at a time, starting with today's. Search opens the full list, with a single Filter control beside the search field. A player's favorites lead the list. Inside the iOS app the search field is always in view, and on tablets the list fills the width in two or three columns. Opening a game shows its setup screen: the game's name, then anything left unfinished, today's game, and the choices for a new game, in one column. One joined control switches between local and multiplayer play. Multiplayer setup opens with two cards side by side, Live and Turn-based, each saying what it means. Every other choice is a quiet row with its label and, where a newcomer needs it, one sentence of explanation on the left and its value on the right. Pressing the row opens a list of its options with a check beside the current one: a small floating menu on wide screens and a sheet from the bottom on phones. In-person games ask for scoring, teams, and players in the same rows, with names kept behind "Add names" and shown in the same bordered seat lists and team controls as a lobby. A game with nothing to choose opens directly. A multiplayer table before play keeps that column: where it stands, the invite link, one bordered list of seats where the host adds and removes computer players, then settings, with the start button held at the foot of the screen. On the game page the game sits centered in open space, and the back arrow returns to setup. When a match ends, the result stands directly beneath the game as a headline, with "Play again" and "Change settings" sharing one row. Below a hairline, one similar game and a few plain tag links offer somewhere to go next. If the board fills the screen, the page scrolls down to the result once the last move has settled. Save offline sits beside the player count on the setup screen, labeled at every width. The top bar holds the other actions for the game and shows no words beside them. Frequent actions with a familiar icon stand there as icons alone: a book for the rules, the sound switch, the microphone for voice control, restart, the heart, share, and scores or details. Resting the pointer on one, or reaching it with the keyboard, shows its name in a small dark tooltip. Occasional actions, and any whose icon needs words, such as Feedback, Forfeit, and Players, wait with their labels under a More button at the end. More opens a small floating menu, or a sheet from the bottom on a phone's setup screen. During a match on a phone the bar keeps rules, sound, voice, restart, and More, so the game's name has room, and More opens the scores and details with the remaining actions in a labeled row above them. Each action that opens content, such as rules, feedback, sharing, and scores, uses the same dialog: a title and close button that stay in view, content that scrolls, and a sheet from the bottom on phones. Its title names what it is for, such as "How to play", without repeating the game's name. The rules dialog opens by itself before a player's first match of a game. A game is one centered column, 560px at most before it grows, with 24px between groups. Seats come first, then the board, then a one-line hint and the actions. Every game must fit a 360px-wide phone without sideways scrolling. A game that opts in to sideways play gets the whole height of a phone held that way, with the top bar standing as a 52px rail of icons at the left.

Games left unfinished wait on the setup screen as plain rows between hairlines, drawn by `ResumeList` and `ResumeRow` in `apps/web/src/play/resume.tsx`. The whole row is the way back, so it says "Continue game" once and needs no heading or button. A round play mark leads it and fills with ink while that row is the screen's primary action. When the game was last played sits at the right, and a short list beneath says who plays and how the game was set up. Several unfinished games, replays of past days included, share one list. 560px at most before it grows, with 24px between groups. Seats come first, then the board, then a one-line hint and the actions. Every game must fit a 360px-wide phone without sideways scrolling. A game that opts in to sideways play gets the whole height of a phone held that way, with the top bar standing as a 52px rail of icons at the left.

Games prefer to use the screen. When there is spare height, the board, cards, and dice grow by up to half, and the column widens with them to 880px at most. What is left goes to card tables and the space between groups. The size is chosen once and only gives way when play needs more room. A refused move floats briefly over the bottom of the game.

## Elevation & Depth

The app is flat. Sections are separated by a 1px `line`. Only floating layers such as menus get a shadow, `0 12px 40px rgba(0, 0, 0, 0.12)`.

In games, pieces and buttons have a 2.5px ink outline and a hard shadow `0 4px 0` in ink. Static panels use a 2px outline and no shadow. Rows inside a scorecard use a dashed `game-rule` line.

## Shapes

```yaml
rounded:
  sm: 7px
  md: 10px
  lg: 16px
  full: 9999px
  game-sm: 10px
  game-md: 14px
  game-lg: 20px
```

App controls use `md` and the featured card uses `lg`. Game pieces and buttons use `game-md`, small tiles `game-sm`, and outer boards `game-lg`.

## Motion & Micro-interaction

```yaml
motion:
  state-change: { duration: 120ms, timingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
  app-press: { duration: 70ms, timingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
  app-open: { duration: 160ms, timingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
  app-close: { duration: 110ms, timingFunction: "cubic-bezier(0.4, 0, 0.8, 0.6)" }
  app-sheet: { duration: 240ms, timingFunction: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
  piece-move: { duration: 240ms, timingFunction: "cubic-bezier(0.4, 0.1, 0.2, 1)" }
  dice-roll: { duration: 420ms, timingFunction: ease-out }
```

App controls answer a press at once. Buttons, chips, and tabs shrink about 3%, wide ones less and lone icons more, and text links dim. Menus, dialogs, and toasts fade in while travelling a few pixels from where they came, and leave the same way a little faster. On phones a dialog rises from the bottom edge as a sheet, the More menu included, and a dialog that replaces another keeps the page shaded. Switches slide, the marker of a `ModeBar` slides or follows a drag between modes, disclosure chevrons turn, and folded content fades in. Closing never waits for motion: the layer is gone for input and focus straight away, and only a picture of it fades. Timing and easing are the `--speed-*` and `--ease*` tokens in `apps/web/src/app/app.css`. Controls use `transition: var(--shift)`, and a layer uses `animation: var(--appear)` with `--away` and `--away-scale`, plus `leaves` from `apps/web/src/app/motion.ts` to fade out.

Controls, bars, and game surfaces select no text and show no tap highlight from the browser. Prose, values, results, errors, text fields, and anything meant to be copied stay selectable. In the app `.unselectable` and `.selectable` adjust this for one element, and in a game `z-selectable` does.

A pressed game piece drops 4px onto its shadow. A selected die lifts 8px and a selected card 10px. Cards slide from where they were to where they go, and a finished trick sweeps toward its winner. Pieces glide or hop along their path, captured pieces shrink away, and dice tumble once the pieces have landed. A seat bumps gently when its turn comes or its score changes, and a winner's seat and pieces hop once. Motion answers an action and stays short, and it turns off when the person prefers reduced motion. Games get it from the kit and write no animation of their own.

Steps that need no decision, such as the roll that opens a turn, can happen automatically or by hand. One quiet switch beside the dice holds that choice, and the device remembers it for every game. Real-time games animate as their play requires.

`ModeBar` swaps between a few ways of playing, such as touch and voice, each with an icon and a few words. Its marker fills with ink for the mode that changes how the game is played.

Computer players pause between turns long enough to follow. One choice of speed, on the setup screen and in the game's details, holds for every game. After a move that needs words, `useBeat` tells it for a moment where the prompt usually stands, names who acted in a pill, and marks that player and anyone it affected with a ring and a word or two. Nothing piles up into a history.

## Sound

Games sound like a tabletop: wooden pieces, marbles, cards, dice, and small acoustic instruments such as the marimba. Sound is quiet, short, and playful, even in sports games, and never electronic. It accompanies something visible and is never the only sign of it. Every game draws on the same [catalog](docs/sound.md), and one speaker icon in the top bar turns sound off for all of them.

## Voice & Content Strategy

Plain words in sentence case. Buttons name what happens and its value, such as "Score 15 in Fives". A hint is one short sentence, such as "Your turn. Tap dice to keep them." Errors say what went wrong and offer one way forward. Refusals from rules are short and specific, such as "That cell is taken". Speak to players in their own words, such as games and computer players. Keep tools such as embed code for makers.

## Components

```yaml
components:
  button-primary:
    {
      backgroundColor: "{colors.primary}",
      textColor: "{colors.on-primary}",
      typography: "{typography.label-md}",
      rounded: "{rounded.md}",
      padding: 18px,
      height: 42px,
    }
  button-primary-hover:
    { backgroundColor: "{colors.primary-hover}", textColor: "{colors.on-primary}" }
  button-secondary:
    {
      backgroundColor: "{colors.surface}",
      textColor: "{colors.on-surface}",
      typography: "{typography.label-md}",
      rounded: "{rounded.md}",
      padding: 18px,
      height: 42px,
    }
  button-quiet:
    {
      backgroundColor: "{colors.surface}",
      textColor: "{colors.muted-strong}",
      rounded: "{rounded.md}",
      padding: 12px,
      height: 34px,
    }
  button-quiet-active:
    { backgroundColor: "{colors.surface-soft}", textColor: "{colors.on-surface}" }
  input:
    {
      backgroundColor: "{colors.surface}",
      textColor: "{colors.on-surface}",
      rounded: "{rounded.md}",
      padding: 10px,
      height: 38px,
    }
  card:
    {
      backgroundColor: "{colors.surface}",
      textColor: "{colors.on-surface}",
      rounded: "{rounded.lg}",
      padding: 18px,
    }
  game-button:
    {
      backgroundColor: "{colors.game-paper}",
      textColor: "{colors.game-ink}",
      typography: "{typography.game-label}",
      rounded: "{rounded.game-md}",
      padding: 22px,
      height: 46px,
    }
  game-button-primary:
    {
      backgroundColor: "{colors.game-ink}",
      textColor: "{colors.game-paper}",
      typography: "{typography.game-label}",
      rounded: "{rounded.game-md}",
      padding: 22px,
      height: 46px,
    }
  game-die:
    {
      backgroundColor: "{colors.game-paper}",
      textColor: "{colors.game-ink}",
      rounded: "{rounded.game-md}",
      size: 60px,
    }
  game-die-selected: { backgroundColor: "{colors.game-hold}" }
  game-card:
    {
      backgroundColor: "{colors.game-paper}",
      textColor: "{colors.game-ink}",
      typography: "{typography.game-display-md}",
      rounded: "{rounded.game-md}",
      width: 64px,
      height: 88px,
    }
  game-seat:
    {
      backgroundColor: "{colors.game-paper}",
      textColor: "{colors.game-ink}",
      rounded: "{rounded.game-md}",
      padding: 12px,
    }
  game-seat-active: { backgroundColor: "{colors.game-seat-0}" }
  game-choice-selected:
    { backgroundColor: "{colors.game-ink}", textColor: "{colors.game-paper}", height: 40px }
  game-field:
    {
      backgroundColor: "{colors.game-paper}",
      textColor: "{colors.game-ink}",
      rounded: "{rounded.game-md}",
      padding: 14px,
      height: 46px,
    }
```

App pages are built from `apps/web/src/app/ui.tsx`: `Page`, `Section`, `Detail`, `Pick`, `SelectRow`, `NumberRow`, `ChoiceRow`, `Cards`, `SwitchRow`, `ModeBar`, `Chips`, `More`, `Rows`, `Row`, `RowButton`, `RowLink`, `Strip`, `Toast`, `Button`, `ButtonLink`, `BarButton`, `BarIcons`, `TextButton`, `Tabs`, `SearchField`, `CopyField`, `Dialog`, `useFolded`, `Icon`, `Avatar`, `GameIcon`, `Notice`, `Problem`, and `Load`. Pages in the 560px column use `<Page narrow>`, which lines the top bar up with the content in `<main className="column">`. Features add to the home and game pages through the slots in `apps/web/src/app/features.ts`. Secondary buttons, inputs, and cards have a 1px `line-strong` border. Games in a list are plain rows with a 44px icon. A quiet heart marks a favorite and fills with ink when on. A leaderboard shows the top entries as flat rows divided by hairlines, each with the player's `Avatar`, and marks the viewer's own row with a flat band of `surface-soft` that runs to the edges of its dialog. An empty leaderboard shows a small podium above one line and at most one action.

A place in the top five of a public leaderboard is celebrated by the pieces in `apps/web/src/boards/TopPlace.tsx`. Under the result, a white card holds a gold medal with the place, one line of congratulations, and five small steps with the player's own in gold. It animates once, briefly, when the match has just ended. Above a leaderboard the same news takes one plain line with a small gold star and a **Share** button, and that player's rank sits on gold.

Pages where moderators review and manage things add the pieces in `apps/web/src/app/manage.tsx`: `Items`, `Item`, `Quote`, `Excerpt`, `Fold`, `Tag`, `Glyph`, `Facts`, `Figures`, `Specs`, `Pills`, `Warning`, `Toolbar`, `ToolbarText`, `Dock`, `Stack`, `Task`, `Found`, `Confirm`, `InlineForm`, `Empty`, and `useSaid`. Each kind of work has its own area in a sidebar, which becomes a row of pills on phones, with a count of what waits there. Items are rows divided by hairlines, with the content set apart on `surface-soft` and small buttons beneath. A `Tag` turns to ink when it needs attention, and one given a `level` shows whether something is off, partly on, or on with a mark that fills. Long lists keep their main action in a `Dock` at the foot of the screen, and actions that can be reversed offer **Undo** in place of a question.

Games import `Board`, `Grid`, `Seats`, `Button`, `Die`, `Dice`, `Card`, `Hand`, `Trick`, `Bouts`, `BoutActions`, `ShedRecap`, `CardTable`, `TableBar`, `Piles`, `Pile`, `Spread`, `MahjongFace`, `CardChip`, `SeatTag`, `SuitMark`, `Token`, `Choice`, `Field`, `Keypad`, `Status`, `Controls`, `ToolButton`, `HintButton`, `Heading`, `Stats`, `Stat`, `Meter`, `Badge`, `Row`, `Panel`, `Tile`, `Scorecard`, `Figure`, `Animal`, `ShotTable`, `BallIcon`, `RegionMap`, `SketchPad`, `DrawingView`, `Playfield`, `Council`, `RoleHeader`, `Roster`, `Talk`, `VoteButtons`, `Reveal`, `Private`, `GameRecord`, `Reference`, `Steady`, `Text`, `Column`, `EntryField`, `BattleCard`, `Lanes`, `LaneSide`, `Purse`, `CardNote`, `BattleControls`, `DeckBuilder`, `EntryList`, `Beside`, `SteerPad`, and `VoteHistory` from `zolvery`. `game-red` is only for hearts and diamonds. A dot on a board marks a legal move and a ring marks a capture. A card that wins a trick keeps its face and takes a ring in the winner's seat color, and a dashed place marks who plays next. Mahjong tiles lead with a large numeral over one emblem per suit, and each suit differs in shape as well as color. A wide `ShotTable` stands upright on portrait screens and fits its controls on screen without scrolling. Its guide is a white line, a red mark warns of a foul, and each seat's ball carries its own mark. A `Playfield` for a real-time game fills the screen and turns the same way. Draw anything else with the same tokens. A new piece joins the kit once two games need it.

A view reads from top to bottom: scores in `Seats` or `Stats`, the play area, one line of guidance, then buttons. Players are named once, in `Seats`. Elsewhere a seat's mark, its color with its own shape, stands for it under trick cards and in `SeatTag`, and waiting lines leave the name out. Inside a chat that one line also says whose turn it is: a dot in the player's seat color leads their turn, and three soft dots lead "Waiting for their move". These parts hold their place as turns pass: headers, status lines, player lists, controls, tables, panels, and the other parts of a board keep their height, and `Steady` holds room for anything else that comes and goes. `Column` stacks a few things with even spacing. In one-player games `Controls` is a light toolbar of pills, built from `ToolButton` and `HintButton`, with editing tools on the left, help on the right, the hint raised on a small hard shadow, and clearing as quiet text. An `AutoSwitch` there sits in a quiet row beneath. `Meter` shows progress, `Badge` a category, `Tile` a choice, `Panel` a group, and `Scorecard` a list of scores. `Figure` draws common pieces in the house style, or a game's own from `layers`, `Animal` draws friendly animals that can look calm, happy, or sad, and `Token` with `marked` gives each seat its own shape. `Grid` has `raised` and `framed` looks, `clues` beside rows and columns, and cells that can be tinted by `seat` or marked `last`, `dim`, `struck`, `empty`, or `won`. Given `hex`, `Grid` draws a board of hexagons, or holes joined by lines in the `pegs` look. `useRoll`, `useAuto`, and `AutoSwitch` handle automatic steps. Hidden-role games lead with one sentence in `RoleHeader` saying what to do now. Whatever only one player sees has a dashed grey outline and a lock on white. Players' discs stay plain unless their seat colors appear elsewhere in the game, and color is kept for the hidden side and for outcomes. Players in a `Roster` carry about one short line each, and the full record of past rounds waits for the end of the game. Strategy games draw their cards with `abilityFaces`: cost at the top left, reach at the top right, then art, name, and a few words, with up to five cards on one line and spent cards dashed and grey. `Beside` sets such a hand next to the map on wide screens. Tips from `useCoach` appear in `Status` behind a small bulb and can be put away. Custom CSS uses the ready-made fonts (`--z-font-body`, `--z-font-label`, `--z-font-title`, `--z-font-number`), shadows (`--z-shadow`), and the motion classes `z-appear`, `z-bump`, `z-shake`, and `z-rise`. [`guide.md`](packages/kit/src/maker/guide.md) turns this into recipes, and AI help reads it.

Game icons are simple, bold, blocky drawings in black and white with one accent color, readable at 30px. Icons that AI draws for makers follow the same style, with one accent from a fixed palette.

Link preview pictures follow the same rules on white. Seat colors mark players and whose turn it is, gold marks a win, a top place, or the last move, and boards and open seats stay neutral. A player's avatar is their round profile picture inside a ring of meaningful color, such as their seat's, or their initial on that color. On a table's card the turn or result is a plain headline, players sit in open rows divided by hairlines, and a ring around an avatar marks who is up. The top left corner stays empty for the badge Messages draws there. On other cards the game's icon sits in a small frame beside its name.

## Do's and Don'ts

- Do keep the game itself at the center and give each view one primary action.
- Do show a summary first and put detail behind a control.
- Do let the app draw setup, restart, results, sharing, and leaderboards.
- Do label pieces for screen readers and make every move reachable by keyboard.
- Do pair color with a mark, position, or word.
- Do keep to one accent color per game, beside seat colors and the colors of selection and outcomes.
- Do design the empty, loading, and error states, with errors where the game would be.
- Don't show event logs, call logs, or debug output during play.
- Don't put technical settings in front of players. Fold rare ones away.
- Don't use ink outlines or hard shadows in the app around a game.
- Don't add accent colors or tint panels for decoration.
- Don't draw boards in perspective. Show them flat, from above or from the side.
- Don't use gradients, glows, or soft shadows inside games. The striped back of a card is the one pattern.
- Don't load fonts or images from the network; games ship their assets.
