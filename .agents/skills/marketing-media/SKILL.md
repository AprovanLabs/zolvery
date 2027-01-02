---

name: marketing-media
description: Make, rerender, and review Zolvery marketing videos and images with the toolkit in marketing/. Use for trailers, single-game clips, social posts, ads, App Store screenshots and previews, Google Play screenshots, graphics, and previews, app demos, or when the catalog count or store badges shown in them should change.
---

# Marketing media

The toolkit in `marketing/` records real gameplay and renders videos and stills from specs. [`marketing/README.md`](../../../marketing/README.md) lists every command and spec field. This skill covers the workflow and the style.

## Setup

1. Install FFmpeg if `ffmpeg -version` fails, then run `pnpm install` and `pnpm marketing setup`.
2. Rebuild with `pnpm build --skip-checks` whenever game or app code has changed since the last build.

Work files go to `.data/marketing/`. Never commit rendered media, takes, or samples.

## Make a new video

1. **Choose the games.** Favor the most striking ones. A trailer should mix kinds, such as a historical board game like Royal Game of Ur, an unusual word game, and a sports game. Skip the games in `SKIP` in `marketing/kit/series.mjs`, which includes those left out of the mobile apps. Open a product page with a logic game, a word game, or a classic like Royal Game of Ur. YouTube usually covers a video with its middle frame, so put one of those there too, or make a custom thumbnail. `launch/trailer-product-page` and `launch/trailer-thumbnail` are an example.
2. **Look at each game.** Read `games/<slug>/rules.md` and run `pnpm marketing tool scout <slug>`. Find a good moment with `pnpm marketing tool seeds <slug>`, or keep a search in the `find` field of the game's spec.
3. **Start a spec.**
   - One game: `pnpm marketing new <slug>` writes `marketing/specs/games/<slug>.ts`. The game's category fixes the format, length, music, and ending, so write only the hook, the captions, and the play. The other files there are examples, and `shared/` holds filming helpers to reuse.
   - One game on Apple Watch: copy a file in `marketing/specs/watch-games/` to `<slug>.ts` there. It needs no simulator. The watch carries only some games, so keep the catalog count out of its copy.
   - One mini game in a home screen widget: `pnpm marketing preview widget-games/<slug>` shows a draft, and `pnpm marketing new widget-games/<slug>` starts its spec. Pick a `concept` (`home`, `friends`, or `wrist`) and write the hook and captions. Show only what widgets do: games played alone stay in the widget, and only matches carry to the app or the watch.
   - One game on iPad: copy a file in `marketing/specs/ipad-games/` to `<slug>.ts` there. `ipadVideo()` replays the game's own video on a whole iPad screen. Hold the iPad sideways for games that put their controls beside the board, and upright (`portrait: true`) for tall or square boards.
   - Several games on iPad: follow `marketing/specs/ipad/trailer.mjs`, which uses `layout: 'tablet'`.
   - Voice control: follow `marketing/specs/accessibility/` and "Voice control" in the toolkit README. Keep the model's provider out of the video.
   - Several games: `pnpm marketing new <set>/<name>` writes a trailer and a capture file. Reuse takes from other sets where they fit.
4. **Record.** `pnpm marketing capture <target>`, then look at `.data/marketing/review/takes/<take>.jpg`. Tie cuts to marks (`m2+10`) so they survive small timing changes.
5. **Preview.** `pnpm marketing preview <target>`. Changing text, cuts, crops, or music needs no new recording. After changing how a set's take is played, add `--recapture`. Single-game takes refresh themselves.
6. **Render.** `pnpm marketing render <target>` writes to `.data/marketing/out/`. `pnpm marketing deliver <target> --to <dir>` hands over single-game videos that passed every check.

For a still, add an entry to `stills` in a set's `.mjs` file, using the layouts in `marketing/compose/stills.mjs`.

When a spec needs something new, extend the shared code in `capture/`, `compose/`, or `audio/`. Keep one way of doing each thing.

## Make App Store media

Headlines and the order of scenes are in `marketing/specs/store-lineup/lineup.mjs`, which Google Play shares. The toolkit records the game scenes from the local build on an iPhone screen, so rebuild first. `marketing/specs/app-store/store.mjs` names the native screens and holds the iMessage screenshots. See "Shared store lineup" in the toolkit README.

1. Run `pnpm marketing shots app-store` and capture each file on an iPhone or simulator in portrait, with a clean status bar (`xcrun simctl status_bar booted override --time 9:41 --batteryState charged --batteryLevel 100`). Use made-up players and keep phone numbers out of Messages.
2. Put the files in one folder and run `pnpm marketing preview app-store --captures <dir>`. Adjust timing, touch rings, and sounds in `cuts.json` there.
3. Save the app's catalog beside the captures with `curl -o <dir>/catalog.json https://zolvery.com/api/app/catalog`, then render with `pnpm marketing render app-store --captures <dir>`. The run stops if the catalog lacks a featured game or has fewer games than the shared count claims.
4. Before real captures exist, `--draft` renders marked drafts with stand-ins for the native screens.

Store media follows Apple's rules, which override the general style below. Leave out "free" and other pricing, which App Review rejects under guideline 2.3.7, along with web addresses, store badges, "on your phone or in your browser", other platforms, and other companies' games. Show only what the app does, keep it suitable for all ages, and say so on screen if a feature shown needs an account.

Open a product page's gameplay on a logic game, a word game, or a classic such as Royal Game of Ur. `pnpm marketing render app-store-1.1` makes the first iPhone screenshot for the 1.1 app, whose Games tab shows the website's home.

### iPad

`ipad-store` is the iPad set of the same listing and follows the same steps. It has its own games and headlines in `marketing/specs/ipad-store/`. Capture the native screens in landscape on a 13-inch iPad simulator, because Apple moves a preview whose orientation differs from the screenshots'. Each headline gets one line. The toolkit records the Games tab itself, as the website's home page. The preview uses only recorded scenes, so `pnpm marketing render ipad-store/previews` works without captures. Apple allows only screen captures and overlays in previews, so leave device frames out of them. `pnpm marketing render ipad` makes the trailers and posts for other channels, which show the screens on a mocked-up tablet.

## Make Google Play media

Run `pnpm marketing render play-store`. The toolkit records the screens itself from the local build, so rebuild first. Headlines, alt text, and the order of scenes are in `marketing/specs/store-lineup/lineup.mjs`, which the App Store shares, and `pnpm marketing report` collects the alt text for upload. Script new footage in `scenes.ts` beside it with `gameScene()`, or reuse a gameplay take through `p.inside()`.

The App Store rules above apply here too. Google also asks for at least three screenshots of actual gameplay, headlines that take no more than a fifth of the image, and no device frames. Leave out "best", "new", "top", "sale", and calls to action such as "play now". Keep the feature graphic colorful, with its main content near the center and without a large copy of the app icon. Avoid cartoon animals there, since art that appeals to children can draw a rejection for an app meant for ages 13 and up.

Google takes one preview video and autoplays its first 30 seconds muted. Open on gameplay, give at least 80% of the time to the app itself, and keep each headline up long enough to read. Leave out hands or fingers on a device. The feature graphic is the video's cover. Upload the video to YouTube as public or unlisted, with ads and age restriction off and embedding on.

## Rerender existing media

- `pnpm marketing list` shows every id. `pnpm marketing render <id or set>` renders it.
- After game or app changes, rebuild and add `--recapture`. Preview first, because fixed frame numbers and crops may no longer line up.
- To change the catalog count or the store badges for good, edit `settings` in `marketing/kit/brand.mjs`. For one run, pass `--games 200` or `--stores ios|both|off`. Then rerender what shows them. Every video ends on the shared card, so a badge change affects all videos: `pnpm marketing render all --only videos`.
- `--resume` continues an interrupted batch. `pnpm marketing shrink <file> 8` fits a video under 8 MB.

## Review

Fix every warning printed with `!`. They cover text outside the safe area, captions under 2 seconds, odd playback speeds, overflowing stills, and wording to avoid. Single-game videos are also checked for blank or frozen footage, poor framing, stray text in the game, and problems in the finished file.

Look at `.data/marketing/review/<set>-<name>.jpg` and, for vertical videos, `-safe.jpg`:

- The first frame shows the game and the headline.
- Boards are whole where they should be, fill their panel, and show the moment the caption describes.
- No helper text, toggles, "Bot", "Player 2", "example" labels, or test artifacts.
- Headlines fit in two lines and nothing overlaps.
- The end card is complete.

Watch the finished file with sound. Effects should land with the action and sit above the music, and the reported loudness should be near -16 LUFS. `pnpm marketing overview <set>` and `pnpm marketing report` help with a batch.

## Style

### Brand

- The One Move logo and "Zolvery" appear on every piece. The toolkit draws them.
- White page, ink `#18181b`, secondary text `#5f5f68`. Brand blue `#3059d4` is for the logo and small accents. Panels behind boards are neutral `#f1f1f4`. The games supply the color.
- `zolvery.com` sits in white on an ink pill.
- Inter throughout. Headlines are weight 800 in sentence case, two lines at most, or three when they carry "on your phone or in your browser". Game names have the game's icon on the left.

### Layout

- Wide 1920×1080: text on the left, the board in a rounded panel on the right.
- Vertical 1080×1920: headline above the board and one caption in an ink pill below. Keep text out of the top 150px and bottom 300px.
- Posts are 1080×1350: logo and headline at the top left, one large board or a grid with a short line under each, and the pill at the bottom.
- Crop to the board. Use ordinary first names such as Maya, Theo, Priya, and Sam.

### Motion

- The first frame works as a cover.
- Cuts land on the beat. Shots in a trailer of many games run 2.5 to 4 seconds. Speed up or cut dead time between moves.
- A demo of a feature follows one story from start to finish, such as one game from prompt to match, in about 30 to 45 seconds. Open on the moment that shows what the feature does. Vary the length of scenes between about 3 and 7 seconds, let things build up inside a scene under one headline, and cut waiting and repeated steps. Keep the panel in place with `transition: 'glide'` and play footage near normal speed. `marketing/specs/make-games/videos.mjs` is an example. To show more ideas, give each a brief look of its own with footage and a few tags, held about 3 seconds.
- Entrances ease out over about half a second and exits take about 0.3. No hard pop-ins. A 2–4% push-in during a shot and soft touch rings are optional.
- Hold each caption for at least 2 seconds.
- Every video ends on the shared 2.6 second card with the animated logo. Specs choose only its label and text, and single-game videos all share one.
- Store badges are the official artwork, side by side, and never move or scale. End cards show the App Store and Google Play badges by default. Use `--stores off` for anything published before the apps are in the stores, or `--stores ios` for the App Store alone.

### Copy

Write the way you'd tell a friend about a game, and say what the player does: "Draw your routes, then throw the pass." "This board is 4,500 years old." "Keep the goats off the cabbages."

- One idea per caption. Leave out full rules.
- Speak to the viewer with imperatives, such as "Invite your friends". Leave out made-up characters whose story the captions tell.
- Describe pieces the way a person would: "Stop one goat and it blocks the other." Leave out numbered pieces like "goat 2" and names taken from the code.
- Avoid hype (epic, ultimate, unleash, dive in, level up), slogans, "not X, it's Y", lists of three for rhythm, setups like "The catch?", em dashes, and the words "twist" and "clever".
- Give the Royal Game of Ur's age plainly as "4,500 years old", without "about", "around", "over", or "~".
- Lead with the size of the whole catalog through `COUNT` or `TAGLINE`. Don't headline counts for one category.
- Say "free", "no ads", "invite friends with a link", and "on your phone or in your browser" through `WHERE` and `SUB`. Don't describe Zolvery as browser-only.
- Label AI game building as beta.
- Claim only what works today. No "forever", "handmade", "first ever", "addictive", user numbers, prices, or paid plans. App stores appear only as the end card badges.
- Keep GitHub and open source out of videos.
- Show people making games through the website only. Writing games in TypeScript belongs on GitHub.
- Use Zolvery's own game names. Show player counts as people actually play them.

### Sound and music

- Effects are the tactile tabletop sounds the game itself plays: taps, knocks, cards, dice, wood. The mixer replaces melodic stingers. Add `cue` or `sfx` only where a game is quiet.
- Music is warm, playful, and acoustic, around 95–125 bpm: marimba, pizzicato, fingerpicked strings, kalimba, upright bass, cajon, shaker. No synths. Vary it across a batch.
- Master around -16 LUFS, which the mixer does.
