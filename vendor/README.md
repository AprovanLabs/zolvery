# Vendored packages

Shared packages that aren't on npm yet live here as built tarballs. `packages.json` records where each came from and its SHA-256. `pnpm.overrides` in the root `package.json` points every workspace package at the file, and `pnpm-lock.yaml` holds its integrity hash. `vendor.test.ts` checks all three offline.

## Add or update

```sh
pnpm vendor https://github.com/AprovanLabs/aprovan/releases/download/<tag>/<file>.tgz <sha256>
pnpm vendor ./aprovan-patchwork-<commit>.tgz <sha256> "AprovanLabs/aprovan@<commit>"
```

The script refuses a tarball whose hash differs, replaces the earlier one, updates every `package.json` that uses the package, and runs `pnpm install`. For a new package, then add `"<name>": "<version>"` to each `package.json` that imports it.

Put the commit in the file name of a local build. Only commit code that may be public, with its license inside the tarball.

## Move to npm

Once a package is published, delete its tarball, its entry in `packages.json`, and its override, then run `pnpm install`. The manifests already name the exact version.
