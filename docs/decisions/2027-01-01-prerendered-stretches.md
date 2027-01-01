# Prerendered pages in stretches

- **Status**: accepted. Extends [prerendered pages](2027-01-01-google-branding.md).
- **Date**: 2027-01-01

## Context

The build rendered the privacy page for every combination of facts a server can report. With widgets and voice control added, that grew to thousands of versions, most of which repeat each other. The build also assumed every new field of `PrivacyContact` was on or off, and `voice` names a provider.

## Decision

The build splits a page into stretches and stores each one only for the facts that change it. It finds those facts by trying each one alone, with all others on, and in pairs, then checks the result against a fixed sample of mixed combinations and widens any stretch that doesn't fit.

A field with several values lists them in `PRIVACY_CHOICES` in `packages/kit/src/platform/prerender.ts`. A test reads the type of `PrivacyContact` and fails when a value is missing. The server leaves out a page when a listed field holds an unknown value.

## Alternatives

- Keeping every combination: the file and the build grow with each new fact.
- Rendering React on the server: more memory in a small container.

## Consequences

- An effect that needs three particular facts together, and that the sample misses, could be left out of the prerendered page.
- A field with free text needs handling of its own, as `contact` has.
