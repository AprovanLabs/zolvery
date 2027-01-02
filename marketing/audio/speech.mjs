// Spoken lines for voice control takes. A line's recording is found by its words in
// WORK/voice, or in the folder MARKETING_VOICE names: "Knight to f3" is knight-to-f3.m4a (or .wav, .mp3).
// With --yes, a synthetic voice speaks the lines that have no recording.
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { WORK, dir, ff, probe } from '../kit/env.mjs';
import { SR } from './dsp.mjs';

const KINDS = ['wav', 'm4a', 'mp3', 'aac', 'ogg', 'flac'];
const [MODEL, VOICE] = (process.env.MARKETING_SPEAKER ?? 'elevenlabs/eleven-v4:jessica').split(':');

export const live = () => process.env.MARKETING_YES === '1';
export const slugOf = (text) => text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function find(text) {
  for (const d of [process.env.MARKETING_VOICE, `${WORK}/voice`].filter(Boolean))
    for (const k of KINDS) if (existsSync(`${d}/${slugOf(text)}.${k}`)) return `${d}/${slugOf(text)}.${k}`;
  return null;
}

async function speak(text) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('Set OPENROUTER_API_KEY to have lines spoken, or record them yourself');
  const r = await fetch('https://openrouter.ai/api/v1/audio/speech', {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, voice: VOICE, input: text, response_format: 'mp3' }), signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`Speaking "${text}" failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const file = `${dir(`${WORK}/voice`)}/${slugOf(text)}.mp3`;
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

/**
 * The recording of a line, trimmed of silence and copied to `out` (relative to WORK).
 * Returns { audio, dur }, or { dur } alone when the line has no recording.
 */
export async function line(text, out) {
  const src = find(text) ?? (live() ? await speak(text) : null);
  if (!src) return { dur: Math.max(0.6, 0.32 * text.split(/\s+/).length) };
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04';
  ff('-i', src, '-af', `${trim},areverse,${trim},areverse,highpass=f=70,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120,apad=pad_dur=0.06`, '-ac', 1, '-ar', SR, `${WORK}/${out}`);
  const dur = +probe(`${WORK}/${out}`, 'format=duration');
  if (!(dur > 0.1)) { rmSync(`${WORK}/${out}`); throw new Error(`${src} holds no speech`); }
  return { audio: out, dur: +dur.toFixed(3) };
}
