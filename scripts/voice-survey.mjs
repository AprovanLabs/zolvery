// Measures how many voice moves can be highlighted on the board. Run `pnpm build` first.
// pnpm voice-survey [slug...] [--show] [--save file] [--from file]
import { run } from './run.mjs';

const { main } = await run('scripts/voice-survey/main.ts');
await main(process.argv.slice(2));
