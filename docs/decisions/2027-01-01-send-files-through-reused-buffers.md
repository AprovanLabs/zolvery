# Send large files through reused buffers

- **Status**: accepted
- **Date**: 2027-01-01

## Context

`send()` read every immutable file up to 2 MB into a new buffer and kept it in an 8 MB cache. Game frames grew to about 1.1 MB as the kit inside each one grew, so the cache held seven of them. Under the smoke test's 40 clients, which ask for 61 different frames, the server kept allocating buffers that waited for garbage collection. Node's heap cap doesn't cover them. The server's processes reached 165–190 MB of the 200 MB limit, and the kernel sometimes killed it. The smoke test then reported only a dropped connection, because it stopped before checking for a restart.

## Decision

Immutable files on disk up to 128 KB still go through the shared cache. Every other file on disk is sent in 128 KB pieces through a fixed pool of 64 reused buffers, 8 MB in all (`BUDGET.fileSend`). This replaces the `createReadStream` path.

A response holds one buffer, from reading a piece until the socket has taken it. There is one buffer for each request allowed in flight, so a slow reader holds up only itself, and the 30-second stall limit still drops it. Should more responses need a buffer, they take turns piece by piece in a bounded queue.

A buffer returns to the pool only after its write has succeeded, and only the bytes just read are written. If a write fails or the response closes first, that buffer is thrown away.

`deploy/smoke.sh` samples `anon` in the cgroup's `memory.stat` and fails above 165 MB. After any failure it prints the restart count, out-of-memory events, and `memory.events`.

## Alternatives

- `createReadStream` for large files: it allocates for every piece. With 32 KB pieces it saved about 35 MB but slowed responses enough that self-play timed out. With 256 KB pieces it saved little.
- Fewer requests in flight, or fewer whole-file reads at once: the first turns readers away, and the second still allocates.
- A higher memory limit: needs the host's agreement and leaves the allocations in place.
- Judging `memory.peak`: it counts file cache and can read 200 MB while processes hold 100 MB.

## Consequences

- Memory for sending files from disk no longer grows with file size or traffic.
- Large files are read from disk, usually from the kernel's cache, on every request.
- Files in S3 are still read whole and served from the shared cache.
- The sampled peak can miss a spike shorter than about 50 ms.
