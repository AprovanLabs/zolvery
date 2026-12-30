# 0013. One hardened container behind a shared proxy

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Zolvery runs beside other services on a small shared host. The host's owner provides the reverse proxy, certificates, and rollouts. Zolvery executes code written by makers.

## Decision

This repository supplies a container image, a Compose file, and a backup command in `deploy/`. The container runs without root or privileges on a read-only filesystem, capped at 200 MB of memory and half a core. It joins a network the host creates and publishes no port.

The public address comes only from `ORIGIN`. Forwarded client addresses are believed only from `TRUSTED_PROXIES`.

Backups are taken online. The backup command holds a lock that postpones deletion of stored files, snapshots SQLite, and then copies the files. One server at a time may use a data folder.

## Alternatives

- A dedicated server with its own deploy script: more cost and operations than a pilot needs.
- Continuous replication to object storage: needs another long-running process and cloud credentials on the host.
- Stopping the server for each backup: simpler, but interrupts play.
- Trusting `X-Forwarded-Host` and `X-Forwarded-Proto`: unnecessary when the site has one known address.

## Consequences

- Rollouts briefly interrupt service, because only one server can hold the data.
- Rolling back across a migration means restoring a backup.
- Features that store files must write them before referencing them in the database and remove them through `Blobs.delete`.
- Scheduling backups and copying them off the host is left to the host.
