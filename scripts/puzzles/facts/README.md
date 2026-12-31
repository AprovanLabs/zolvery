# Fact bank

One bank of facts for the trivia games. See [decision 0079](../../../docs/decisions/0079-shared-fact-bank.md).

## Commands

Run `pnpm puzzles facts <command>`. Commands that write need `--yes`.

| Command                  | What it does                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`                 | Counts facts by collection and review status, and the unused days left for each game.                                                                   |
| `gather [collection...]` | Fetches facts from open data into `events`, `measures`, `countries`, `places`, and `words`. Facts gathered before are kept.                             |
| `check [collection...]`  | Checks the hand-picked facts in `events-builtin` and `figures` against their sources again.                                                             |
| `batch <name> [game...]` | Drafts a batch for review. `--days` defaults to 92, `--title` names it for reviewers, `--out` picks the private folder, and `--list` prints every item. |

Downloads are cached in `node_modules/.cache/zolvery`. Delete that folder to fetch fresh values.

## Making the next batch

1. `pnpm puzzles facts status` shows what is left. If a game is short, widen its sources (below) and run `gather`.
2. `pnpm export-content <backup.tar.gz> --yes` refreshes the [private copy](../../../docs/content-export.md) of what the server holds.
3. `pnpm puzzles facts batch 2027-q2 --title "Second quarter of 2027" --list` shows the drafts. Add `--yes` to write them to `batches/` in the private folder, `~/zolvery-content` unless `$ZOLVERY_CONTENT` or `--out` names another.
4. Upload the files at `/moderation/puzzles`, where they wait for review. Keep the private folder, including its `seed`, and don't commit batches.

A batch holds a tenth more than asked, to allow for rejections. A secret in the private folder seeds each draft, so rerunning the same name gives the same batch until it has been uploaded and exported. Facts in earlier batches are skipped, whether shipped, exported, or drafted locally.

## Facts

Each line of `bank/<collection>.jsonl` is one fact, described by `Fact` in `bank.ts`.

- `source`, `by`, `url`, `license`: where it came from. `confirm` is a second page that agrees.
- `checked`: the day a script last confirmed it.
- `level`: 1 easy to 3 hard, mostly from how often the subject's Wikipedia article is read.
- `review`: `unchecked`, `checked` by a script, or `approved` or `rejected` by a person.
- `used`: the game whose built-in puzzles hold it. `text` keeps that game's wording.

To overrule a script, add a line to `review.txt`: `event:Q42 rejected wrong year` or `event:Q42 approved`.

## Collections

| Collection                  | Holds                                                                                  | Read by                                       |
| --------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------- |
| `events-builtin`            | Hand-written events, each year confirmed in Wikidata or Wikipedia                      | `pnpm puzzles name-the-year`                  |
| `events`                    | Dated events from Wikidata. `events.ts` lists the kinds and their wording.             | Name the Year batches                         |
| `countries-2022`, `figures` | World Bank figures and hand-picked figures. `figures.txt` gives the evidence for each. | `pnpm puzzles rough-guess`                    |
| `countries`, `measures`     | World Bank indicators and measures from Wikidata, NASA, and the US Census              | Rough Guess batches, worded by `estimates.ts` |
| `places-builtin`            | Hand-picked places                                                                     | `pnpm puzzles mark-the-map`                   |
| `places`                    | Cities from GeoNames and landmarks from Wikidata                                       | Mark the Map batches                          |
| `words`                     | Secret words from `words.txt` with their neighbors                                     | Close in Meaning batches                      |

`adapters.ts` reads the facts that stay in their own files: Past the Obvious, Either Side, Name the Flag, Crowflight, and the built-in words of Close in Meaning. `readBank()` returns everything.

## Growing the supply

- Events: lower `fame` or raise `most` for a kind in `events.ts`, or add a kind.
- Estimates: add a World Bank indicator to `INDICATORS` in `estimates.ts`, or a kind of measure to `KINDS` in `gather-measures.ts`, and give it templates in `estimates.ts`. `COUNTRIES` in `gather-measures.ts` lists the countries asked about.
- Places: raise `QUOTA` or add a kind of landmark to `KINDS` in `gather-places.ts`.
- Words: add candidates to `words.txt`. Each must already be in the game's vocabulary.

`exclude.ts` keeps out subjects and contested places that don't suit a game.
