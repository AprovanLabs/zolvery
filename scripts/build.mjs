import { run } from './run.mjs';

const { buildAll } = await run('scripts/build.ts');
await buildAll({ check: !process.argv.includes('--skip-checks') });
