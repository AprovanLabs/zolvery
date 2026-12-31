# 0087. Stored files in S3 or on disk

- **Status**: accepted
- **Date**: 2026-12-31

## Context

The hosted service is moving its data off the host's disk, while self-hosters keep local files. Features opened folders under `DATA_DIR` themselves, editor previews wrote files directly, and a failed read looked like a missing file. The server has little memory to spare.

## Decision

- Features get stored files from `app.blobs(folder)`. `ZOLVERY_STORAGE` chooses local files, the default, or S3. Editor previews use the same interface.
- Hashing, sweeping, and postponing removal during a backup are shared in `core/storage/blobs.ts`. An adapter only reads, writes, removes, and lists. Every adapter passes one test suite.
- S3 keys match local paths. The server serves files itself, through the shared file cache, so headers and access checks stay in one place.
- Only a missing file reads as null. Other failures reject, and requests answer 503.
- A small Signature Version 4 signer and HTTP client replace the AWS SDK. Credentials come from the standard `AWS_*` variables.
- `Storage.list()`, `Storage.open()`, and `copyBlobs()` let backup and restore work over either adapter.

## Alternatives

- The AWS SDK: far more code and memory for four calls.
- Redirecting browsers to S3: loses the server's headers and access checks.

## Consequences

- Run one server per bucket or prefix, since sweeps assume a single writer.
- A file in S3 is at most 4 MB and is read whole.
- `deletions.jsonl` is an append log and stays in `DATA_DIR`.
- `zolvery-backup` has to adopt these functions before S3 is used for real data.
