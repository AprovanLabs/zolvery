// Runs every job of .github/workflows/check.yml on this machine.
//   pnpm ci:local [--skip <job>[,<job>]] [--workers <n>]
// Builds once, runs the container test alongside the rest, and gives the
// browser tests more workers than one CI runner has.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createWriteStream, mkdtempSync, readFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export interface Job {
  id: string;
  /** Commands of its steps, without installing dependencies. */
  steps: string[];
  env: Record<string, string>;
  /** Whether it needs services, such as a database. */
  services: boolean;
  /** Whether some step is too involved to read here. */
  unclear: boolean;
}

/** Reads the jobs of a workflow. Steps it can't read mark their job unclear. */
export function jobsIn(yaml: string): Job[] {
  const jobs: Job[] = [];
  let inside = false;
  let inSteps = false;
  let inEnv = false;
  for (const line of yaml.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.search(/\S/);
    if (indent === 0) inside = line.startsWith('jobs:');
    if (!inside || indent === 0) continue;
    if (indent === 2) {
      jobs.push({
        id: line.trim().replace(/:$/, ''),
        steps: [],
        env: {},
        services: false,
        unclear: false,
      });
      inSteps = inEnv = false;
      continue;
    }
    const job = jobs.at(-1);
    if (!job) continue;
    if (indent === 4) {
      inSteps = line.trim() === 'steps:';
      if (line.trim() === 'services:') job.services = true;
      if (/^\s*(env|uses|if):/.test(line)) job.unclear = true;
      continue;
    }
    if (!inSteps) continue;
    const text = line.trim().replace(/^- /, '');
    if (inEnv && indent > 8) {
      const m = /^(\w+): (.+)$/.exec(text);
      if (m && !m[2].includes('${{')) job.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
      else job.unclear = true;
      continue;
    }
    inEnv = text === 'env:';
    if (/^(if|working-directory|shell|defaults):/.test(text)) job.unclear = true;
    const run = /^run:\s*(.*)$/.exec(text)?.[1];
    if (run === undefined) continue;
    if (!run || /^[|>'"]/.test(run) || run.includes('${{')) job.unclear = true;
    else if (!/^pnpm install\b/.test(run)) job.steps.push(run);
  }
  return jobs;
}

const KNOWN = ['unit', 'e2e', 'container'];

/** Browser tests spend much of their time waiting, so each core takes two. */
export const workersFor = (cores: number) => Math.max(4, Math.min(16, cores * 2));

type Outcome = { id: string; ok: boolean; seconds: number; note?: string };

async function main() {
  const { values } = parseArgs({
    options: { skip: { type: 'string', multiple: true }, workers: { type: 'string' } },
  });
  const skip = new Set((values.skip ?? []).flatMap((s) => s.split(',')));
  const workers = Number(values.workers ?? workersFor(availableParallelism()));
  if (!Number.isInteger(workers) || workers < 1) throw new Error('--workers needs a count');
  const jobs = jobsIn(readFileSync('.github/workflows/check.yml', 'utf8'));
  for (const id of skip)
    if (!jobs.some((j) => j.id === id)) throw new Error(`No job named ${id} to skip`);
  for (const id of KNOWN)
    if (!jobs.some((j) => j.id === id)) throw new Error(`The workflow has no ${id} job`);

  const logs = mkdtempSync(join(tmpdir(), 'zolvery-ci-'));
  const live = new Set<ChildProcess>();
  const stop = () => {
    for (const c of live) if (c.pid) c.kill('SIGTERM');
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => {
      stop();
      process.exit(130);
    });

  const run = (id: string, command: string, env: Record<string, string> = {}) =>
    new Promise<boolean>((done) => {
      const out = createWriteStream(`${logs}/${id}.log`, { flags: 'a' });
      out.write(`$ ${command}\n`);
      const child = spawn('bash', ['-eo', 'pipefail', '-c', command], {
        env: { ...process.env, CI: '1', ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      live.add(child);
      child.stdout.pipe(out, { end: false });
      child.stderr.pipe(out, { end: false });
      child.on('close', (code) => {
        live.delete(child);
        out.end(() => done(code === 0));
      });
    });

  const outcomes: Outcome[] = [];
  const job = async (id: string, work: () => Promise<boolean | string>) => {
    if (skip.has(id)) return;
    console.log(`… ${id}`);
    const at = Date.now();
    const r = await work();
    const o: Outcome = {
      id,
      ok: r === true,
      seconds: Math.round((Date.now() - at) / 1000),
      note: typeof r === 'string' ? r : undefined,
    };
    outcomes.push(o);
    console.log(`${o.ok ? '✓' : '✗'} ${id} (${o.seconds}s)${o.note ? `: ${o.note}` : ''}`);
    if (!o.ok && !o.note) {
      const tail = readFileSync(`${logs}/${id}.log`, 'utf8').trimEnd().split('\n').slice(-60);
      console.log(tail.join('\n'));
    }
  };
  const each = async (id: string, steps: string[], env?: Record<string, string>) => {
    for (const s of steps) if (!(await run(id, s, env))) return false;
    return true;
  };

  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  console.log(`Checking ${head}${dirty ? ' with uncommitted changes' : ''}. Logs in ${logs}`);

  const container = job('container', async () =>
    (await run('container', 'docker info >/dev/null'))
      ? run('container', 'deploy/smoke.sh')
      : 'Docker is not running. Start it, or pass --skip container.',
  );
  await job('install', () =>
    each('install', [
      'pnpm install --frozen-lockfile',
      'pnpm exec playwright install --only-shell chromium',
    ]),
  );
  if (!outcomes.some((o) => o.id === 'install' && !o.ok)) {
    await job('unit', () => run('unit', 'pnpm check'));
    for (const j of jobs.filter((j) => !KNOWN.includes(j.id)))
      await job(j.id, async () => {
        if (j.unclear || !j.steps.length)
          return `Can't read its steps. Run them by hand and pass --skip ${j.id}.`;
        const env = { ...j.env };
        for (const k of Object.keys(env)) if (process.env[k]) env[k] = process.env[k]!;
        const unset = Object.keys(j.env).filter((k) => !process.env[k]);
        if (j.services && (unset.length || !Object.keys(j.env).length))
          return `Needs a service. Provide it and set ${unset.join(', ') || 'it up'}, or pass --skip ${j.id}.`;
        return each(j.id, j.steps, env);
      });
    // `pnpm check` leaves the build behind.
    const built = outcomes.some((o) => o.id === 'unit' && o.ok);
    if (built || skip.has('unit'))
      await job('e2e', () =>
        each('e2e', [
          ...(built ? [] : ['pnpm build --skip-checks']),
          `pnpm e2e --workers=${workers} --reporter=dot`,
        ]),
      );
    else outcomes.push({ id: 'e2e', ok: false, seconds: 0, note: 'not run, because unit failed' });
  }
  await container;

  const failed = outcomes.filter((o) => !o.ok);
  console.log('');
  for (const o of outcomes)
    console.log(`${o.ok ? 'passed ' : 'FAILED '} ${o.id} ${o.seconds}s ${o.note ?? ''}`);
  for (const id of skip) console.log(`skipped  ${id}`);
  console.log(failed.length ? `Failed: ${head}` : `Passed: ${head}`);
  process.exit(failed.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
