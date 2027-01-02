// Films voice control in the real app. A stand-in for the browser's speech recognition
// passes each scripted command to the app, which shows and plays it as it would for a player.
// Commands that need the model replay answers recorded once in a file beside the spec.
import type { Page } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { VOICE_FLAG } from 'zolvery/platform';
import { gate, type VoiceScores } from 'zolvery/voice';
import { openRouterDecisions } from 'repo/apps/server/src/voice/models';
import { KIT, json, sleep } from '../kit/env.mjs';
import { line, live, slugOf } from '../audio/speech.mjs';
import { film, flagged, person, resume, type Film } from './app';
import { inApp, type Capture } from './spec';

/** What the pill can show after a command. `chose` is an option picked from those offered. */
type Kind = 'go' | 'ask' | 'chose' | 'done' | 'note' | 'idle' | 'paused';

export type Said = {
  /** The words the app hears, and the caption. */
  say: string;
  /** What the pill must show next. The take fails on anything else. */
  then?: Kind;
  /** Text the pill must hold then. */
  shows?: string;
  /** Seconds to stay on the answer. A move that plays waits for the next turn unless this is set. */
  hold?: number;
  /** Names this moment, for cuts. The answer is marked with an `r` after the name. */
  mark?: string;
};

export type VoiceTake = {
  /** File under specs/ that keeps the model's answers, such as 'accessibility/voice.json'. */
  answers: string;
  /** Seed, seats, and settings, as sim().start() takes them. */
  open?: any;
  /** Moves played before filming. */
  log?: { seat: number; move: any }[];
  lines: Said[];
  /** Page size in CSS pixels. */
  w?: number; h?: number; dpr?: number;
};

type Kept = { heard: string; of: number; choices: Record<string, number>; none: number; sure?: number; icon?: string };

const round = (v: number) => +v.toFixed(4);
const labelOf = (c: string) => c.split(' (')[0];

/** Answers the model's questions from a file, asking the model for missing ones only with --yes. */
function answers(file: string | null, take: string) {
  const all: Record<string, Kept[]> = file && existsSync(file) ? json(file) : {};
  const kept = (all[take] ??= []);
  const used: Kept[] = [];
  let failed = '';
  const write = () => { if (file && live()) writeFileSync(file, JSON.stringify(all, null, 2) + '\n'); };
  const decide = async ({ state, questions }: any) => {
    const choices = Object.entries<string>(questions.move.criteria).filter(([k]) => k !== 'none').map(([, c]) => c);
    const labels = choices.map(labelOf);
    const fits = (k: Kept) => k.heard === state.heard && Object.keys(k.choices).every((l) => labels.includes(l));
    const same = kept.filter((k) => !used.includes(k) && fits(k));
    let k = same.find((x) => x.of === choices.length) ?? same[0];
    try {
      if (!k) {
        if (!live()) throw new Error(`No recorded answer for "${state.heard}". Run pnpm marketing capture ${take} --recapture --yes to ask the model`);
        const key = process.env.OPENROUTER_API_KEY;
        if (!key) throw new Error('Set OPENROUTER_API_KEY to ask the model');
        const m = openRouterDecisions({ key, model: process.env.ZOLVERY_VOICE_MODEL || undefined });
        const { scores } = await m.score({ ...state, choices }, AbortSignal.timeout(4500));
        k = { heard: state.heard, of: choices.length, choices: Object.fromEntries(scores.choices.map((p, i) => [labels[i], round(p)]).filter(([, p]) => (p as number) >= 0.005)),
          none: round(scores.none), ...(scores.sure !== undefined ? { sure: round(scores.sure) } : {}), ...(scores.icon ? { icon: scores.icon } : {}) };
        // Kept at once, so a later line that fails doesn't lose it.
        kept.push(k); write();
      }
    } catch (e: any) { failed = e.message; throw e; }
    used.push(k);
    const s: VoiceScores = { choices: labels.map((l) => k.choices[l] ?? 0), none: k.none, sure: k.sure, icon: k.icon as any };
    const d = gate(s);
    console.log(`  model: "${state.heard}" (${choices.length} choices) -> ${d.kind} ${d.kind === 'go' ? labels[d.pick] : d.kind === 'ask' ? d.options.map((i) => labels[i]).join(' | ') : ''}`);
    return {
      move: { probabilities: { ...Object.fromEntries(s.choices.map((p, i) => [`m${i}`, p])), none: s.none } },
      ...(s.sure !== undefined ? { sure: { noul: s.sure } } : {}),
      ...(s.icon ? { icon: { choice: s.icon } } : {}),
    };
  };
  return {
    decide,
    check() { if (failed) throw new Error(failed); },
    save() { all[take] = used; write(); },
  };
}

/** Stands in for the browser's speech recognition. */
function microphone() {
  if (window !== window.top) return;
  const w = window as any;
  w.SpeechRecognition = w.webkitSpeechRecognition = class {
    onresult: any = null;
    start() {
      const done: any[] = [];
      w.__say = (transcript: string, isFinal: boolean) => {
        const r = Object.assign([{ transcript }], { isFinal });
        if (isFinal) done.push(r);
        this.onresult?.({ results: isFinal ? done : [...done, r] });
      };
    }
    abort() { w.__say = null; }
  };
}

const look = (p: Page) => p.evaluate(() => ({
  kind: document.querySelector('.voice-opts[data-chosen]') ? 'chose' : document.querySelector('.voice-pill')?.getAttribute('data-kind') ?? '',
  text: document.querySelector('.voice-dock [role=status]')?.textContent ?? '',
}));

async function open(slug: string, t: VoiceTake) {
  const p = await person('Maya', { w: t.w ?? 400, h: t.h ?? 600, dpr: t.dpr ?? 2, clock: true, native: true });
  await p.context().addInitScript(microphone);
  await resume(p, slug, t.open ?? {}, t.log ?? []);
  // Consent happens off camera. Its dialog names the model's provider.
  await p.locator('.topbar').getByRole('button', { name: 'Voice control' }).click();
  await p.getByRole('dialog', { name: 'Play by voice' }).getByRole('button', { name: 'Turn on' }).click();
  await p.locator('.voice-pill[data-kind=idle]').waitFor();
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.mouse.move(1, (t.h ?? 600) - 1);
  await p.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); return document.fonts.ready; });
  await sleep(1500);
  return p;
}

const hear = (p: Page, text: string, final: boolean) => p.evaluate(([t, f]: any) => {
  if (!(window as any).__say) throw new Error('The microphone is off');
  (window as any).__say(t, f);
}, [text, final]);

/** Lets the app answer, holding the clock while the model thinks. */
async function answer(p: Page, r: Film, before: { kind: string; text: string }, busy: () => boolean, A: ReturnType<typeof answers>) {
  for (let i = 0; i < 400; i++) {
    await sleep(25);
    A.check();
    if (busy()) continue;
    const now = await look(p);
    if (now.kind !== 'hear' && (now.kind !== before.kind || now.text !== before.text)) return now;
    if (i > 4) await r.skip(50);
    if (i > 80) return now;
  }
  throw new Error('Voice control did not answer');
}

function watch(p: Page) {
  let n = 0;
  const is = (q: any) => q.url().endsWith('/api/voice/decide');
  p.on('request', (q) => { if (is(q)) n++; });
  p.on('requestfinished', (q) => { if (is(q)) n--; });
  p.on('requestfailed', (q) => { if (is(q)) n--; });
  return () => n > 0;
}

const plays = (kind: string) => ['go', 'chose', 'done'].includes(kind);
const mine = async (p: Page) => { const s = await look(p); return s.kind === 'idle' && !/Waiting for your turn|Getting ready/.test(s.text); };

async function record(name: string, slug: string, t: VoiceTake) {
  const A = answers(`${KIT}/specs/${t.answers}`, name);
  await flagged(VOICE_FLAG, A.decide, async () => {
    const p = await open(slug, t);
    try {
      const busy = watch(p), r = await film(p);
      await r.start(name);
      const said: any[] = [];
      const voices = [];
      for (const [i, l] of t.lines.entries()) voices.push(await line(l.say, `takes/${name}/said-${i}.wav`));
      const mute = t.lines.filter((_, i) => !voices[i].audio).map((l) => slugOf(l.say));
      if (mute.length) console.warn(`! ${name}: no recordings for ${mute.join(', ')}. These lines get captions only. See "Voice control" in marketing/README.md`);
      await r.rec(0.3);
      for (const [i, l] of t.lines.entries()) {
        const v = voices[i], before = await look(p), words = l.say.split(/\s+/);
        r.mark(l.mark ?? `s${i}`);
        const at = r.n;
        // Words arrive as they are spoken.
        let shown = 0;
        await r.rec(v.dur, async (k, n) => {
          const upto = Math.min(words.length, Math.floor(((k / n) * words.length) + 0.4));
          if (upto > shown) { shown = upto; await hear(p, words.slice(0, upto).join(' '), false); }
        });
        await r.rec(0.2);
        await hear(p, l.say, true);
        const got = await answer(p, r, before, busy, A);
        console.log(`"${l.say}" -> ${got.kind}: ${got.text}`);
        if ((l.then && got.kind !== l.then) || (l.shows && !got.text.includes(l.shows)))
          throw new Error(`"${l.say}" gave ${got.kind} "${got.text}", expected ${l.then ?? ''} ${l.shows ?? ''}`);
        r.mark(`${l.mark ?? `s${i}`}r`);
        const entry: any = { f: at, dur: v.dur, text: l.say, audio: v.audio, at: r.n, kind: got.kind, reply: got.text };
        said.push(entry);
        if (l.hold !== undefined) { await r.rec(l.hold); continue; }
        if (plays(got.kind)) {
          if (!(await r.recUntil(async () => (await look(p)).kind === 'done', 6))) throw new Error(`"${l.say}" did not play`);
          r.cue('place', 0.8);
          entry.played = (await look(p)).text;
          await r.rec(0.8);
          if (i < t.lines.length - 1 && !(await r.recUntil(() => mine(p), 10))) throw new Error(`The turn did not come back after "${l.say}"`);
          await r.rec(i < t.lines.length - 1 ? 0.3 : 0.6);
        } else await r.rec(got.kind === 'ask' ? 1.8 : 1.4);
      }
      await r.rec(0.5);
      r.save([], { slug, said });
      A.save();
    } finally { await p.context().close(); }
  });
}

/** A capture of voice control in one game. */
export const voiceTake = (name: string, slug: string, t: VoiceTake): Record<string, Capture> => ({ [name]: inApp([name], () => record(name, slug, t)) });

/** Tries commands without filming and prints what each does. */
export async function tryVoice(slug: string, t: VoiceTake, shots?: string) {
  const A = answers(null, 'try');
  await flagged(VOICE_FLAG, A.decide, async () => {
    const p = await open(slug, t);
    try {
      const busy = watch(p), r = await film(p);
      await r.freeze();
      for (const [i, l] of t.lines.entries()) {
        const before = await look(p);
        await hear(p, l.say, true);
        const got = await answer(p, r, before, busy, A);
        console.log(`"${l.say}" -> ${got.kind}: ${got.text}`);
        if (shots) { await r.skip(600); await p.screenshot({ path: `${shots}/${i}.png` }); }
        if (l.hold !== undefined) { await r.skip(l.hold * 1000); continue; }
        if (plays(got.kind)) { await r.skip(2500); await r.until(() => mine(p), 15000, 100, 20); }
        else if (got.kind === 'note') await r.skip(2000);
      }
    } finally { await p.context().close(); }
  });
}
