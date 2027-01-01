// Speech in and out through OpenRouter: speak a line, transcribe a recording,
// and `utter()`, which does both and keeps what a video needs.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { FPS, WORK, dir, ff, json } from '../kit/env.mjs';
import { SR, decode } from '../audio/dsp.mjs';

/** The voice demos use unless told otherwise. `VOICE_SPEAKER=model:voice` changes it. */
export const SPEAKER = process.env.VOICE_SPEAKER ?? 'elevenlabs/eleven-v4:jessica';
export const EARS = process.env.VOICE_EARS ?? 'elevenlabs/scribe-v2';

export async function call(path, body) {
  for (let k = 0; ; k++) {
    const t = performance.now();
    try {
      const r = await fetch('https://openrouter.ai/api/v1/' + path, { method: 'POST', headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 300));
      return { buf: Buffer.from(await r.arrayBuffer()), ms: performance.now() - t };
    } catch (e) { if (k > 3 || /^40[0134]/.test(e.message)) throw e; await new Promise((s) => setTimeout(s, 2500 * (k + 1))); }
  }
}

export const speak = (model, voice, input, o = {}) => call('audio/speech', { model, voice, input, response_format: 'mp3', ...o });
export async function hear(model, file, o = {}) {
  const r = await call('audio/transcriptions', { model, input_audio: { data: readFileSync(file).toString('base64'), format: extname(file).slice(1) }, language: 'en', ...o });
  return { ...JSON.parse(r.buf), ms: r.ms };
}

export const key = (...parts) => createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

/** Loudness of each video frame, 0 to 1. */
function levels(x) {
  const per = SR / FPS, out = [];
  for (let i = 0; i < x.length; i += per) {
    let s = 0, n = 0;
    for (let j = Math.floor(i); j < Math.min(x.length, i + per); j++, n++) s += x[j] * x[j];
    out.push(Math.sqrt(s / Math.max(1, n)));
  }
  const top = Math.max(...out, 1e-4);
  return out.map((v) => +(Math.min(1, v / top) ** 0.7).toFixed(2));
}

/**
 * One spoken line, cached under WORK/voice. `line` is text for the synthetic voice, or
 * `{ file }` for a real recording. Returns { said, heard, audio, dur, words: [[word, start, end]], level, speaker, ears }.
 * `audio` is relative to WORK. `heard` is the transcript, which is all the decision model sees.
 * `tempo` speeds the line up a little without changing its pitch.
 */
export async function utter(line, { speaker = SPEAKER, ears = EARS, tempo = 1, instructions } = {}) {
  const own = typeof line === 'object' ? line.file : null;
  const id = key(own ? readFileSync(own).toString('base64') : [line, speaker, instructions], ears, tempo);
  const d = dir(`${WORK}/voice/lines`), meta = `${d}/${id}.json`, audio = `voice/lines/${id}.wav`;
  if (existsSync(meta)) return json(meta);
  let raw = own;
  if (!own) {
    const cut = speaker.indexOf(':'), model = speaker.slice(0, cut), voice = speaker.slice(cut + 1);
    const format = /^(google|heygen)\//.test(model) ? (/^google/.test(model) ? 'wav' : 'pcm') : 'mp3';
    const { buf } = await speak(model, voice, line, { response_format: format, ...(instructions ? { instructions } : {}) });
    raw = `${d}/${id}.src`;
    writeFileSync(raw, buf);
    if (format === 'pcm') { ff('-f', 's16le', '-ar', 24000, '-ac', 1, '-i', raw, '-f', 'wav', raw + '.wav'); writeFileSync(raw, readFileSync(raw + '.wav')); rmSync(raw + '.wav'); }
  }
  // Trim silence at both ends and even out the level.
  const trim = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.04';
  ff('-i', raw, '-af', [trim, 'areverse', trim, 'areverse', ...(tempo !== 1 ? [`atempo=${tempo}`] : []), 'highpass=f=70', 'acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120', 'apad=pad_dur=0.06'].join(','), '-ac', 1, '-ar', SR, `${WORK}/${audio}`);
  if (!own) rmSync(raw);
  const mp3 = `${d}/${id}.mp3`;
  ff('-i', `${WORK}/${audio}`, '-b:a', '128k', mp3);
  let t;
  try { t = await hear(ears, mp3, { response_format: 'verbose_json', timestamp_granularities: ['word'] }); }
  catch (e) { if (!/^400/.test(e.message)) throw e; t = await hear(ears, mp3); }
  rmSync(mp3);
  const x = decode(`${WORK}/${audio}`), dur = x.length / SR;
  const heard = (t.text ?? '').replace(/\s+/g, ' ').trim();
  if (!heard) throw new Error(`Nothing was heard in "${own ?? line}"`);
  const parts = heard.split(' ');
  const timed = (t.words ?? []).filter((w) => w.word?.trim() && (w.type ?? 'word') === 'word');
  const words = parts.map((w, i) => (timed.length === parts.length ? [w, +timed[i].start.toFixed(3), +timed[i].end.toFixed(3)] : [w, +((dur * i) / parts.length).toFixed(3), +((dur * (i + 1)) / parts.length).toFixed(3)]));
  const out = { said: own ?? line, heard, audio, dur: +dur.toFixed(3), words, level: levels(x), speaker: own ? 'recording' : speaker, ears };
  writeFileSync(meta, JSON.stringify(out));
  return out;
}
