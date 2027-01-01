// Follows spoken commands through one match: hear, decide, count down, play.
import type { MatchHost, MiniSession, Outcome } from 'zolvery/runtime';
import {
  type Decider,
  fixedCommand,
  nthChoice,
  pastTense,
  placesIn,
  plainWords,
  readAsk,
  VOICE_LIMITS,
  type VoiceDecision,
  type VoiceIcon,
} from 'zolvery/voice';
import { type Chip, chipsFit, helpChips, optionsRow, pickChips } from './chips';
import {
  type Choice,
  choicesOf,
  directInput,
  exactChoice,
  inputFor,
  inputHint,
  type Moment,
  onlyInput,
  pickChoices,
  type Step,
  situationOf,
  toldOf,
  within,
} from './choices';
import {
  cellHint,
  commandEntry,
  entryTip,
  gridChoice,
  helpList,
  localChoice,
  picksIn,
  type Reading,
  stepBeside,
  undoIn,
} from './local';
import type { Deaf, Recognizer } from './speech';
import { placeExample } from './wording';

export type Glyph = VoiceIcon | 'x' | 'q' | 'again';

/** What the pill shows. */
export type Face =
  | { kind: 'idle'; note?: string }
  | { kind: 'paused'; why?: string; tip?: string }
  | { kind: 'hear'; heard: string; busy?: boolean }
  | {
      kind: 'go';
      label: string;
      heard: string;
      icon: Glyph;
      /** Length of the countdown, or 0 while waiting for a yes. */
      ms: number;
      held?: boolean;
      /** Why this move waits for a yes. */
      caution?: string;
    }
  | {
      kind: 'ask';
      title: string;
      options: string[];
      /** How the options are laid out. */
      form?: Form;
      /** Words every option starts with, said once before `parts`. */
      lead?: string;
      parts?: string[];
      chosen?: number;
    }
  | { kind: 'done'; label: string }
  | {
      kind: 'note';
      label: string;
      heard?: string;
      icon: Glyph;
      shake?: boolean;
      list?: Chip[];
      /** How many more there are than `list` holds. */
      more?: number;
      /** `some` shows as many examples as fit. */
      form?: Form | 'some';
    };

/**
 * How choices are laid out: `row` keeps to the pill's usual height, `board`
 * leaves them to the highlights on the board, and `open` grows to hold them.
 */
export type Form = 'row' | 'board' | 'open';

/** The words of a list, for reading aloud. */
export const listed = (f: { list?: Chip[]; more?: number }) =>
  [...(f.list ?? []).map((c) => c.label), ...(f.more ? [`and ${f.more} more`] : [])].join('. ');

/** The choices the pill is about, for pointing them out on the board. */
export interface Aim {
  /** One choice about to play, or several offered. */
  list: Choice[];
  ask: boolean;
  /** Outlines everything that can be picked, without numbers. */
  all?: boolean;
  /** The index of the one being played. */
  played?: number;
}

export interface Setup {
  host: MatchHost;
  game: string;
  /** Describes the match as it stands. Null when it can't be described. */
  look(): Promise<Moment | null>;
  /** Plays moves and keeps drafts, when `look` uses one. */
  session?: Pick<MiniSession, 'edits' | 'watch' | 'move' | 'news'>;
  decide: Decider;
  /** Null when commands are typed. */
  recognizer: Recognizer | null;
  /** Milliseconds before a move plays, or 0 to wait for a yes. */
  wait(): number;
  /** Milliseconds a chosen option stays marked before it plays. */
  linger?: number;
  /** Width the pill may take, in pixels. */
  wide?(): number;
  /** Whether each of these choices can be pointed out on the board. */
  points?(list: Choice[], ask: boolean): Promise<boolean>;
  /** Listens for one command at a time. */
  once(): boolean;
  again?(): void;
  /** Reads text aloud when the player asked for that. */
  say?(text: string): Promise<void>;
  /** Whether the player wants replies read aloud now. Defaults to true. */
  speaks?(): boolean;
  /** Whether a failure ends voice control for now. */
  over(e: unknown): boolean;
  explain(e: unknown): string;
}

const DEAF: Record<Deaf, string> = {
  blocked: 'Allow the microphone to use voice',
  none: "Speech recognition isn't available",
  offline: "Speech recognition can't connect",
  failed: 'Listening stopped',
};
const SHOW = 1800;
const HELP = 8000;
const IDLE = 3 * 60_000;
/** Most things listed when picking begins. */
const LISTED = 12;
/** Most that one row may hold, as a hand of cards. */
const HAND = 14;
const AGAIN = /^(play again|again|new game|another (game|one)|one more( game)?|rematch|restart)$/;

/** Shows how to enter a word that is also a command. */
const tipChip = (c: Choice): Chip => ({ label: entryTip(c), text: entryTip(c) });

/** Asks aloud whether to play a move that waits for a yes. */
export const question = (label: string, caution?: string) =>
  `${label}? ${caution ? `${caution.replace(/[.!?]+$/, '')}. ` : ''}Say yes or cancel.`;

export function createControl(s: Setup) {
  let face: Face = { kind: 'paused' };
  const watchers = new Set<() => void>();
  let stop: (() => void) | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let doze: ReturnType<typeof setTimeout> | undefined;
  /** Bumped whenever what is under way no longer counts. */
  let turn = 0;
  let asking: AbortController | null = null;
  let pending: { c: Choice; seq: number; heard: string; ms: number } | null = null;
  let offered: {
    list: Choice[];
    seq: number;
    title: string;
    heard: string;
    icon?: VoiceIcon;
    form: Form;
    lead?: string;
    parts?: string[];
  } | null = null;
  /** `aim` outlines the cell that a step asks about. */
  let step: { at: Step; seq: number; aim?: Aim } | null = null;
  let playing = false;
  let seen: { seq: number; m: Promise<Moment | null> } | null = null;
  let spoke = 0;
  let hints: string[] = [];
  let aim: Aim | null = null;

  const show = (f: Face) => {
    if (closed) return;
    face = f;
    for (const w of watchers) w();
  };
  // Each edit of a draft makes a new moment, as each move does.
  const seq = () => s.host.get().seq * 1e6 + (s.session?.edits() ?? 0);

  const look = () => {
    const now = seq();
    if (seen?.seq !== now) {
      const m = s.look().catch(() => null);
      seen = { seq: now, m };
      void m.then((x) => {
        if (x?.seen.actions.length) hints = choicesOf(x).map((c) => c.label);
      });
    }
    return seen.m;
  };

  const forget = () => {
    turn++;
    clearTimeout(timer);
    asking?.abort();
    asking = null;
    pending = null;
    offered = null;
    aim = null;
  };

  const speaks = () => (s.speaks?.() === false ? undefined : s.say);

  let talking = false;
  const listening = () => !!stop || talking || !s.recognizer;

  async function rest() {
    if (closed || pending || offered || playing || asking) return;
    if (!listening()) return show({ kind: 'paused' });
    const o = s.host.get();
    const mine = turn;
    let note: string | undefined;
    if (o.result) note = s.again ? 'Say “play again”' : 'Game over';
    else if (o.me === null || !o.turn.includes(o.me)) note = 'Waiting for your turn';
    else if (step && 'ask' in step.at) note = inputHint(step.at.ask);
    else if (step && 'cell' in step.at) note = cellHint(step.at.cell, step.at.among);
    else if (step && 'pick' in step.at)
      note = `${step.at.pick.label}: ${step.at.picked.length} chosen`;
    else {
      const m = await look();
      if (mine !== turn || closed || pending || offered || playing || asking) return;
      if (face.kind === 'hear' && !face.busy) return;
      if (!m?.seen.actions.some((a) => a.kind !== 'open')) note = 'Make this move by hand';
      else {
        const a = onlyInput(m);
        if (a) note = inputHint(a);
      }
    }
    if (step?.aim && listening() && !o.result) aim = step.aim;
    show(listening() ? { kind: 'idle', note } : { kind: 'paused' });
  }

  const after = (ms: number, fn: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };

  const hush = () => {
    talking = false;
    clearTimeout(doze);
    stop?.();
    stop = null;
  };

  /** Says something aloud with the microphone off, so it isn't heard back. */
  const aloud = async (text: string) => {
    const say = speaks();
    if (!say || !text) return;
    const was = !!stop || talking;
    const n = ++spoke;
    hush();
    talking = was;
    await say(text);
    if (n !== spoke) return;
    talking = false;
    if (was && !closed) wake();
  };

  const settle = () => {
    if (s.once() && !pending && !offered && !step) hush();
  };

  const note = (label: string, more: Partial<Extract<Face, { kind: 'note' }>> = {}, ms = SHOW) => {
    show({ kind: 'note', label, icon: 'x', ...more });
    settle();
    void aloud(more.list ? `${label}. ${listed(more)}` : label);
    after(ms, () => {
      aim = step?.aim && listening() ? step.aim : null;
      void rest();
    });
  };
  const wide = () => s.wide?.() ?? 360;

  /** The layout for choices too long for one row. Null when overtaken meanwhile. */
  async function roomy(list: Choice[], ask: boolean): Promise<Form | null> {
    if (!s.points || list.length > LISTED) return 'open';
    const mine = turn;
    const ctl = new AbortController();
    asking = ctl;
    const found = await s.points(list, ask).catch(() => false);
    if (mine !== turn || closed) return null;
    asking = null;
    return found ? 'board' : 'open';
  }

  /** Offers the things that can be picked. */
  async function offerPicks(label: string, all: Choice[], icon: Glyph, ms: number) {
    const whole = all.length <= HAND ? pickChips(all) : null;
    const fits = !!whole && chipsFit(whole, wide());
    const some = fits ? all : all.slice(0, LISTED);
    const list = fits ? whole! : pickChips(some);
    const more = all.length - some.length;
    const form: Form | null = fits ? 'row' : await roomy(all, false);
    if (!form) return;
    if (form === 'board') aim = { list: some, ask: false, all: true };
    note(label, { icon, list, form, ...(more ? { more } : {}) }, ms);
  }
  const miss = (heard: string) => note("That move isn't available", { heard, shake: true });

  function wake() {
    if (!s.recognizer || stop || closed) return;
    let gone = false;
    const end = s.recognizer.listen(
      {
        partial,
        final: (t) => void hear(t),
        stopped(why) {
          gone = true;
          stop = null;
          clearTimeout(doze);
          forget();
          show({ kind: 'paused', why: DEAF[why] });
        },
      },
      hints,
    );
    if (gone) return;
    stop = end;
    stir();
  }
  const stir = () => {
    clearTimeout(doze);
    if (stop)
      doze = setTimeout(() => {
        forget();
        hush();
        show({ kind: 'paused', why: 'Paused after a quiet while' });
      }, IDLE);
  };

  function count() {
    const p = pending;
    if (!p) return;
    show(pendingFace());
    if (p.ms) after(p.ms, () => void play(p.c, p.seq));
  }

  function partial(text: string) {
    if (closed || playing) return;
    stir();
    if (pending) {
      // Speaking holds the countdown, so "cancel" has time to arrive.
      if (pending.ms && !(face.kind === 'go' && face.held)) {
        clearTimeout(timer);
        show({ ...pendingFace(), held: true });
      }
      if (pending.ms) after(4000, count);
      return;
    }
    if (offered || asking) return;
    turn++;
    show({ kind: 'hear', heard: text });
    after(5000, () => {
      face = { kind: 'idle' };
      void rest();
    });
  }
  const pendingFace = (): Extract<Face, { kind: 'go' }> => ({
    kind: 'go',
    label: pending!.c.label,
    heard: pending!.heard,
    icon: pending!.c.icon,
    ms: pending!.ms,
    ...(pending!.c.caution ? { caution: pending!.c.caution } : {}),
  });

  async function play(c: Choice, at: number, heard = '', which = 0) {
    const was = aim;
    forget();
    if (at !== seq()) return note('The game moved on', { heard });
    if (c.next) {
      step = { at: c.next, seq: at };
      const m = await look();
      if (!m) return note('Make this move by hand', { heard });
      if ('cell' in c.next) {
        if (c.touch) aim = step.aim = { list: [c], ask: false };
        return note(cellHint(c.next.cell, c.next.among), { icon: 'q' }, 4000);
      }
      if ('ask' in c.next) {
        const given = inputFor(m, c.next.ask, heard);
        if (given) return propose(given, at, heard);
        return note(inputHint(c.next.ask), { icon: c.icon }, 2500);
      }
      const { pick, picked } = c.next;
      const given =
        picked.length || fixedCommand(heard) || nthChoice(heard, 3) >= 0
          ? null
          : picksIn(m, pick, picked, heard);
      if (given) return propose(given, at, heard);
      if (picked.length >= (pick.max ?? 1)) {
        const all = pickChoices(m, pick, picked)[0];
        if (all) return propose(all, at, heard);
      }
      if (picked.length) return note(pastTense(c.label), { icon: c.icon }, 1200);
      const all = pickChoices(m, pick, picked).filter((x) => x.next);
      const eg =
        pick.min === pick.max
          ? placeExample(
              all.map((x) => x.label),
              pick.max ?? 0,
            )
          : null;
      if (eg)
        return note(
          `Choose ${pick.max}`,
          { icon: c.icon, list: [{ label: eg, text: eg }], form: 'some' },
          5000,
        );
      return offerPicks(
        `Choose ${pick.min === pick.max ? pick.max : `up to ${pick.max}`}`,
        all,
        c.icon,
        Math.max(4000, Math.min(LISTED, all.length) * 700),
      );
    }
    step = null;
    playing = true;
    const mine = turn;
    if (was) {
      aim = { ...was, played: which };
      for (const w of watchers) w();
    }
    let out: Outcome;
    try {
      out = await (s.session ?? s.host).move(c.move!);
    } catch (e) {
      out = { ok: false, reason: s.explain(e) };
    }
    const news =
      !out.ok || !s.session
        ? undefined
        : c.move![0] === 'check'
          ? await look().then(() => s.session!.news())
          : s.session.news();
    playing = false;
    // The played aim stays until the next one, so a quick move still shows its landing.
    if (mine === turn && !out.ok) aim = null;
    if (closed || mine !== turn) return;
    if (!out.ok) return note(out.reason || "That move isn't available", { shake: true }, 2600);
    if (c.enters) {
      const next = seq();
      const m = await look();
      if (closed || mine !== turn) return;
      const a = m?.seen.actions.find((x) => x.kind === 'enter');
      const given = m && a ? inputFor(m, a, `enter ${c.enters}`) : null;
      if (given) return propose(given, next, heard);
      if (a) return note(inputHint(a), { heard, icon: a.icon, shake: true }, 2600);
    }
    const label = news ?? pastTense(c.label);
    show({ kind: 'done', label });
    settle();
    void aloud(label);
    after(news ? SHOW * 2 : SHOW, () => void rest());
  }

  function propose(c: Choice, at: number, heard: string, sure = false, which = 0) {
    if (sure && !c.caution) return void play(c, at, heard, which);
    forget();
    // A step toward a move can be taken back, so it goes at once. The move
    // it completes asks for itself.
    if (c.next) return void play(c, at, heard);
    const ms = c.caution ? 0 : s.wait();
    pending = { c, seq: at, heard, ms };
    aim = { list: [c], ask: false };
    if (speaks()) {
      const p = pending;
      show({ ...pendingFace(), held: !!ms });
      void aloud(ms ? c.label : question(c.label, c.caution)).then(() => {
        if (pending === p) count();
      });
    } else count();
  }

  const askFace = (q: NonNullable<typeof offered>): Extract<Face, { kind: 'ask' }> => ({
    kind: 'ask',
    title: q.title,
    options: q.list.map((c) => c.label),
    form: q.form,
    ...(q.lead ? { lead: q.lead, parts: q.parts } : {}),
  });

  async function offer(list: Choice[], at: number, heard: string, icon?: VoiceIcon) {
    forget();
    const title = list.length === 1 ? 'Did you mean this?' : 'Which one?';
    const row = optionsRow(
      list.map((c) => c.label),
      wide(),
    );
    const form: Form | null = row ? 'row' : list.length > 1 ? await roomy(list, true) : 'open';
    if (!form) return;
    if (at !== seq()) return note('The game moved on', { heard });
    offered = { list, seq: at, title, heard, icon, form, ...(row?.lead ? row : {}) };
    aim = { list, ask: true };
    show(askFace(offered));
    void aloud(
      list.length === 1
        ? `${list[0].label}? Say yes or cancel.`
        : `${title} ${list.map((c, i) => `${i + 1}, ${c.label}.`).join(' ')}`,
    );
  }

  function act(r: Reading, at: number, heard: string) {
    if ('go' in r) propose(r.go, at, heard);
    else if ('ask' in r) void offer(r.ask, at, heard);
    else miss(heard);
  }

  const withIcon = (c: Choice, icon?: VoiceIcon): Choice => (icon ? { ...c, icon } : c);

  /** Takes option `i` of those offered, after showing which it was. */
  function take(i: number, icon?: VoiceIcon) {
    const q = offered;
    if (!q?.list[i] || (face.kind === 'ask' && face.chosen !== undefined)) return;
    const c = withIcon(q.list[i], icon ?? q.icon);
    if (c.caution || !s.linger || !c.move) return propose(c, q.seq, q.heard, true, i);
    show({ ...askFace(q), chosen: i });
    after(s.linger, () => propose(c, q.seq, q.heard, true, i));
  }

  async function decide(
    heard: string,
    m: Moment,
    all: Choice[],
  ): Promise<{
    d: VoiceDecision;
    list: Choice[];
  } | null> {
    const o = s.host.get();
    const told = toldOf(
      m,
      heard,
      (o.seats ?? []).map((x) => x.name),
      o.me,
    );
    const list = within(all, told, m);
    const ask = readAsk({
      heard: told,
      game: s.game,
      situation: situationOf(m),
      choices: list.map((c) => c.text),
    });
    if (!ask) return { d: { kind: 'miss' }, list };
    const mine = turn;
    const ctl = new AbortController();
    asking = ctl;
    if (!offered) show({ kind: 'hear', heard, busy: true });
    try {
      const d = await s.decide(ask, ctl.signal);
      if (mine !== turn || closed) return null;
      asking = null;
      return { d, list };
    } catch (e) {
      if (mine !== turn || closed) return null;
      forget();
      if (s.over(e)) {
        hush();
        show({ kind: 'paused', why: s.explain(e) });
      } else note(s.explain(e), {}, 2600);
      return null;
    }
  }

  async function hear(raw: string) {
    const heard = raw.trim().slice(0, VOICE_LIMITS.heard);
    if (closed || !plainWords(heard)) return;
    stir();
    const cmd = fixedCommand(heard);
    if (cmd === 'pause') {
      const idle = !pending && !offered && !asking && !playing && !step;
      forget();
      step = null;
      hush();
      show({ kind: 'paused' });
      if (!idle || plainWords(heard).includes(' ')) return;
      const mine = turn;
      const m = await look();
      const word = m && mine === turn ? commandEntry(m, heard) : null;
      if (word) show({ kind: 'paused', tip: `To enter it, say “${entryTip(word).toLowerCase()}”` });
      return;
    }
    if (playing) return;

    if (pending) {
      const p = pending;
      if (cmd === 'cancel' || cmd === 'undo') {
        forget();
        step = null;
        return note('Cancelled', { heard });
      }
      if (cmd === 'confirm') return void play(p.c, p.seq, p.heard);
      // Anything else replaces the move that was waiting.
      forget();
    } else if (offered) {
      const q = offered;
      if (face.kind === 'ask' && face.chosen !== undefined) return;
      if (cmd === 'cancel') {
        forget();
        return note('Cancelled', { heard });
      }
      const n = cmd === 'confirm' && q.list.length === 1 ? 0 : nthChoice(heard, q.list.length);
      if (n >= 0) return take(n);
      const m = await look();
      if (offered !== q || !m) return;
      const hit = exactChoice(q.list, heard);
      if (hit) return take(q.list.indexOf(hit));
      const g = q.list.length > 1 ? gridChoice(q.list, heard) : null;
      if (g && 'go' in g && q.list.includes(g.go)) return take(q.list.indexOf(g.go));
      if (q.list.length > 1) {
        const r = await decide(heard, m, q.list);
        if (!r) return;
        if (r.d.kind === 'go') {
          const c = r.list[r.d.pick];
          return take(q.list.indexOf(c), r.d.icon);
        }
      }
      forget();
    } else if (cmd === 'cancel' && (asking || step)) {
      forget();
      step = null;
      return note('Cancelled', { heard });
    }
    if (asking) return;

    const o = s.host.get();
    forget();
    if (o.result) {
      if (s.again && AGAIN.test(plainWords(heard))) {
        show({ kind: 'done', label: 'New game' });
        return s.again();
      }
      return note(s.again ? 'Say “play again”' : 'The game is over', { heard, icon: 'again' });
    }
    if (o.me === null || !o.turn.includes(o.me)) return note("It's not your turn", { heard });

    const at = seq();
    const mine = turn;
    const m = await look();
    if (mine !== turn || closed) return;
    if (at !== seq()) return note('The game moved on', { heard });
    if (!m) return note('Make this move by hand', { heard });
    if (step && step.seq !== at) step = null;

    if (step && 'ask' in step.at) {
      const a = step.at.ask;
      const c = inputFor(m, a, heard);
      return c ? propose(c, at, heard) : note(inputHint(a), { heard, icon: a.icon, shake: true });
    }
    if (step && 'cell' in step.at) {
      const { cell, among } = step.at;
      if (cmd === 'help')
        return note(
          'You can say',
          { icon: 'q', list: helpChips(among.slice(0, 6)), form: 'some' },
          HELP,
        );
      const r = cmd || placesIn(heard).places.length ? null : gridChoice(among, heard, cell);
      if (r) return act(r, at, heard);
      // Anything else is a command of its own.
      step = null;
    }
    const list =
      step && 'pick' in step.at ? pickChoices(m, step.at.pick, step.at.picked) : choicesOf(m);
    // A fixed word such as "stop" may be the word to enter.
    const word = cmd && !step ? commandEntry(m, heard) : null;
    if (cmd === 'help') {
      const a = onlyInput(m);
      if (a)
        return word
          ? note(inputHint(a), { icon: 'q', list: [tipChip(word)], form: 'some' }, HELP)
          : note(inputHint(a), { icon: 'q' }, 3000);
      if (!list.length) return note('Make this move by hand');
      if (step) {
        const left = list.filter((c) => c.next);
        if (left.length) return offerPicks('You can say', left, 'q', HELP);
      }
      const { some, more } = helpList(m, list);
      const chips = [...(word ? [tipChip(word)] : []), ...helpChips(some)];
      return note(
        'You can say',
        { icon: 'q', list: chips, form: 'some', ...(more ? { more } : {}) },
        HELP,
      );
    }
    if (!step) {
      const c = directInput(m, heard);
      if (c) return propose(c, at, heard);
      const a = onlyInput(m);
      if (a && word) return void offer([word], at, heard);
      if (a)
        return cmd === 'cancel'
          ? note('Nothing to cancel', { heard })
          : note(inputHint(a), { heard, icon: a.icon, shake: true }, 2600);
    }
    if (!list.length) return note('Make this move by hand', { heard });

    const hit =
      exactChoice(list, heard) ??
      (cmd
        ? null
        : step && 'pick' in step.at
          ? picksIn(m, step.at.pick, step.at.picked, heard)
          : null);
    if (hit) return propose(hit, at, heard);
    if (!cmd && !step) {
      const r = localChoice(m, list, heard);
      if (r) return act(r, at, heard);
    }
    if (cmd === 'confirm' && step && 'pick' in step.at && list[0].move)
      return propose(list[0], at, heard);
    // "Cancel" and "yes" never reach the model. A game's own use of one, such as
    // "stop" for banking, is asked about here.
    if ((cmd === 'cancel' || cmd === 'confirm') && !step) {
      const meant = list.filter((c) => c.names.includes(plainWords(heard)));
      if (meant.length) return void offer(meant.slice(0, VOICE_LIMITS.options), at, heard);
    }
    let from = list;
    if (cmd) {
      if (word && cmd !== 'undo') return void offer([word], at, heard);
      if (cmd === 'cancel') return note('Nothing to cancel', { heard });
      if (cmd === 'confirm') return note('Say a move', { heard, icon: 'q' });
      if (cmd === 'undo') {
        if (step && 'pick' in step.at && step.at.picked.length) {
          step = { at: { pick: step.at.pick, picked: step.at.picked.slice(0, -1) }, seq: at };
          return note('Took back the last pick', { icon: 'undo' });
        }
        // Only "undo" may reach the model, and only to choose among ways back.
        const back = step ? null : stepBeside(m, list, heard);
        if (back) return propose(back, at, heard);
        from = step ? [] : undoIn(m, list);
        if (from.length === 1) return propose(from[0], at, heard);
        if (!from.length && word) return void offer([word], at, heard);
        if (!from.length) return note("That can't be undone", { heard, icon: 'undo' });
      }
    }

    const r = await decide(heard, m, from);
    if (!r) return;
    if (at !== seq()) return note('The game moved on', { heard });
    const { d } = r;
    if (d.kind === 'go') propose(withIcon(r.list[d.pick], d.icon), at, heard);
    else if (d.kind === 'ask')
      void offer(
        d.options.map((i) => r.list[i]),
        at,
        heard,
        d.icon,
      );
    else if (cmd === 'undo') note("That can't be undone", { heard, icon: 'undo' });
    else miss(heard);
  }

  let last = seq();
  const movers = new Set<() => void>();
  const follow = () => {
    const now = seq();
    if (now === last) return;
    last = now;
    for (const w of movers) w();
    if (step?.aim && aim === step.aim) {
      aim = null;
      for (const w of watchers) w();
    }
    step = null;
    if (playing) return;
    if (pending || offered || asking) forget();
    else if (face.kind !== 'idle') return;
    void rest();
  };
  const unfollow = s.host.subscribe(follow);
  const unwatch = s.session?.watch(follow);
  const off = () => {
    unfollow();
    unwatch?.();
  };

  return {
    get: () => face,
    aim: () => aim,
    /** The match as it stands, or null once it is over. */
    moment: () => (closed || s.host.get().result ? Promise.resolve(null) : look()),
    /** Hears whenever the match moves on. */
    onMove(fn: () => void) {
      movers.add(fn);
      return () => void movers.delete(fn);
    },
    subscribe(fn: () => void) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    start() {
      forget();
      wake();
      if (listening()) void rest();
    },
    pause() {
      spoke++;
      forget();
      if (s.say) globalThis.speechSynthesis?.cancel();
      hush();
      show({ kind: 'paused' });
    },
    /** Takes a typed command. */
    hear: (text: string) => void hear(text),
    confirm() {
      if (pending) void play(pending.c, pending.seq, pending.heard);
    },
    cancel() {
      forget();
      step = null;
      note('Cancelled');
    },
    choose(i: number) {
      take(i);
    },
    close() {
      forget();
      hush();
      off();
      closed = true;
      watchers.clear();
      movers.clear();
      if (s.say) globalThis.speechSynthesis?.cancel();
    },
  };
}
export type Control = ReturnType<typeof createControl>;
