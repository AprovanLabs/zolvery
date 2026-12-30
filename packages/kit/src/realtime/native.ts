// Runs a rules program in native JavaScript on the maker's own machine or at
// build time. The server never uses this.
import { spawn } from 'node:child_process';
import type { PackedGame } from '../compile';
import type { TraceUpload } from '../platform/replay';
import type { MatchConfig } from '../runtime/protocol';
import type { Executor } from '../runtime/rules';
import { crossCheck } from './crosscheck';
import { REPLAY } from './tape';
import { checkTrace, fingerprint, type Recorded, sampleConfig } from './trace';

const NATIVE_MS = 10_000;
const MAX_OUT = 1024 * 1024;

// A separate process without permissions. Only strings leave its context.
const CHILD = `
const vm = require('node:vm');
let text = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (text += d));
process.stdin.on('end', () => {
  const { program, after } = JSON.parse(text);
  const options = { timeout: ${NATIVE_MS} };
  try {
    const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
    vm.runInContext(program, ctx, options);
    process.stdout.write(String(vm.runInContext(after, ctx, options)));
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: String((e && e.message) || e).slice(0, 300) }));
  }
});`;

const after = (config: MatchConfig) => `(function (run) {
  var call = function (op, input) { var r = run(op, input); if (!r.ok) throw new Error(r.error); return r.value; };
  try { return JSON.stringify(call('sample', { match: call('start', ${JSON.stringify(config)}), steps: ${REPLAY.steps} })); }
  catch (e) { return JSON.stringify({ error: String(e && e.message || e).slice(0, 300) }); }
})(globalThis.__run)`;

/** Records the sample run in native JavaScript. */
export function recordNatively(game: PackedGame, config: MatchConfig): Promise<Recorded> {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      ['--permission', '--max-old-space-size=64', '-e', CHILD],
      { env: {}, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    let out = '';
    const stop = (error: string) => {
      child.kill('SIGKILL');
      done({ error });
    };
    const timer = setTimeout(() => stop('It took too long'), NATIVE_MS);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      out += d;
      if (out.length > MAX_OUT) stop('It is too large');
    });
    child.on('error', (e) => stop(e.message));
    child.stdin.on('error', () => {});
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out);
        if (r.error !== undefined) done({ error: String(r.error).slice(0, 300) });
        else done(checkTrace(r));
      } catch {
        stop('It failed or used too much memory');
      }
    });
    child.stdin.end(JSON.stringify({ program: game.rules, after: after(config) }));
  });
}

/** The cross-engine check with both engines on this machine. */
export const localCrossCheck = (executor: Executor) => crossCheck(executor, recordNatively);

/** What to send a server before it checks `game`, if anything. */
export async function traceUpload(game: PackedGame): Promise<TraceUpload | null> {
  const config = sampleConfig(game.manifest);
  if (!config) return null;
  return { rules: fingerprint(game.rules), recorded: await recordNatively(game, config) };
}
