// @ts-nocheck
// Records takes played by voice. Each line is spoken, transcribed, and decided by the model,
// and only the move the model chose is played. The decisions go into the take's meta.json
// as `voice` and into WORK/voice/logs/<take>.json. compose/voice.mjs draws and mixes them.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { FPS, KIT, WORK, dir, json } from '../kit/env.mjs';
import { launch, open } from '../capture/lib';
import { clockScript, extend, recorder } from '../capture/recorder';
import { page as serveHtml, serve } from '../kit/server.mjs';
import { sim } from '../capture/sim';
import { moment } from '../capture/moments';
import { key, utter } from './audio.mjs';
import { decide, fixed, nth, request } from './decide.mjs';
import { describe, fromControls, past, shown } from './describe.mjs';
import { LEGAL, legalTurn, rulesOf } from './legal';

/** Demos use the most accurate model measured. VOICE_MODEL or `model` changes it. */
export const DEMO_MODEL = process.env.VOICE_MODEL ?? 'google/gemini-decision-2';

/** With VOICE_TRY=1 a take runs without saving frames. Lines and decisions are kept for the real run. */
export const TRYING = !!process.env.VOICE_TRY;

/** The model's answer, kept so a trial run and the recording agree. VOICE_FRESH=1 asks again. */
export async function decided(turn, heard, model) {
  const f = `${dir(`${WORK}/voice/decisions`)}/${key(model, request(turn, heard))}.json`;
  if (existsSync(f) && !process.env.VOICE_FRESH) return json(f);
  const d = { ...(await decide(turn, heard, { model })), at: new Date().toISOString() };
  writeFileSync(f, JSON.stringify(d));
  return d;
}

const r4 = (v) => +v.toFixed(4);

/** Where a move shows when nothing else says: its own spots, a card in hand, or cells of a grid. */
export function spotsOf(m, turn, scope) {
  if (m.spots) return m.spots;
  const arg = Array.isArray(m.move) ? m.move[1] : undefined, card = typeof arg === 'string' ? arg : arg?.card;
  if (typeof card === 'string' && /^[2-9TJQKA][SHDC]$/.test(card)) return scope.locator('.z-hand [data-card]').evaluateAll((all, card) => {
    // Only the part of a card that its neighbor leaves showing.
    const i = all.findIndex((e) => e.dataset.card === card);
    if (i < 0) return null;
    const b = all[i].getBoundingClientRect(), n = all[i + 1]?.getBoundingClientRect();
    return { x: b.x, y: b.y, width: n && n.x > b.x ? Math.min(b.width, n.x - b.x) : b.width, height: b.height };
  }, card).then(async (b) => {
    if (!b) return null;
    const f = scope.frameElement ? await (await scope.frameElement()).boundingBox() : { x: 0, y: 0 };
    return { to: { ...b, x: b.x + f.x, y: b.y + f.y } };
  });
  if (turn.grid) {
    const at = (p) => p && scope.locator('[data-cell]').nth(p[0] * turn.grid[1] + p[1]);
    if (m.from && m.to) return { from: at(m.from), to: at(m.to) };
    if (m.at || m.land) return { to: at(m.at ?? m.land), round: !!m.land };
  }
  if (m.w && m.h) return { to: { x: m.x - m.w / 2, y: m.y - m.h / 2, width: m.w, height: m.h } };
  return null;
}

/**
 * Drives any recorder by voice: a Cap from open(), a recorder() of your own, app.film(), or the
 * `r` of app.record(). Call it after the take has started.
 *
 * take   name of the take, for the log
 * turn   () => { game, rules?, context?, grid?, moves: [{ label, text?, about?, move, spots?, done? }] }
 *        legalTurn() returns this. For choices of your own, pass moves through describe().
 * play   (choice) => plays exactly that choice
 * spots  (choice, turn) => { from?, to?, via?: [], also?: [], round? } or null. `also` adds outlines. Each place is a
 *        selector, a locator, or a { x, y, width, height } box in page pixels.
 * scope  the page or frame selectors resolve in
 * model, speaker, tempo, countdown (seconds), gap (seconds between speech and answer)
 * chosen, dropped   (choice, entry) => run when a choice shows, and when it is cancelled
 * free   commands such as 'yes' or 'no' that go to the model because the game uses them
 */
export function voice(r, o) {
  const { take, model = DEMO_MODEL, speaker, tempo, countdown = 1.5, gap = 0.12 } = o;
  const scope = o.scope ?? r.frame ?? r.page;
  const log = [];
  if (r.extra) r.extra.voice = log;
  let asked = null; // the open "Which one?"
  // Time spent waiting on a model stays out of the footage.
  const aside = (fn) => (r.aside ? r.aside(fn) : fn());
  const line = (l, x = {}) => aside(() => utter(l, { speaker: x.speaker ?? speaker, tempo: x.tempo ?? tempo, instructions: x.instructions ?? o.instructions }));
  const rec = (sec) => (sec > 0.5 / FPS ? r.rec(sec) : null);

  async function box(t) {
    if (!t) return null;
    let b = t;
    if (typeof t === 'string' || t.boundingBox) {
      const l = typeof t === 'string' ? scope.locator(t).first() : t;
      if (!(await l.count())) { console.warn(`${take}: nothing to outline at ${t}`); return null; }
      b = await l.boundingBox();
    }
    if (!b) return null;
    const c = r.clip;
    return [r4((b.x - c.x) / c.width), r4((b.y - c.y) / c.height), r4(b.width / c.width), r4(b.height / c.height)];
  }
  async function spots(m, turn) {
    const s = (await o.spots?.(m, turn)) ?? (await spotsOf(m, turn, scope));
    if (!s) return null;
    const all = async (l = []) => (await Promise.all(l.map(box))).filter(Boolean);
    const out = { from: await box(s.from), to: await box(s.to), via: await all(s.via), also: await all(s.also), ...(s.round ? { round: true } : {}) };
    return out.from || out.to ? out : null;
  }
  const heardOf = (u, f) => ({ said: u.said, heard: u.heard, audio: u.audio, dur: u.dur, words: u.words, level: u.level, speaker: u.speaker, ears: u.ears, f });
  const save = () => writeFileSync(`${dir(`${WORK}/voice/logs`)}/${take}.json`, JSON.stringify(clean(log), null, 1));

  /**
   * Speaks one line and acts on the answer. Returns the log entry.
   * expect   'go' | 'ask' | 'miss', a RegExp the chosen label must match, or (entry) => boolean.
   *          A mismatch stops the take. The answer is never changed.
   * cancel   a line spoken `wait` seconds into the countdown. It must be heard as a cancel.
   * confirm  a line that cuts the countdown short. It must be heard as a confirm.
   * after    seconds filmed after the move or answer
   * then     (entry) => runs in place of `after`, for an opponent's reply
   * before   (choice) => runs just before the move is played
   * Marks: s<k> speech starts, d<k> the answer shows, m<k> the move plays, x<k> it is cancelled.
   */
  async function say(l, x = {}) {
    const k = log.length;
    const u = await line(l, x);
    const full = await aside(() => o.turn());
    const turn = asked ? { ...full, context: `${full.context ?? ''} You asked which one they meant. These are the numbered choices.`, moves: asked.moves } : full;
    const names = asked ? asked.names : turn.moves.map((m) => m.label);
    const cmd = (o.free ?? []).includes(fixed(u.heard)) ? null : fixed(u.heard), pickN = asked ? nth(u.heard, turn.moves.length) : -1;
    let d;
    if (cmd) d = { status: cmd, pick: -1, options: [], by: 'fixed' };
    else if (pickN >= 0) d = { status: 'go', pick: pickN, options: [], icon: asked.icon, by: 'number' };
    else if (!turn.moves.length) throw new Error(`${take}: no moves to choose from for "${u.heard}"`);
    else d = { ...(await aside(() => decided(turn, u.heard, model))), by: model };
    const m = d.status === 'go' ? turn.moves[d.pick] : null;
    const opts = d.status === 'ask' ? (d.options.length ? d.options : [d.pick]).map((i) => turn.moves[i]) : [];
    const optNames = shown(opts);
    const e = {
      k, take, game: full.game, slug: full.slug ?? o.slug, by: d.by, decidedAt: d.at, situation: turn.context,
      ...heardOf(u, r.n), status: d.status, label: m ? names[d.pick] : null, done: m ? (m.done ?? past(names[d.pick])) : null,
      move: m?.move, icon: d.icon ?? null, p: d.p ?? null, sure: d.sure ?? null, ms: d.ms && Math.round(d.ms),
      options: opts.map((c, i) => ({ label: optNames[i], move: c.move, p: d.probs?.['m' + turn.moves.indexOf(c)] })),
      ...(asked ? { answers: asked.k } : {}),
      choices: turn.moves.map((c, i) => ({ text: c.text ?? c.label, p: d.probs?.['m' + i] ?? 0 })).filter((c, i) => c.p >= 0.01 || i === d.pick),
      offered: turn.moves.length,
    };
    const brief = `${take} #${k} "${u.heard}" -> ${d.status}${m ? ` "${e.label}"` : ''}${opts.length ? ' ' + optNames.map((n) => `"${n}"`).join(' | ') : ''} [${e.icon ?? '-'}]${d.p !== undefined ? ` p=${d.p.toFixed(2)} sure=${(+d.sure).toFixed(2)}` : ''}`;
    console.log(brief);
    const want = x.expect;
    const ok = !want || (typeof want === 'function' ? want(e, m) : want instanceof RegExp ? !!m && want.test(e.label) : d.status === want);
    if (!ok) {
      appendFileSync(`${dir(`${WORK}/voice/logs`)}/rejected.jsonl`, JSON.stringify({ ...clean([e])[0], expected: String(want) }) + '\n');
      throw new Error(`${brief}\nexpected ${want}. Offered:\n  ${turn.moves.slice(0, 40).map((c) => c.text ?? c.label).join('\n  ')}`);
    }
    if (m) e.spots = await aside(() => spots(m, full));
    for (const [i, c] of opts.entries()) e.options[i].spots = await aside(() => spots(c, full));
    e.f = r.n;

    // A second line during the countdown.
    const cut = x.cancel ?? x.confirm, kind = x.cancel ? 'cancel' : 'confirm';
    let u2;
    if (cut) {
      if (!m) throw new Error(`${brief}\n${kind} needs a move to interrupt`);
      u2 = await line(cut, x);
      if (fixed(u2.heard) !== kind) throw new Error(`${take}: "${u2.heard}" isn't heard as ${kind}`);
    }

    r.mark('s' + k);
    await rec(u.dur + gap);
    e.at = r.n; r.mark('d' + k);
    if (m) await o.chosen?.(m, e);
    asked = null;
    if (m) {
      const span = x.countdown ?? (d.by === 'number' ? Math.min(0.7, countdown) : countdown);
      e.span = span;
      if (u2) {
        await rec(x.wait ?? Math.min(0.6, span * 0.5));
        e.cut = { kind, ...heardOf(u2, r.n) };
        await rec(u2.dur + 0.05);
        e.cut.at = r.n;
        if (kind === 'cancel') { r.mark('x' + k); e.end = r.n; await o.dropped?.(m, e); }
      } else await rec(span);
      if (!e.end) {
        await x.before?.(m);
        e.played = e.end = r.n; r.mark('m' + k);
        if (x.cue ?? o.cue) (r.cue ?? r.sound)?.(x.cue ?? o.cue, 0.7);
        await o.play(m, e);
      }
    } else {
      e.end = r.n;
      if (opts.length) asked = { k, moves: opts, names: optNames, icon: d.icon };
    }
    log.push(e);
    save();
    if (x.then) await x.then(e, m); else await rec(x.after ?? o.after ?? (opts.length ? 1.4 : 1.3));
    return e;
  }

  return {
    log, say,
    /** The choices on offer now. */
    turn: () => aside(() => o.turn()),
    /** Saves the take with its decisions. Inside app.record() this isn't needed. */
    stop: (more = {}) => (r.stop ? r.stop({ ...more, voice: log }) : r.save([], { slug: o.slug ?? '', ...more, voice: log })),
  };
}

/** The log without what only drawing needs. */
export const clean = (log) => log.map(({ level, cut, ...e }) => ({ ...e, ...(cut ? { cut: (({ level, ...c }) => c)(cut) } : {}) }));

/** Speaks the lines of a take, or runs its script, and saves it. */
async function perform(name, v, c, o) {
  c.dry = TRYING;
  await c.rec(o.lead ?? 0.4);
  if (o.script) await o.script(v, c);
  else for (const [i, l] of o.say.entries()) {
    if (i && o.reply !== false) await v.reply?.();
    const [text, x] = Array.isArray(l) ? l : [l];
    await v.say(text, x);
  }
  if (o.tail) await c.rec(o.tail);
  if (TRYING) throw new Error(`${name}: trial run finished, ${(c.n / FPS).toFixed(1)}s`);
  await v.stop();
}

/**
 * A take of any page: `html` (a string, served beside /brand.css) or `url`. Returns a capture for `takes`.
 * w, h, dpr, slug, crop, pad, setup(c), say, script(v, c), lead, tail, and the options of voice().
 * turn(c), play(choice, c, entry), and spots(choice, turn, c) get the recorder `c`, which adds
 * loc(selector) and ev(fn, arg).
 */
export function pageTake(name, o) {
  return async () => {
    const { w = 800, h = 600, dpr = 2 } = o;
    const ctx = await (await launch()).newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    try {
      await ctx.addInitScript({ content: clockScript() });
      await o.init?.(ctx);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.error(name, 'pageerror', e.message));
      await serve();
      await page.goto(o.url ?? serveHtml(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/brand.css">${o.html}`));
      await page.evaluate(() => document.fonts.ready);
      const clock = (fn, arg) => Promise.all(page.frames().map((f) => f.evaluate(([fn, arg]) => window.__clock?.[fn](arg), [fn, arg]).catch(() => {})));
      const r = await recorder(page, { label: name, slug: o.slug, w, h, dpr, scope: page, clock, step: (_, ms) => clock('step', ms), keepRegions: true, scrolls: true });
      const c = extend(r, { loc: (s) => page.locator(s), ev: (fn, arg) => page.evaluate(fn, arg) });
      await o.setup?.(c);
      await c.freeze();
      await c.skip(200);
      if (o.crop) await c.around([o.crop].flat(), o.pad ?? 12, o.extra ?? 0, !!o.full);
      await c.start(name);
      const v = voice(c, { ...o, take: name, turn: () => o.turn(c), play: async (m, e) => { await o.play(m, c, e); await c.settle(); },
        spots: o.spots && ((m, t) => o.spots(m, t, c)),
        chosen: o.chosen && ((m, e) => o.chosen(m, c, e)), dropped: o.dropped && ((m, e) => o.dropped(m, c, e)) });
      await perform(name, v, c, o);
    } finally { await ctx.close(); }
  };
}

const QUIET = '.z-auto,.z-dice-foot{visibility:hidden!important}';

/**
 * A whole take in the game harness. Returns a capture for `takes`.
 *
 * open, at, max, choose, crop, pad, setup   as in moment()
 * full     crop to the full width
 * say      lines, each a string or [string, options for say()]
 * script   (v, c) => ... in place of `say`
 * reply    seconds after each opponent move between lines, or false to leave opponents waiting
 * lead, tail   seconds before the first line and after the last
 * controls true to choose among on-screen controls in place of legal moves
 * The rest goes to voice().
 */
export function voiceTake(name, slug, o) {
  return async () => {
    const s = sim(slug);
    const M = moment({ open: { w: 460, h: 760, dpr: 2.4, ...o.open, css: QUIET + (o.open?.css ?? '') }, at: o.at ?? 0, max: o.max, choose: o.choose, win: o.win, setup: o.setup });
    const c = await open(slug, { ...M.open, ...(await M.prepare(s, M.open)) });
    try {
      await c.freeze();
      await c.skip(300);
      await M.setup(c);
      if (o.crop) await c.around([o.crop].flat(), o.pad ?? 12, o.extra ?? 0, !!o.full); else if (!c.cropped) await c.autoFit(o.pad ?? 12);
      const match = () => c.ev(() => window.cap.host.match);
      const reply = async (gap = o.reply ?? 0.9, film = true) => {
        for (let i = 0; i < 12 && !(await c.myTurn()); i++) {
          const m = await match(), seat = m.turn.find((x) => x !== 0);
          const mv = (await o.answer?.(m, seat, s)) ?? (await s.bot(m, seat));
          if (film) { c.mark('b' + c.n); await c.bot(mv); await c.rec(gap); }
          else { const n = await c.ev(() => window.cap.moved); await c.ev((mv) => window.cap.bot(mv), mv); await c.until(async () => (await c.ev(() => window.cap.moved)) > n); await c.skip(2500, 100); }
        }
      };
      await reply(0, false);
      const legal = !o.controls && LEGAL.includes(slug);
      if (!legal) await c.fev(readFileSync(`${KIT}/voice/controls.js`, 'utf8'));
      const origin = legal ? null : await c.page.locator('iframe').boundingBox();
      const turn = legal ? async () => legalTurn(s, slug, await match()) : async () => {
        const t = fromControls(await c.fev(() => window.__voice.read()));
        return { slug, game: s.m.name, rules: rulesOf(slug), context: t.context, moves: describe(t.moves).map((m) => ({ ...m, x: m.x + origin.x, y: m.y + origin.y })) };
      };
      const play = legal ? (m) => c.move(m.move) : async (m) => {
        const p = await c.fev((i) => window.__voice.at(i), m.i);
        await c.page.mouse.click(p.x + origin.x, p.y + origin.y); await c.page.mouse.move(1, 1); await c.settle();
      };
      await c.start(name);
      const v = voice(c, { ...o, take: name, slug, turn: o.turn ? () => o.turn(c, s) : turn, play: o.play ? (m, e) => o.play(m, c, e) : play,
        spots: o.spots && ((m, t) => o.spots(m, t, c)) });
      v.reply = reply;
      await perform(name, v, c, o);
    } finally { await c.close(); }
  };
}
