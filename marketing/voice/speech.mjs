// Speaks each command aloud with a synthetic voice and transcribes it back.
// node marketing/voice/speech.mjs cases.json out.json [stt-model]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const [inp, out, stt = 'nvidia/parakeet-tdt-0.6b-v3'] = process.argv.slice(2);
const dir = process.env.AUDIO ?? '/tmp/va/audio'; mkdirSync(dir, { recursive: true });
const VOICES = ['af_heart', 'am_michael', 'bf_emma', 'bm_george', 'af_bella', 'am_adam', 'bf_isabella', 'bm_lewis', 'af_sky', 'am_eric'];
const call = async (path, body) => {
  for (let k = 0; ; k++) {
    const t = performance.now();
    try {
      const r = await fetch('https://openrouter.ai/api/v1/' + path, { method: 'POST', headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200));
      return { buf: Buffer.from(await r.arrayBuffer()), ms: performance.now() - t };
    } catch (e) { if (k > 3) throw e; await new Promise((s) => setTimeout(s, 1500 * (k + 1))); }
  }
};
const cases = JSON.parse(readFileSync(inp, 'utf8'));
const q = cases.map((c, i) => [c, i]), res = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (q.length) {
    const [c, i] = q.shift();
    const voice = VOICES[i % VOICES.length], f = `${dir}/${createHash('md5').update(voice + c.say).digest('hex')}.mp3`;
    try {
      if (!existsSync(f)) writeFileSync(f, (await call('audio/speech', { model: 'hexgrad/kokoro-82m', input: c.say, voice, response_format: 'mp3' })).buf);
      let g = f;
      if (process.env.NOISE) {
        g = f.replace('.mp3', '.n.mp3');
        if (!existsSync(g)) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=${process.env.NOISE}:r=24000`, '-filter_complex', '[0][1]amix=inputs=2:duration=first:normalize=0', '-ar', '16000', g]);
      }
      const r = await call('audio/transcriptions', { model: stt, input_audio: { data: readFileSync(g).toString('base64'), format: 'mp3' }, language: 'en' });
      const j = JSON.parse(r.buf);
      res[i] = { ...c, heard: j.text || '(silence)', voice, sttMs: Math.round(r.ms), sttCost: j.usage?.cost ?? 0 };
    } catch (e) { console.error(e.message); }
  }
}));
writeFileSync(out, JSON.stringify(res.filter(Boolean)));
console.log(res.filter(Boolean).length);
