# 0020. Aprovan operates hosting

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Zolvery runs on a host that Aprovan shares among several services. Aprovan's tooling in `infra/aws/box/zolvery` of AprovanLabs/aprovan deploys and backs up what `deploy/` supplies.

## Decision

Aprovan runs every rollout and takes backups with `zolvery-backup`, keeping them for 30 days. `deploy/compose.yml`, the `zolvery-backup` stdin and stdout interface, `deploy/zolvery.caddy`, and `FRAME_ORIGIN` change only with Aprovan's agreement.

## Alternatives

- Letting Zolvery deploy itself: faster rollouts, but gives this repository access to a host shared with other services.

## Consequences

- Merging deploys nothing. Each rollout is a request to Aprovan.
- `/privacy` says deleted data can stay in backups for up to 30 days, so a change in retention also changes that page.
- `deploy/backup.sh` serves only hosts other than production.
