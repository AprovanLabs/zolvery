// Writes takes and stills under WORK: takes/<name>/NNNNN.jpg plus meta.json, and stills/<name>.png.
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { FPS, WORK, dir, ff, json } from './env.mjs';

/** Empties and returns the folder for a take. */
export function fresh(name) {
  const d = `${WORK}/takes/${name}`;
  rmSync(d, { recursive: true, force: true });
  return dir(d);
}
export function saveMeta(name, m) {
  const meta = { slug: '', fps: FPS, marks: {}, taps: [], drags: [], sounds: [], regions: {}, ...m };
  writeFileSync(`${WORK}/takes/${name}/meta.json`, JSON.stringify(meta));
  console.log(`take ${name}: ${(meta.frames / FPS).toFixed(1)}s, ${meta.sounds.reduce((a, s) => a + s.play.length, 0)} sounds`, JSON.stringify(meta.marks));
  return meta;
}
export const stillFile = (name) => `${dir(`${WORK}/stills`)}/${name}.png`;

/** Contact sheet of a take for review. */
export function sheet(name, cols = 6, rows = 2) {
  const d = `${WORK}/takes/${name}`;
  if (!existsSync(`${d}/meta.json`)) return;
  const step = Math.max(1, Math.floor(json(`${d}/meta.json`).frames / (cols * rows)));
  ff('-framerate', FPS, '-i', `${d}/%05d.jpg`, '-vf', `select='not(mod(n\\,${step}))',scale=300:-2,tile=${cols}x${rows}:padding=4:color=gray`, '-frames:v', 1, `${dir(`${WORK}/review/takes`)}/${name}.jpg`);
}
