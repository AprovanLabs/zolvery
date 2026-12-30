# 0022. Deletions that finish after interruptions and restores

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Deleting an account or a game left gaps. Editor previews stayed on disk until replaced or until a restart. Game files were orphaned when the server stopped between dropping rows and removing files. Restoring a backup brought back accounts deleted since. A failed Cognito deletion left the email there, and the server has no AWS credentials to retry later.

## Decision

- Previews expire an hour after they were built, go with their game or account, and are left out of backups. The editor builds again before reusing an old one.
- Game files are removed by comparing the `published/` folder with what versions use, after each deletion, at startup, and hourly.
- `deletions.jsonl` in `DATA_DIR` records the id and time of each deleted account for 40 days, longer than backups last. `zolvery-backup restore` merges it with the backup's copy. When the server starts, it repeats those deletions through the usual `onDelete` hooks before taking requests.
- The same file records a Cognito identity still to be removed, until it is. Removal is tried up to three times. After that, the player can finish with one more sign-in, and any later sign-in with that identity leads there instead of creating an account.

## Alternatives

- A table of pending file removals: misses files orphaned earlier or by an interrupted publish.
- Keeping deletions in the database: a damaged database or a backup from before the table would lose them.
- Deleting in the restore command: it would have to run every feature's cleanup.
- Holding Cognito tokens for later retries: contradicts discarding them (0007), and they expire within an hour.
- Removing the Cognito user first: a failure afterwards would leave an account nobody can sign in to.

## Consequences

- Every column that refers to a file in `published/` must be listed in `used` in `publish/db.ts`.
- `onDelete` hooks can run at startup. If one fails there, the server doesn't start.
- A restore onto an empty volume, or with an image from before this change, can't repeat later deletions. `/privacy` says so.
- An identity nobody comes back to finish stays in Cognito until an operator removes it.
- Deleting a single game is still undone by a restore.
