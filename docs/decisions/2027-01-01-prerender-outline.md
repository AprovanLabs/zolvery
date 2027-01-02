# Prerendered pages laid over one outline

- **Status**: accepted. Amends [prerendered pages in stretches](2027-01-01-prerendered-stretches.md).
- **Date**: 2027-01-01

## Context

The build compared every version of a page with the version that has everything off. Optional sections that sit side by side all fell into the same gap of that version, so they became one stretch stored for every combination of their facts. Adding two telemetry facts brought one stretch of `/privacy` to 12 facts and 18,432 versions. `prerendered.json` grew to 29 MB, and the server, which holds it in memory, idled above `startBytes`, the limit past which it starts no worker to make puzzles.

## Decision

The build lays every version it tries over one outline that holds all of their elements in order. Each version is that outline with some elements left out, so each optional section has a place of its own and depends only on the facts that change it. Neighboring elements share a stretch only when the same facts change them. The file's format and the way the server reads it stay the same.

One stretch may have at most 256 versions, and the whole file at most 1 MiB. Past either, the build fails before rendering the combinations, and for a stretch it names the facts involved.

## Alternatives

- Putting fixed text between sections of `/privacy`: the next feature could bring the problem back.
- Keeping only the combinations some server uses: the build doesn't know how servers are set up.

## Consequences

- A paragraph whose wording depends on many facts at once fails the build. Give each fact its own element.
