# GitHub checks run nightly and on request

- **Status**: accepted. Supersedes the chosen tests in [lighter checks on pull requests](2026-12-31-lighter-checks-on-pull-requests.md). The rest of that record stands.
- **Date**: 2027-01-01

## Context

Changes are checked on the machines that make and merge them, with the jobs `pnpm ci:local` runs. GitHub Actions ran the same jobs again for every pull request and every push to `main`. That was about 85% of this repository's runner time, and a full run cost about 55 runner minutes. The organization shares about 20 runners, so a burst of 50 pull requests in half an hour held up every repository in it. Most of those pull requests had merged before their runs finished, and deploys didn't wait for the runs on `main`.

## Decision

The **Check** workflow in `.github/workflows/check.yml` runs in three cases:

- once a night on `main`, at 09:23 UTC;
- on a push to a branch under `ci/`, so that agents and people who can push but can't start a workflow may still ask for a run;
- when started by hand.

Every run tests everything. `scripts/select-e2e.ts`, which chose browser tests for pull requests, is gone. The jobs stay in the workflow file, where `pnpm ci:local` reads them.

## Alternatives

- Canceling runs when a pull request merges: it needs a second workflow with write access and saves only the fifth of pull request runner time spent after the merge.
- Skipping only some authors' branches: nearly every pull request came from the same kind of branch.
- No scheduled run: a change that reached `main` unchecked would go unnoticed.
- Deleting the workflow: `pnpm ci:local` reads its jobs from it, and there would be no second place to run them.

## Consequences

- Whoever merges a change runs the full checks on it first.
- Pull requests show no GitHub checks, except for the native apps' workflows.
- A problem that only GitHub's runners show, or that an unchecked change brought in, appears in the next nightly run.
- The iOS, Apple Watch, and Android workflows keep their triggers.
