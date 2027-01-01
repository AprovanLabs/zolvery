# 0100. One backup archive for every storage

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Data can live on Aurora DSQL and S3 or on local disk. The host's backup tooling, its rollback, and outside readers all expect today's archive, which holds a SQLite file. DSQL can't replace a whole database in one transaction.

## Decision

- Every archive keeps format 1. `zolvery-backup` copies a remote database into a SQLite file and back, driven by the derived schema. Moving between local and remote storage is an ordinary restore.
- A copy into DSQL checks sizes first, writes in batches, and compares checksums. Markers on the volume and in the cluster block startup after an interruption.
- A restore into a newer schema is refused unless `--rebuild-schema` is given. Then, after checking the whole archive, it drops the tables and builds the schema of the running release.
- `storage.json` on the volume records that data lives remotely, so a server with local settings can't start on an empty database.
- `zolvery-backup migrate --yes` applies remote schema changes before the server starts. The build embeds the migrations in the command.
- The journal of deletions stays on the volume and is mirrored to S3 before a write returns.

## Alternatives

- A native dump format for DSQL: a second format, and no way back to SQLite.
- Native DSQL backups: they leave out files and the journal, and restore into a new cluster.

## Consequences

- A backup must read the whole database within DSQL's 5-minute transaction limit.
- A remote restore isn't atomic and is finished by running it again.
- The commands stay switched off until every feature runs on DSQL, because hosts read a working `migrate` as readiness.
