import { it } from 'vitest';
import { wholeServer } from './server';
import { remote } from './testing';
import { testStore } from './teststore';

// On DSQL this runs inside the schema test of `remote.test.ts`.
it.skipIf(remote() === 'dsql')(
  'keeps busy requests to few statements with every feature loaded',
  () => wholeServer((o) => testStore(':memory:', o)),
);
