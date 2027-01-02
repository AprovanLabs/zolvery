# Marketing toolkit

Records real gameplay and turns it into promo videos and images. Every video is 30 fps H.264 with music and the games' own sounds, and ends on the same animated logo card. For how to make a good one, follow [the skill](../.agents/skills/marketing-media/SKILL.md).

## Setup

You need the repository's dependencies and FFmpeg (`ffmpeg` and `ffprobe`) on your path.

```sh
pnpm install
pnpm marketing setup
```

`setup` builds the checkout if `dist/` is missing, installs Playwright's Chromium if needed, and downloads about 120 MB of instrument samples from GitHub. After game code changes, rebuild with `pnpm build --skip-checks`.

Everything the toolkit writes goes to `.data/marketing/`, which git ignores. Finished files land in `out/<set>/` there.

## Commands

```sh
pnpm marketing list                       # every video and still
pnpm marketing render launch              # a whole set
pnpm marketing render clip-ur --games 200 # one video, with another catalog count
pnpm marketing render themes --stores off # without store badges
pnpm marketing preview cabbage-watch      # review sheet and warnings only
pnpm marketing capture ur                 # record one take
pnpm marketing new four-in-a-row          # start a single-game video
pnpm marketing new summer/trailer         # start a trailer in a new set
pnpm marketing games                      # which games have a spec
pnpm marketing render app-store --captures ~/captures  # App Store screenshots and preview
pnpm marketing render ipad-store --captures ~/ipad     # App Store screenshots and preview for iPad
pnpm marketing render app-store-1.1       # the first iPhone screenshot for the 1.1 app
pnpm marketing render ipad-games ipad     # single-game videos, trailers, and posts for iPad
pnpm marketing render play-store          # Google Play screenshots, graphics, preview, and demo
pnpm marketing render watch --captures apps/ios/out/watch --stores ios  # Apple Watch demos
pnpm marketing render watch-games         # single-game videos on the watch, no simulator
pnpm marketing render widget-games        # single-game videos in a home screen widget
```

| Command | Does |
| --- | --- |
| `render <target...>` | Records missing takes, then renders |
| `preview <target...>` | Records missing takes, then writes review sheets without encoding |
| `capture <target or take...>` | Records only |
| `shots <target...>` | Lists the device captures a store set needs |
| `tool scout <slug...>` | A still and a DOM outline of each game. `SEED` and `AHEAD` adjust it |
| `tool seeds <slug> [count] [level] [settings]` | Seeds the first seat wins. `LOG=<seed>` prints that match move by move |
| `tool voice <slug> "<command>"... [--yes]` | What voice control does with each command. See [Voice control](#voice-control) |
| `tool minis [slug...]` | Plays each mini game and reports how it films in a widget. `SHOTS=1` saves a picture of each |
| `tool find <slug> [name] [args]` | Runs a search kept in that game's spec |
| `deliver <target...> --to <dir> [--review <dir>]` | Copies rendered single-game videos that passed every check, with their review sheet and details. `--accept` includes those with warnings |
| `music <name...>` | Renders a track or style to MP3 |
| `overview <target...>` | One sheet of everything already rendered for those targets |
| `report` | `report.csv` with captions, music, loudness, and warnings |
| `shrink <file.mp4> [MB]` | Re-encodes under a size limit, 8 MB by default |
| `gif <file.mp4> [start] [length]` | Makes a silent GIF |

A target is a set (`launch`, `accessibility`, `themes`, `ai-beta`, `make-games`, `app-store`, `app-store-1.1`, `ipad-store`, `play-store`, `watch`, `watch-games`, `widget-games`, `ipad`, `ipad-games`, `games`), an id (`launch/trailer`), a unique short name (`clip-ur`), a folder (`themes/sports`), `games/<slug>` for any game, `widget-games/<slug>` for any mini game, `group:<name>` or `cat:<category>` for every game in one, or `all`, which leaves out store sets unless `--captures` or `--draft` is given. A failure is listed at the end and doesn't stop the rest.

| Option | Effect |
| --- | --- |
| `--games <n>` | Catalog size shown in copy |
| `--stores ios\|both\|off` | Badges on end cards: the App Store alone, with Google Play (default), or none |
| `--captures <dir>` | Folder of device screenshots and recordings for `app-store`, `ipad-store`, or `watch` |
| `--draft` | Stands in for missing device captures and marks the output as a draft |
| `--recapture` | Records takes again |
| `--yes` | Lets voice control takes pay for missing model answers and spoken lines |
| `--only videos\|stills` | Limits a set to one kind |
| `--resume` | Skips files that already exist |
| `--jobs <n>` | Captures at once, 3 by default |
| `--out <dir>` | Where finished files go |

`MARKETING_WORK`, `MARKETING_OUT`, and `MARKETING_SAMPLES` move the work, output, and sample folders. `MARKETING_LIMIT` is the number of seconds before a stuck capture stops (900).

## Shared settings

`settings` at the top of `kit/brand.mjs` holds the catalog count and the store badge switch. The same file holds the tagline, the subline, colors, and type. Specs import `COUNT`, `TAGLINE`, `WHERE`, and `SUB` from there.

## Layout

| Path | Holds |
| --- | --- |
| `cli.mjs` | The command line |
| `kit/` | Paths, brand and copy, the local server, bundling, the take cache, device captures, and phone and tablet screens |
| `capture/` | The harness that plays a game on a virtual clock and records frames and sounds |
| `compose/` | Timelines, transitions, layouts, the end card, stills, and encoding |
| `audio/` | The music engine, tracks, styles, spoken lines, and the mix |
| `specs/<set>/` | Capture scripts (`.ts`) and the videos and stills made from them (`.mjs`) |
| `specs/store-lineup/` | The scenes and headlines Google Play and the App Store share, and the native iOS captures |
| `specs/games/` | One file per single-game video, searches included |
| `specs/games/shared/` | Filming helpers that several single-game specs import |
| `tools/`, `templates/` | Helpers for finding moments, and starting points for `new` |

## Takes

A take is a recording: frames in `takes/<name>/` plus `meta.json` with its marks, taps, regions, and sounds. A recorded still is `stills/<name>.png`. Both stay cached until you pass `--recapture`. Editing a set's capture script doesn't refresh its takes by itself. Single-game takes refresh themselves.

Capture code imports from `kit` (`capture/index.ts`). Import a game's own code as `repo/games/<slug>/<file>`.

- `turns(name, slug, { at, n, gap, clip })` plays `at` moves ahead with bots and films the next `n`. Without `n` it saves only a still.
- `open(slug, options)` returns a recorder. Options include `seed`, `settings`, `level`, `count`, `names`, `shared`, `content`, `daily`, `day`, `replay`, `script`, `patch`, `w`, `h`, `dpr`, `css`, `speed`, `auto`, `botDelay`, `hold`, `autopilot`, and `seek`.
- The recorder has `fit`, `around`, `autoFit`, `start`, `rec`, `recUntil`, `mark`, `click`, `key`, `move`, `auto`, `ahead`, `bot`, `region`, `cue`, `still`, `stop`, and `close`.
- For real-time games, `c.kickoff()` starts a match between several seats, and `c.kickoff(true)` also keeps its last moment on screen. `c.run()` reads the live run's state. `c.run((run, arg) => ..., arg)` works on the run inside the view, where it can step ahead, change state, or replace `tick` and `input`.
- `sim(slug)` runs rules offline. `scripted()` pre-plays a match and `follow()` replays it on camera. `drag()` drags with a visible finger.
- `app` films the real web app on a throwaway local server. `specs/launch/features.ts`, `specs/ai-beta/builder.ts`, and `specs/make-games/app.ts` show how. `app.resume()` opens a game there partway through a match. `app.table()` opens an online table between two people, or with `{ id }` seats the second at one the first opened. `{ run }` gives the recorded AI run behind a game published there.
- `app.record(page, name, act)` films a page in real time. `act` gets `hold`, `press`, `scroll`, `type`, `mark`, `sound`, and `skip`, which leaves out a wait such as a page load.
- `FOUR` and `column()` in `capture/plays.ts` are set plays that several captures share. `seek.close` keeps a sport's score close.

In a set, each `.ts` file exports `takes`, an object of capture functions. Names are unique across sets, and any set can use any take. Wrap a capture in `makes([...], fn)` when it writes several files or one with another name, and in `inApp([...], fn)` when it uses the app server.

## Single-game videos

`specs/games/<slug>.ts` holds what is particular to one game's video. `capture/spec.ts` documents every field. Workers on different games touch different files, and a run loads only the specs it needs. Put helpers that several games share in `specs/games/shared/` and import them as `./shared/<name>`.

These videos form one series whose results get compared, so `kit/series.mjs` fixes what they share. Each runs 14.6 seconds: 12 seconds of play, then the end card with the game's name, "Free. No ads.", and the catalog count. The game's category sets its format, and specs can't override it.

| Format | Categories | Structure |
| --- | --- | --- |
| `walkthrough` | board, word, party | Three parts of 4 seconds, one caption each |
| `highlights` | cards, dice, sports | The same, always with a transition between parts |
| `playalong` | logic, trivia | Two rounds. A 3 second countdown holds on the first frame, then 3 seconds show the answer |

- `hook`, `caption`, and each part's `cap` are the only words. Play-along parts add `say`, and `head` for the second round. The toolkit appends the link and hashtags to the post caption.
- Music styles are grouped by mood in `MOODS` in `audio/styles.mjs`. Each category has a mood, and a listing tag can pick another, such as sneaky music for bluffing games. A spec's `mood` may ask for another mood its category allows. Games of one category and mood take turns through its styles, composed from the game's slug at a tempo that fits 12 seconds.
- `moment()` pre-plays a turn-based match and films a few moves from a chosen point. `score()` films a real-time game up to a point scored, either the next one or the one at a chosen step (`at`), where `set` and `clock` can stage the scoreboard. `points()` plays matches offline to find those steps. All three are in `capture/moments.ts`.
- `specs/games/shared/` holds the helpers groups of games film with. `film()` in `cards.ts` finds the best-rated moment over many seeds and films it. `paced()` in `paced.ts` spreads a stretch of a match over one part, and `steady()` in `steady.ts` leaves a set gap after each move. Both also search seeds for good stretches. `sports.ts` has helpers for aimed shots and seeded randomness.
- More helpers build on those. `dice.ts` and `tricks.ts` adapt `film()` to dice and trick-taking games, and `staged-cards.ts` films a set deal with scripted moves. `races.ts` and `staged-races.ts` film race games on the shared course board, and `puzzles.ts` films puzzles given as text. `team-sports.ts` and `staged-sports.ts` play a match or a staged moment offline and show it in the live view.
- A take can also play `steps` (`wait`, `mark`, `click`, `button`, `cell`, `key`, `type`, `move`, `auto`, `drag`, `until`, `cue`) or a `play(c)` function.
- Each part plays from `from` to `to`, or through `seg`, sped to fit. Moments are seconds, a mark, `mark+0.5`, `end`, or `50%`. `crop` trims a part, `cam` zooms and pans, and `aspect` forces a shape. `gray: true` sweeps the color out of a part to show that its pieces read by shape alone, and `gray: [from, to]` limits that to a stretch.
- `find` keeps searches for seeds and moments in the same file. Run one with `pnpm marketing tool find <slug> [name]`.
- Takes record again by themselves when the code behind them, a shared helper they import, or the game changes.

`preview` and `render` check the footage and the words. They flag blank frames, wide empty margins, boards that are too small, parts that hold still, a slow start, taps outside the frame, stray text such as "Bot" or "Player 2", capture errors, odd speeds, and copy that is too long, repeats the ending, or names pieces by number. `render` also checks the file's size, length, and loudness. `deliver` copies only videos that passed.

A game without a spec gets a draft from its bot and rules (`capture/fallback.ts`). Drafts are for scouting and can't be delivered. Games listed as `needs-spec` have no bot to drive them. `LATER` in `kit/series.mjs` lists games waiting on a rework.

## Trailers

A `.mjs` file in a set exports `videos`, `stills`, or both. Each maps a name to a function that returns a spec, so a run touches only the takes it needs. `gifs` cuts GIFs from rendered videos: `{ from, start, length }`, or `body: true` for everything before the end card, with optional `speed` and `width`. `overview` replaces the tagline atop an overview of that set. Import helpers from `../../compose/index.mjs`.

A trailer is `{ music, scenes, end, w, h, theme, taps, cut, caption, mix }`. It is 1080×1920 unless `w` and `h` say otherwise. `theme` (`sports`, `word`, `party`, `board`, `cards`) switches to the themed layout. `end` takes `head`, `sub`, `slug`, or `tag`. `stores` limits its badges, as `--stores` does. With `transition: 'push'` the panel stays in place, each scene's contents push the last ones out, and headlines roll.

`layout: 'tablet'` plays every scene on one tablet that turns upright for tall footage and back for wide footage. Use `transition: 'push'`, and `enter: 'turn'` on a scene that changes orientation. A scene's `pose` (`arrive`, `left`, `right`, `pair`) sets how the tablet is held, and `beside` takes a clip shown on a second tablet in front of it. `specs/ipad/trailer.mjs` is an example.

Here moments are frames at 30 fps. A negative number counts back from the end, and marks such as `m2+10` work too.

| Scene field | Meaning |
| --- | --- |
| `beats` or `dur` | Length in beats or seconds |
| `take`, `from`, `to`, `speed` | Footage. `seg: [[from, to, speed], ...]` joins several stretches |
| `fit` | Scales speeds so the footage fills the scene |
| `crop` | `[x, y, w, h]` in 0–1, a region's name, or `[region, margin]` |
| `head`, `sub`, `size` | Headline, the subline of a wide video, and headline size |
| `cap` or `caps` | One caption, or `[[at, text], ...]` in seconds or beats like `'4b'` |
| `kicker`, `badge`, `tag`, `note`, `quote` | Extra labels |
| `clips` | Several clips stacked in the panel |
| `layers` | Clips and HTML placed freely with `place()` and `box()` |
| `cues`, `sfx` | Extra sounds at seconds into the scene, or at moments in the take |
| `zoom`, `pad`, `radius`, `cover`, `mute`, `gain` | Framing and sound |

`clip(take, seg, options)` and `img(still, options)` build clips. `{ type: 'grid', tiles }` shows several games at once. `specs/launch/videos.mjs` has examples of each.

## Stills

A still is `{ w, h, html, css }`. `post()`, `side()`, and `top()` give ready layouts, filled with `shot()`, `tile()`, `grid()`, and `fitted()`. `pic(still, crop)` and `frame(take, at, crop)` return image URLs. `tablet(still, width, held)` draws a recorded iPad screen in the same tablet, and `held` ({ turn, tilt, roll, scale, x, y }) poses it. `ad(theme, {...})` makes a themed ad from frames chosen with `b()`. See `compose/stills.mjs`.

## Shared store lineup

`specs/store-lineup/` holds what both stores show. `scenes.ts` scripts each moment once, and `lineup.mjs` gives it a headline, its timing, and its place in each store's screenshots and preview. A store spec calls `storeLineup('google')` or `storeLineup('apple', device)` and passes the result to `storefront()`.

`scenes()` in `capture/phone.ts` records each scene on the `android` and `iphone` screens in `kit/phones.mjs`, as `<phone>-film-<scene>` and `<phone>-still-<scene>`. Only the scenes a render uses are recorded.

- `gameScene(slug, { open, setup, film, still })` plays a moment in the harness inside the app's own screen. Crops and `css` are ignored there.
- `takeScene(slug, take, { at, still })` plays a take from a single-game video the same way. Its still shows the take `at` seconds in or at a mark such as `'s1+0.5'`.
- `sharedScene(slug, open, names, at)` saves a still of pass and play `at` moves into a match.
- `homeScene({ first, score })` shows the website's home page as the root of the iOS app's Games tab, with a drawn tab bar, at the top on iPad and at the bottom on iPhone. `first` orders the games listed. `score(shelves)` rates what a day features, and the best-rated day is shown. Any scene with `root: true` opens there. `specs/store-lineup/home.ts` holds the home screen the 1.1 sets share.
- A scene can instead give `film(p)` and `still(p)`. `p.player()` opens the app, `p.friend()` adds someone off camera, `p.snap()` and `p.record()` save the page, `p.film()` records it frame by frame when opened with `clock: true`, and `p.inside(fn)` reruns a capture written for another set, such as a launch take.
- `on: ['android']` limits a scene to one phone. A third argument to `scenes()` sets the screens for every scene in it.

On `iphone` the page runs behind a stand-in for the iOS app's bridge, under a drawn status bar and back bar. The iOS catalog, turn list, and Messages are native, so `storeLineup('apple', device)` takes device captures for `catalog`, `chat`, `turns`, and `friend`. Naming any other scene in `device` uses its device capture too, and `file` points at a file with another name.

Store videos change scenes with a `push`: the next screen slides in from the right, the headline rolls up, and the last screen slides off before the end card. `transition: 'cut'` on a preview switches to straight cuts. `enter: 'stay'` on a scene cuts the screen and rolls only the headline, for scenes that continue in the same place. `compose/transitions.mjs` defines them and `compose/stage/transitions.js` draws them.

## App Store media

`specs/app-store/store.mjs` takes its screenshots and app preview from the shared lineup and adds the iMessage screenshots. The toolkit records the game scenes from the local build. One command renders everything, given a folder of simulator or iPhone captures of the native screens:

```sh
pnpm marketing shots app-store                          # what to capture
pnpm marketing preview app-store --captures ~/captures  # check the cuts
curl -o ~/captures/catalog.json https://zolvery.com/api/app/catalog
pnpm marketing render app-store --captures ~/captures
```

Name each file after its capture, such as `chat-board.mov` or `turns.png`. Recordings can be `.mov`, `.mp4`, or `.m4v`, and screenshots `.png` or `.jpg`. A capture used in a preview needs a recording. Its screenshot comes from `chat-board.png` if that exists and otherwise from a frame of the recording. A missing file stops the run and lists everything still needed.

Store media shows the same count as everything else, set in `kit/brand.mjs`. With the app's catalog saved as `catalog.json` beside the captures, the run stops if a capture's `slug` isn't in it or if it lists fewer games than the copy claims.

| Output | Size | Limit |
| --- | --- | --- |
| `out/app-store/iphone-medium/` | 1206×2622, required | 10 |
| `out/app-store/iphone-large/` | 1320×2868 | 10 |
| `out/app-store/imessage-iphone-*/` | The same two sizes | 5 |
| `out/app-store/previews/` | 886×1920, 30 fps, H.264 High 4.0 at 11 Mbps, 256 kbps stereo AAC | 3, each 15–30 seconds |

Screenshots are numbered in upload order and saved as PNG without alpha. Previews push from scene to scene and end on the shared logo card without the web address or store badges. Copy that mentions prices, "free", web addresses, other platforms, or other companies' games stops the run.

To adjust real footage without editing the spec, put `cuts.json` beside the captures. Times are seconds into the recording, and marks work wherever a time does.

```json
{
  "chat-board": { "from": 0.5, "to": 4.9, "at": "drop-0.8", "marks": { "drop": 1.1 }, "taps": [[1.05, 0.37, 0.3]], "sfx": [[1.2, "drop", 0.9]] }
}
```

- `from` starts the scene. Adding `to` fits that stretch to the scene's length. Otherwise footage plays at `speed`, 1 by default.
- `at` picks the screenshot frame when there is no image file.
- `crop` shows part of a screenshot larger, as `[x, y, w, h]` in shares of the screen. A screenshot in a spec takes `crop` too.
- `taps` draws touch rings at `[time, x, y]`, with x and y from 0 to 1.
- `sfx` places sounds as `[time, sound, force]`. Simulator recordings are silent, so without `sfx` the capture's `sound` plays whenever something starts moving after a pause. `"sfx": []` turns that off.

`--draft` fills missing captures with stand-ins from the toolkit's own takes, prints DRAFT on every file, and writes to `out/app-store-draft/` with `-draft` in each name.

`storefront()` in `compose/store.mjs` builds the set and holds each store's limits. `compose/stage/store.js` draws both screenshots and previews. In `captures`, each entry has `show` (instructions for whoever records it), an optional `slug` and `sound`, and a `standIn`: `{ take, from, to, at, speed, crop, cover }`, `{ still }`, or `{ html }`. A screenshot is `{ name, shot, head, at, crop, kicker, brand, size }`, where `brand` shows the logo in place of the game's name. A preview is `{ music, scenes, transition, end }` with scenes of `{ shot, beats, head, from, to, speed, enter }`. `demos` takes the same shape without `beats`, for longer walkthroughs outside the store listing. Each scene lasts as long as its footage, and the music sits lower.

From 1.1 the iOS Games tab shows the website's home. `specs/app-store-1.1/` records it on iPhone and renders the replacement `01-catalog.png` in both sizes, under the shared lineup's headline. It needs no captures.

## iPad media

`specs/ipad-store/` is the 13-inch iPad set of the App Store listing, with its own games. It works like `app-store`, with captures from a 13-inch iPad simulator in landscape named `turns-landscape.png`, `imessage-thread-landscape.png`, `imessage-picker-landscape.png`, and `imessage-board-landscape.png`. `render all --captures` includes it only when that folder has them all. Its preview uses only recorded game scenes, so `pnpm marketing render ipad-store/previews` needs no captures.

| Output | Size | Limit |
| --- | --- | --- |
| `out/ipad-store/ipad-13/` | 2752×2064, required | 10 |
| `out/ipad-store/imessage-ipad-13/` | 2752×2064 | 5 |
| `out/ipad-store/previews/` | 1600×1200, encoded like the iPhone preview | 3, each 15–30 seconds |

`scenes.ts` replays takes from `specs/games/` with `takeScene()`. `store.mjs` passes its own scenes to `lineup('ipad', ...)` and `storefront({ store: 'ipad', ... })`. A scene's `timing.seg` joins several stretches of its take. `nativeCaptures()` and `IMESSAGE` in `specs/store-lineup/native.mjs` hold the native captures and iMessage screenshots both Apple sets share.

The home screen leads the screenshots. The preview opens on a word game and closes on the home screen. Apple keeps device frames out of previews, so scenes change inside one screen that stays put. `beside` on a preview scene names a second recorded scene shown next to it, here the home screen held upright. Rendering a store set again removes screenshots left from an earlier order. The crops in `store.mjs` fit one arrangement of Messages on iPadOS 26; `crop` in `cuts.json` replaces them.

`kit/phones.mjs` has the 13-inch screens `ipad` and `ipad-portrait`. `specs/ipad/trailer.mjs` makes a wide and a vertical trailer on a tablet, and `stills.mjs` beside it makes posts from the same scenes, mostly recorded on an iPad mini held sideways or upright. `compose/stage/tablet.js` draws that tablet for videos and stills alike. It is a generic tablet, because Apple's marketing guidelines rule out 3D renderings of its products and tilting or animating its official bezels.

### Single games on iPad

`specs/ipad-games/<slug>.ts` replays a game's own video on the whole screen of an iPad:

```ts
import { ipadVideo } from 'kit';
import base from '../games/gemcount';

export default ipadVideo(base, { portrait: true });
```

`ipadVideo()` films on an iPad mini (`ipad-mini`, or `ipad-mini-portrait` with `portrait`), where a game fills more of the screen. It drops the base video's crops and camera moves. Any other field given beside `portrait` replaces the base video's. `EDITIONS.ipad` in `kit/series.mjs` sets the end card, the post line, and the App Store badge.

## Google Play media

The Android app shows the site itself, so the toolkit records these screens on its own:

```sh
pnpm marketing render play-store
```

| Output | Size | Limit |
| --- | --- | --- |
| `out/play-store/phone/` | 1080×1920 PNG without alpha | 8 |
| `out/play-store/previews/` | 1080×1920 H.264, 30 fps, stereo AAC | 1, 15 to 30 seconds |
| `out/play-store/demos/` | 1080×1920 H.264, for reviewers | None |
| `out/play-store/graphics/feature.png` | 1024×500 PNG without alpha | 1 |
| `out/play-store/graphics/icon.png` | 512×512 PNG with alpha, square to the edges | 1 |

Screenshots and preview footage come from the shared lineup. In `specs/play-store/`, `takes.ts` records the boards for the feature graphic, `walkthrough.ts` one visit through the app for the demo, and `store.mjs` puts the set together. `pnpm marketing report` lists the alt text in its `caption` column.

The set uses the same `storefront()`, with `store: 'google'`. A capture with `still` or `take` names a screen the toolkit records, so it needs no `--captures`, and its `timing` cuts the take as `cuts.json` would. Such a set checks its games against the `app` field in each `games/<slug>/listing.json`. `app.person(name, { phone: 'android' })` opens the site as the Android app does, with only those games. `hide` leaves more out and `first` puts some at the front of the list. A screenshot's `alt` describes it in up to 140 characters. `graphics` adds other art as `{ html, css, head, alt, games }`, and `icon: true` draws the app icon from the logo.

Besides the wording every store refuses, Google Play media can't use "best", "new", "top", "sale", "award", or calls to action such as "play now". Previews and demos end on the same card as App Store previews. Google takes the preview as a YouTube link.

## Apple Watch demos

`specs/watch/watch.mjs` makes a vertical demo and two images from clips recorded in a watch simulator:

```sh
apps/ios/scripts/watch.sh capture
pnpm marketing render watch --captures apps/ios/out/watch --stores ios
```

Without a watch simulator, run the Apple Watch workflow in GitHub Actions with `capture` and download its `watch-results` artifact. `apps/ios/scripts/watch.sh record <name> <game> <script> [start]` records one more clip. A `start` of `win3` ends in a win after three moves, and `run3@6` begins six moves in and readies three moves that change the game. The steps a script takes are in `apps/ios/Watch/Views/WatchLaunch.swift`.

Each clip comes with a `.json` of the same name that says when things happened. Those become marks, numbered from the second on: `tap`, `tap2`, `crown`, `won`, `open`, `back`, or the name given in a `mark:<name>` step. They also place the sounds. `cuts.json` overrides both, as for App Store media.

`wrist()` in `compose/wrist.mjs` builds the set. A video is `{ music, scenes, end }` with scenes of `{ shot, head, from, to, speed, sound, enter }`, each as long as its footage and rounded to whole beats. A scene with `optional: true` is left out when its capture is missing. A still is `{ shots, more, make }`, where `more` lists optional captures and `make(src, has)` can ask for them, and `watch(src, width)` draws a screenshot in a plain case.

### Single games on the watch

`specs/watch-games/<slug>.ts` makes a single-game video of a game on the watch's list, with no simulator. `capture/mini.ts` plays a seeded game and draws each picture with the server's own code (`soloPainter` in `apps/server/src/widgets/mini.ts`), and `capture/wrist.ts` films it. `capture/wrist.html` adds the bar, the pressed spot, and the crown's outline as `apps/ios/Watch` draws them.

```sh
pnpm marketing tool find watch-games/four-in-a-row
pnpm marketing render watch-games
pnpm marketing deliver watch-games --to ~/videos
```

These follow the single-game series: the same length, formats, limits, music, and checks. `EDITIONS.watch` in `kit/series.mjs` gives them their own end card and post line, which leave out the catalog count because the watch carries fewer games, and shows only the App Store badge.

`watchVideo()` takes `hook`, `caption`, `parts`, `mood`, and `quiet` as `video()` does, plus:

| Field | Does |
| --- | --- |
| `takes` | `{ seed, at, n, lead, gap, tail, wait }`: plays `at` of your moves unseen, then films `n`. Times are seconds, and `wait` is how long the computers think |
| `choose` | `(state, moves, i) => move` picks your moves. Without it the game's bot plays |
| `crown` | Aims with the Digital Crown before each move, or before the moves listed |
| `sound` | A sound for each move, or `(step, reply) => sound` |
| `hold` | On a take, ends right after the last move, before the computers answer |
| `find` | Searches given a game with `search(n, rate, { seeds, pick, show })`, which prints the best windows of `n` moves |

`choose`, `crown`, and `sound` can be set for the whole video or for one take. Marks are `t0`, `t1`, ... where each turn begins, `m0`, `m1`, ... where each move lands, and `over`. A step in a search has `move`, the states `a` before, `mid` right after, and `b` after the reply, and `won`.

## Widget videos

`specs/widget-games/<slug>.ts` makes a single-game video of a mini game in a home screen widget, with no simulator. A spec picks a concept, and the concept decides what happens in each of the three parts.

```sh
pnpm marketing tool minis                       # how every mini game films
pnpm marketing preview widget-games/mancala     # a draft with every default
pnpm marketing new widget-games/mancala
pnpm marketing tool find widget-games/color-claim
pnpm marketing render widget-games
```

| `concept` | Shows | For |
| --- | --- | --- |
| `home` | Playing alone in the widget, picking another game there, then coming back to finish | Games played alone or against one computer |
| `friends` | Your turn, a friend's answer on their own phone, then the rest of the match in the full app | Games with casual table matches |
| `wrist` | One match carried from the widget to the watch and back | Matches of games on the watch's list |

Only matches carry between devices. A game played alone stays in the widget, so `home` never opens the app. Moves from elsewhere arrive silently, as widget pushes do, after a few minutes pass on the clock.

`capture/mini.ts` plays the game and draws every picture with the server's code. Matches go through `entries()` in `apps/server/src/widgets/entries.ts`, the code that answers real widgets. `capture/taps.ts` finds the taps for a move. `capture/home.html` draws the home screen, the picker, and the bar of grid widgets. `capture/widget.ts` records each device on its own track and writes a `scene` into the take, which `compose/stage/devices.js` arranges under a moving camera. The app footage in `friends` replays the same moves inside the screen of a real table.

Every field of `widgetVideo()` is optional:

| Field | Does |
| --- | --- |
| `concept` | One of the above. By default `friends` where the game has matches, otherwise `home` |
| `hook`, `caption` | As in `video()` |
| `caps` | A caption for each part. `null` keeps the concept's own |
| `seed` | Without it, the first of a few seeds that ends in a win |
| `at`, `n` | Moves played before filming (negative counts from the end) and moves shown in each part. By default the video ends with the game |
| `choose`, `sound`, `find`, `mood`, `quiet` | As in `watchVideo()`. In matches a step also has `replies` |
| `other` | `home`: the game picked in the second part |
| `settings`, `level` | Matches: settings, and how well the friends play |
| `tap` | `friends`: `(step) => selector` or `[selector, nth]`, where a touch shows in the full app |
| `crown` | `wrist`: `false` taps without aiming with the Digital Crown |

These videos run as one continuous walkthrough in every category. `EDITIONS.widget` in `kit/series.mjs` gives them an end card and post line without the catalog count. `wrist` videos show only the App Store badge.

## Recorded AI runs

`specs/<set>/runs/runs.json` maps an id to `{ prompt, summary, ms, from }`, and the folder of that name holds the files the AI builder wrote. The toolkit compiles these games for capture, and the local server replays the answers, so nothing calls a model.

`make-games` follows recorded games from the prompt to private invites, online tables, daily leaderboards, and judged entries. Making games and playing them happen only on the website, so its videos end without store badges. Its `held/` still describes screening of players' entries, which isn't built yet.

## Voice control

`voiceTake(name, slug, { answers, open, log, lines })` films voice control in the real app. `specs/accessibility/` is an example. The take runs on a local server of its own with voice control turned on, agrees to it off camera, and passes each line to the app through a stand-in for the browser's speech recognition. The app decides, shows, and plays every move itself.

Each line is `{ say, then, shows, hold, mark }`. `then` is what the pill must show next (`go`, `ask`, `chose`, `done`, `note`) and `shows` is text it must hold, so a take fails when the app answers differently. A move plays and the take waits for the next turn, unless `hold` gives the seconds to stay, as before a "cancel". `mark` names the moment the line starts, and the same name plus `r` marks the answer.

- **Model answers.** Commands that need the model replay answers kept in the `answers` file under `specs/`. `pnpm marketing capture <take> --recapture --yes` asks the model for missing ones with `OPENROUTER_API_KEY`, using `ZOLVERY_VOICE_MODEL` or the server's default. The seed fixes the computer's replies, so the same position comes back each time. `ahead` has bots play that many moves before filming.
- **Speech.** Put one recording per line in `.data/marketing/voice/`, or in the folder `MARKETING_VOICE` names, called after its words: `knight-to-f3.m4a` for "Knight to f3". `--yes` has a synthetic voice speak the missing ones (`MARKETING_SPEAKER=model:voice` changes it). Otherwise a line without a recording gets a caption only. Recordings stay out of git.
- **Trying commands.** `pnpm marketing tool voice chess "knight to f3~" "cancel" --yes` prints what each does. `~` stays on the countdown, a JSON argument sets `open` and `log`, and `SHOTS=<dir>` saves screenshots. Answers heard there are kept in `.data/marketing/voice/tried.json`, so a take of the same commands repeats them.
- **Navigation.** `navigate: true` turns voice navigation on as well, and a path such as `navigate: '/'` starts on that page. Pages leave out the games in `SKIP`. A game started on camera gets a fresh deal, so play only moves that work in any deal.
- **Video.** Use the take as a scene of a wide trailer about 1080 pixels tall. Without `dur` or `beats` it runs its own length at normal speed. The spoken lines play over quieter music and show as captions. `heads: [[mark, text], ...]` changes the headline along the way. Rendering also writes a transcript beside the video as `.txt`. `rest` on a take adds seconds around each line. With `transition: 'push'` the next take slides in, and `enter: 'stay'` carries on in the same take under a new label.
- **Scores.** `scores: { title, names, verdicts, local, most }` on a video shows the model's recorded probabilities under each line and what the app did with them. `names` renames choices by their label, `verdicts` rewords the outcome under one line, and `local` is the note for commands settled without the model. `cover(spec, at)` makes a still of one moment in a video's first scene.

## Music and sound

`music` names a written track in `audio/tracks.mjs` or a style in `audio/styles.mjs`, from which the composer writes a piece varied by seed. `{ style, seed, bpm, key }` adjusts one, and `{ style, seconds }` fits the tempo to a length. Every cut lands its closing chord as the end card arrives. Samples are CC0 recordings from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL) and [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE).

`audio/mix.mjs` plays the sounds each game called, swaps melodic ones for knocks, and masters to about -16 LUFS. `mix: { fx, music }` adjusts the balance.

## Review files

In `.data/marketing/review/`: `takes/<name>.jpg` samples a take, `<set>-<name>.jpg` samples a video, `<set>-<name>-safe.jpg` shades where apps cover a vertical video, and `<set>-<name>.json` lists warnings.

## Store badges

`kit/app-store.svg` and `kit/google-play.svg` are the official badges and belong to Apple and Google. Follow [Apple's](https://developer.apple.com/app-store/marketing/guidelines/) and [Google's](https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/) guidelines. The default, `both`, shows the App Store and Google Play badges side by side. `ios` shows the App Store badge alone. The trademark line names only the stores shown. Apple licenses its badge only for apps available on the App Store, so pass `--stores off` for anything published before the apps are live.
