// Runs the database tests on Postgres (`pnpm test:pg`) or Aurora DSQL (`pnpm test:dsql`).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { run } from './run.mjs';

const [kind, ...rest] = process.argv.slice(2);
const src = 'apps/server/src';
const need =
  kind === 'dsql' ? ['ZOLVERY_DSQL_ENDPOINT', 'ZOLVERY_DSQL_SCHEMA'] : ['ZOLVERY_TEST_POSTGRES'];
const missing = need.filter((n) => !process.env[n]);
if (missing.length) {
  console.error(`Set ${missing.join(' and ')}. See ${src}/core/db/README.md.`);
  process.exit(1);
}
if (kind === 'dsql' && !process.env.ZOLVERY_DSQL_SCHEMA.startsWith('test_')) {
  console.error('ZOLVERY_DSQL_SCHEMA must begin with test_.');
  process.exit(1);
}
const { PENDING } = await run(`${src}/core/db/pending.ts`);
const paths = [`${src}/core/db/`];
if (kind === 'postgres')
  for (const d of readdirSync(src, { withFileTypes: true }))
    if (d.isDirectory() && d.name !== 'core' && !PENDING.includes(d.name))
      paths.push(`${src}/${d.name}/`);
// DSQL tests share one schema.
const serial = kind === 'dsql' ? ['--no-file-parallelism', '--reporter=verbose'] : [];
const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...serial, ...(rest.length ? rest : paths)], {
  stdio: 'inherit',
  env: { ...process.env, ZOLVERY_TEST_DB: kind },
});
process.exit(r.status ?? 1);
