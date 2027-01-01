# Exporting content

`pnpm export-content` copies first-party content out of a backup archive. It runs offline in a checkout of this repository and writes only with `--yes`. [Decision 0092](decisions/0092-capped-public-content.md) explains why.

```sh
pnpm export-content backup.tar.gz            # shows what would be written
pnpm export-content backup.tar.gz --yes
```

The archive holds player data, so whoever runs backups runs this. The files it writes hold content only.

## Private copy

The full copy goes to a private folder outside the repository: `--out <dir>`, else `$ZOLVERY_CONTENT`, else `~/zolvery-content`. Keep that folder somewhere durable and private, because `pnpm puzzles facts batch` reads it too.

| Path                       | Holds                                                                     |
| -------------------------- | ------------------------------------------------------------------------- |
| `export/batches/<id>.json` | Every supply batch, with each item's `state` and scheduled `day`          |
| `export/days/<slug>.jsonl` | Every uploaded, supplied, and generated day, with its source and `status` |
| `export/export.json`       | When the backup was taken                                                 |
| `batches/<id>.json`        | Batches drafted by `pnpm puzzles facts batch`                             |
| `seed`                     | The secret that seeds those drafts                                        |
| `games/<name>/`            | Editor games named with `--game`                                          |

Each export replaces `export/`. Only games in `games/`, including their former names, are copied. Slugs that belong or belonged to a maker game are left out.

## Editor games

`--game <id>` copies one game made in the editor or with the command line. The id is the last part of the editor's address, `/make/<id>`. Repeat the option for more. The live version is copied, or the draft if the game was never published. Remixes of maker games and games a moderator hid are refused. Owner, notes, and AI prompts stay behind.

To make the game first-party, confirm its author agrees to publish it here, read the source for personal details, and move the files to `games/<slug>/`. Add a `listing.json` and run `pnpm format` and `pnpm check`. If the game was published under that slug, remove the maker copy before deploying or choose another name.

## Public sample

Past days are appended to `datasets/<slug>.jsonl`. Commit them in a pull request so someone reviews them.

- Supplied and generated days of every first-party game are included. `--skip <slug>` leaves one game out and `--private` writes no sample.
- Hand-uploaded days need `--approve <slug>:<YYYY-MM-DD>`, or `--approve <slug>:all`.
- A day qualifies 7 days after it ended, counted from when the backup was taken.
- Only content players got qualifies. Held, withdrawn, and unplayable days, unscheduled items, other series, and unlisted games stay out.
- A game's sample stops at 90 days or 256 KB, and all samples together at 10 MB. Lines already written never change.
