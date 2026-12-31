import { describe, it } from 'vitest';
import { adapterSuite, schemaSuite } from './suite';
import { remote, remoteBackend } from './testing';

const kind = remote();
describe.runIf(kind)(`on ${kind ?? 'a remote database'}`, () => {
  if (!kind) return it('is skipped', () => {});
  adapterSuite(kind, () => remoteBackend());
  schemaSuite(kind, () => remoteBackend());
});
