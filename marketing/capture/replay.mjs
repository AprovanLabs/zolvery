// Preloaded into the local Zolvery server (node --import replay.mjs dist/server.mjs).
// It answers the server's model calls with recorded answers, so nothing reaches a model.
// The capture script can hold replies over IPC to film the "working" screen.
import { isMainThread } from 'node:worker_threads';
import { runs } from '../kit/runs.mjs';

if (isMainThread) install();
function install() {
  const all = Object.values(runs());
  const orig = globalThis.fetch;
  let hold = false, last = null;
  const waiting = [], deciding = new Map();
  let ids = 0;
  process.on('message', (m) => {
    if (m?.id) { deciding.get(m.id)?.(m.answers); deciding.delete(m.id); return; }
    if (m === 'hold') hold = true;
    if (m === 'next') waiting.shift()?.();
    if (m === 'release') { hold = false; waiting.splice(0).forEach((f) => f()); }
    process.send(m);
  });
  process.on('disconnect', () => process.exit(0));

  const reply = (text) => new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { cost: 0.001 } }), { status: 200, headers: { 'content-type': 'application/json' } });

  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('openrouter.ai')) return orig(url, init);
    const { messages, state, questions } = JSON.parse(init.body);
    if (questions) {
      // Voice control's questions go to the capture script, which holds the recorded answers.
      const id = ++ids, answers = await new Promise((ok) => { deciding.set(id, ok); process.send({ id, ask: { state, questions } }); });
      return new Response(JSON.stringify(answers ? { answers, usage: { cost: 0.0001 } } : { error: { message: 'No recorded answer' } }), { status: answers ? 200 : 400, headers: { 'content-type': 'application/json' } });
    }
    const sys = String(messages[0].content), first = String(messages[1].content);
    if (hold) await new Promise((r) => waiting.push(r));
    if (sys.startsWith('You draw icons')) return reply(last?.files['icon.svg'] ?? 'No icon.');
    if (messages.length > 2) {
      console.error('The server asked for a repair of', last?.id, messages.at(-1).content);
      return reply('SUMMARY: Nothing more to change.');
    }
    const asked = first.slice(first.lastIndexOf('The maker asks:\n') + 16).trim();
    const r = all.find((x) => x.prompt.trim() === asked);
    if (!r) { console.error('No recorded answer for', asked); return reply('SUMMARY: No recording.'); }
    last = r;
    const shown = [...first.matchAll(/^<<<FILE (\S+)$/gm)].map((m) => m[1]);
    const write = r.changed.filter((p) => p !== 'icon.svg');
    const drop = r.from ? [] : shown.filter((p) => !(p in r.files));
    return reply(`SUMMARY: ${r.summary}\n\n` + [...drop.map((p) => `<<<DELETE ${p}>>>`), ...write.map((p) => `<<<WRITE ${p}\n${r.files[p].replace(/\n$/, '')}\n>>>END`)].join('\n\n'));
  };
}
