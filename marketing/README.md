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
```

| Command | Does |
| --- | --- |
| `render <target...>` | Records missing takes, then renders |
| `preview <target...>` | Records missing takes, then writes review sheets without encoding |
| `capture <target or take...>` | Records only |
| `tool scout <slug...>` | A still and a DOM outline of each game. `SEED` and `AHEAD` adjust it |
| `tool seeds <slug> [count] [level] [settings]` | Seeds the first seat wins |
| `tool find <name>` | Seeds and moments for particular games. Add a block to `tools/find.ts` |
| `music <name...>` | Renders a track or style to MP3 |
| `overview <target...>` | One sheet of everything already rendered for those targets |
| `report` | `report.csv` with captions, music, loudness, and warnings |
| `shrink <file.mp4> [MB]` | Re-encodes under a size limit, 8 MB by default |
| `gif <file.mp4> [start] [length]` | Makes a silent GIF |

A target is a set (`launch`, `themes`, `ai-beta`, `games`), an id (`launch/trailer`), a unique short name (`clip-ur`), a folder (`themes/sports`), `games/<slug>` for any game, `cat:<category>` for every game in a category, or `all`. A failure is listed at the end and doesn't stop the rest.

| Option | Effect |
| --- | --- |
| `--games <n>` | Catalog size shown in copy |
| `--stores on\|off` | App Store and Google Play badges on end cards |
| `--recapture` | Records takes again |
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
| `kit/` | Paths, brand and copy, the local server, bundling, and the take cache |
| `capture/` | The harness that plays a game on a virtual clock and records frames and sounds |
| `compose/` | Timelines, layouts, the end card, stills, and encoding |
| `audio/` | The music engine, tracks, styles, and the mix |
| `specs/<set>/` | Capture scripts (`.ts`) and the videos and stills made from them (`.mjs`) |
| `specs/games/` | One file per single-game video |
| `tools/`, `templates/` | Helpers for finding moments, and starting points for `new` |

## Takes

A take is a recording: frames in `takes/<name>/` plus `meta.json` with its marks, taps, regions, and sounds. A recorded still is `stills/<name>.png`. Both stay cached until you pass `--recapture`. Editing a capture script doesn't refresh its takes by itself.

Capture code imports from `kit` (`capture/index.ts`). Import a game's own code as `repo/games/<slug>/<file>`.

- `turns(name, slug, { at, n, gap, clip })` plays `at` moves ahead with bots and films the next `n`. Without `n` it saves only a still.
- `open(slug, options)` returns a recorder. Options include `seed`, `settings`, `level`, `count`, `names`, `shared`, `content`, `daily`, `day`, `replay`, `script`, `patch`, `w`, `h`, `dpr`, `css`, `speed`, `auto`, `botDelay`, `hold`, `autopilot`, and `seek`.
- The recorder has `fit`, `around`, `autoFit`, `start`, `rec`, `recUntil`, `mark`, `click`, `key`, `move`, `auto`, `ahead`, `bot`, `region`, `cue`, `still`, `stop`, and `close`.
- `sim(slug)` runs rules offline. `scripted()` pre-plays a match and `follow()` replays it on camera. `drag()` drags with a visible finger.
- `app` films the real web app on a throwaway local server. `specs/launch/features.ts` and `specs/ai-beta/builder.ts` show how.

In a set, each `.ts` file exports `takes`, an object of capture functions. Names are unique across sets, and any set can use any take. Wrap a capture in `makes([...], fn)` when it writes several files or one with another name, and in `inApp([...], fn)` when it uses the app server.

## Single-game videos

`specs/games/<slug>.ts` describes a vertical video of 10 to 20 seconds. `capture/spec.ts` documents every field.

- `format` is `walkthrough` (one or a few shots with captions), `playalong` (a question, a countdown with `think` and `say`, then the answer), or `highlights` (quick cuts under a progress bar).
- A take plays `steps` (`wait`, `mark`, `click`, `button`, `cell`, `key`, `type`, `move`, `auto`, `drag`, `until`, `cue`) or a `play(c)` function.
- Moments in shots are seconds, a mark, `mark+0.5`, `end`, or `50%`. `dur` fixes a shot's length and fits the speed to it. Cuts snap to the beat.
- `crop` trims a shot, `cam` zooms and pans, and `aspect` forces a shape.

A game without a spec gets a draft from its bot and rules (`capture/fallback.ts`). Drafts are marked in the report. Games listed as `needs-spec` have no bot to drive them.

## Trailers

A `.mjs` file in a set exports `videos`, `stills`, or both. Each maps a name to a function that returns a spec, so a run touches only the takes it needs. `gifs` cuts GIFs from rendered videos. Import helpers from `../../compose/index.mjs`.

A trailer is `{ music, scenes, end, w, h, theme, taps, cut, caption, mix }`. It is 1080×1920 unless `w` and `h` say otherwise. `theme` (`sports`, `word`, `party`, `board`, `cards`) switches to the themed layout. `end` takes `head`, `sub`, `slug`, or `tag`.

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

A still is `{ w, h, html, css }`. `post()`, `side()`, and `top()` give ready layouts, filled with `shot()`, `tile()`, `grid()`, and `fitted()`. `pic(still, crop)` and `frame(take, at, crop)` return image URLs. `ad(theme, {...})` makes a themed ad from frames chosen with `b()`. See `compose/stills.mjs`.

## Recorded AI runs

`specs/<set>/runs/runs.json` maps an id to `{ prompt, summary, ms, from }`, and the folder of that name holds the files the AI builder wrote. The toolkit compiles these games for capture, and the local server replays the answers, so nothing calls a model.

## Music and sound

`music` names a written track in `audio/tracks.mjs` or a style in `audio/styles.mjs`, from which the composer writes a piece varied by seed. `{ style, seed, bpm, key }` adjusts one. Every cut lands its closing chord as the end card arrives. Samples are CC0 recordings from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL) and [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE).

`audio/mix.mjs` plays the sounds each game called, swaps melodic ones for knocks, and masters to about -16 LUFS. `mix: { fx, music }` adjusts the balance.

## Review files

In `.data/marketing/review/`: `takes/<name>.jpg` samples a take, `<set>-<name>.jpg` samples a video, `<set>-<name>-safe.jpg` shades where apps cover a vertical video, and `<set>-<name>.json` lists warnings.

## Store badges

`kit/app-store.svg` and `kit/google-play.svg` are the official badges and belong to Apple and Google. Follow [Apple's](https://developer.apple.com/app-store/marketing/guidelines/) and [Google's](https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/) guidelines. Apple licenses its badge only for apps available on the App Store, so pass `--stores off` or change the default until then.
