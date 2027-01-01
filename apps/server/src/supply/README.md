# Puzzle supply

Batches of daily puzzles for official games, made ahead of time and reviewed by a moderator before anyone plays them. Approved puzzles fill the coming days through the storage of [generated dailies](../generate/README.md), with or without a model. On any day without one, players get the game's built-in content.

## Import

`pnpm puzzles facts batch` drafts batches from the [fact bank](../../../../scripts/puzzles/facts/README.md). A batch is one JSON file in the shape of `SupplyBatch` in `packages/kit/src/platform/supply.ts`:

```json
{
  "id": "2027-q1-name-the-year",
  "game": "name-the-year",
  "title": "First quarter of 2027",
  "per": 5,
  "items": [
    {
      "id": "Q43653",
      "content": {
        "event": "People first walk on the Moon",
        "year": 1969,
        "topic": "Space",
        "note": "Apollo 11 landed in July."
      },
      "ask": "People first walk on the Moon",
      "answer": "1969",
      "detail": "Apollo 11 landed in July.",
      "group": "Space",
      "level": 1,
      "sources": [{ "label": "Wikidata", "url": "https://www.wikidata.org/wiki/Q43653" }]
    }
  ]
}
```

`per` is how many items make one day. With 1, an item's `content` is the whole day. Otherwise a day is a list of them. `ask`, `answer`, and `detail` are what the reviewer reads, so put everything players will see there. `group`, `level` (1 to 3), and `band` are optional. A `band` from 0 to 19 mixes a day a second way, such as by era, and reviewers don't see it.

New batches are drafted into a private folder and uploaded at `/moderation/puzzles`. The browser sends a large file in parts, and every item waits for review.

The server also loads `batches/<id>.json` files committed in this folder, once after a deploy. The `2027-q1` batches came that way. This repository is public, so anyone can read those answers. [`pnpm export-content`](../../../../docs/content-export.md) copies batches and their review state out of a backup.

A game takes each item `id` and each `content` once, and importing a file again skips what is already there. Before storing anything, the server screens the content and starts a match with it in the sandbox. One refused item refuses that part of the import.

The server looks up repeats and stores items in parts of up to 500 items or 2 MiB, each part in its own transaction. An upload fits in one part. A larger file shipped with the server is listed in `supply_loading` until its last part is stored. If loading stops midway, the parts already stored stay, and the next run adds the rest without repeats.

When a game is dropped, its batches go at once and its items are deleted in parts afterward. `supply_dropped` remembers the game until that is done, so an interrupted cleanup finishes on the next run or import.

## Review

Moderators find **Puzzle supply** at `/moderation/puzzles`. Each game shows 50 items at a time with their sources, or 25 to 200 by choice. Mark the wrong ones with **Reject**, then approve the rest in one step. **Undo** takes back the last decision until the moderator leaves the list. Rejected items can come back with **Review again**, one at a time or several at once.

For long queues, the page loads up to 4,000 items in the background, 200 per request through `GET /api/supply/:slug?limit=200`. Search and filters for topic, difficulty, and batch cover all of them. Shift-click marks a range, and **Mark to reject** marks every match on the page. **Decide all** decides every matching item across pages after asking. Keyboard shortcuts are listed under `?`: `J` and `K` move, `X` marks, `A` approves the page, `N` and `P` turn pages, and `U` undoes.

## Schedule

Items have no date until they are approved. The server then fills the next free days, starting tomorrow, and skips days that have content. Each day mixes groups and levels and starts with the easiest item. Leftover items wait as spares until a whole day is approved. At most 400 days are scheduled ahead.

Removing one item from an upcoming day frees that day and returns its other items to the spares. Withdrawing a whole day rejects all its items. A day under way can't change, and withdrawing a past day clears its replays.

When a new version of a game refuses a scheduled day, players get built-in content that day and the day is marked **Can't be played**.

## Warnings and reports

Below 14 scheduled days, `/moderation/puzzles` warns that a game is running low, and the server logs a warning once a day.

Players can choose **Report a mistake** under the result of a trivia game or a daily word game with data files. Reports are feedback marked as mistakes, with the day of the puzzle. `/moderation/puzzles` lists them and links to that day.
