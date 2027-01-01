import { describe, it } from 'vitest';
import { wholeServer } from './server';
import { adapterSuite, schemaSuite } from './suite';
import { remote, remoteBackend } from './testing';

const kind = remote();
describe.runIf(kind)(`on ${kind ?? 'a remote database'}`, () => {
  if (!kind) return it('is skipped', () => {});
  adapterSuite(kind, () => remoteBackend());
  // `statements.test.ts` covers Postgres. DSQL reuses the schema built here.
  schemaSuite(
    kind,
    () => remoteBackend(),
    kind === 'dsql' ? (b) => wholeServer((o) => b.store(o)) : undefined,
  );
});
