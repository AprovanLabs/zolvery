// Downloads CC0 instrument samples from the Versilian Community Sample Library
// and VSCO 2 Community Edition, pinned in samples.json, and caches them as mono float files.
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { KIT, SAMPLES, dir, ff, json } from '../kit/env.mjs';
import { SR } from './dsp.mjs';

const { commits, sets } = json(`${KIT}/audio/samples.json`);
export const INSTRUMENTS = Object.keys(sets);

export function samplesOf(name) {
  const s = sets[name];
  if (!s) throw new Error('unknown instrument ' + name);
  return s.files.map((file) => ({
    file,
    out: `${SAMPLES}/${name}/${file.replace(/\.wav$/i, '').replace('#', 's')}.f32`,
    url: `https://raw.githubusercontent.com/sgossner/${s.repo}/${commits[s.repo]}/${`${s.dir}/${file}`.split('/').map(encodeURIComponent).join('/')}`,
  }));
}

async function fetchOne({ url, out }) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url} ${r.status}`);
      writeFileSync(out + '.wav', Buffer.from(await r.arrayBuffer()));
      ff('-i', out + '.wav', '-t', 4, '-ac', 1, '-ar', SR, '-f', 'f32le', out + '.part');
      renameSync(out + '.part', out);
      rmSync(out + '.wav');
      return;
    } catch (e) { if (k === 3) throw new Error(`could not download a music sample: ${e.message}`); }
  }
}

/** Fetches whatever samples these instruments still need. */
export async function ensureSamples(names = INSTRUMENTS) {
  const jobs = [];
  for (const n of names) { dir(`${SAMPLES}/${n}`); jobs.push(...samplesOf(n).filter((s) => !existsSync(s.out))); }
  if (!jobs.length) return;
  console.log(`downloading ${jobs.length} music samples to ${SAMPLES}`);
  await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) await fetchOne(jobs.pop()); }));
}
