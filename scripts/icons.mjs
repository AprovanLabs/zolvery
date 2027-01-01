// Redraws Zolvery's icons after its logo changes: pnpm icons
import { run } from './run.mjs';

const { writeIcons } = await run('scripts/app-icons.ts');
await writeIcons();
