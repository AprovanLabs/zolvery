// Bundles and runs a TypeScript file here: node marketing/voice/run.mjs legal collect out.json
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, symlinkSync } from 'node:fs';
import { KIT, REPO, WORK, dir } from '../kit/env.mjs';

const [name, ...args] = process.argv.slice(2);
dir(`${WORK}/build`);
if (!existsSync(`${WORK}/node_modules`)) symlinkSync(`${REPO}/node_modules`, `${WORK}/node_modules`, 'dir');
const outfile = `${WORK}/build/voice-${name}.mjs`;
await build({ entryPoints: [`${KIT}/voice/${name}.ts`], outfile, bundle: true, format: 'esm', platform: 'node', external: ['@playwright/test', 'playwright', 'playwright-core', '@aprovan/rules-sandbox/host', 'esbuild'], jsx: 'automatic', logLevel: 'error',
  loader: { '.txt': 'text', '.css': 'empty', '.svg': 'text', '.woff2': 'empty', '.mp3': 'empty' }, define: { 'process.env.NODE_ENV': '"production"', __KIT__: JSON.stringify(KIT) },
  banner: { js: "import {createRequire as __cr} from 'module';const require=__cr(import.meta.url);" } });
process.exit(spawnSync(process.execPath, [outfile, ...args], { stdio: 'inherit' }).status ?? 1);
