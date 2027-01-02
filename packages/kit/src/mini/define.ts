// Defines a mini view and wraps it for the sandbox.
import { isRefusal } from '../core';
import type { Summarizer } from '../summary';
import type { Mini, MiniContext } from './types';

/**
 * Makes a game playable in mini mode. Export the result as the default of
 * `mini.ts`. `view` is what the player in seat `ctx.me` sees.
 */
export function defineMini<V>(mini: Mini<V>): Mini<V> {
  return mini;
}

/** The name of a picture, with the usual color of one that can be recolored. */
type ArtName = string | [name: string, usual: string];

const attached = new WeakMap<object, ArtName[]>();

/** Tells tests which pictures the game of `mini` keeps in `art/`. */
export function attachArt(mini: Mini, names: ArtName[]) {
  attached.set(mini, names);
}

/**
 * Wraps a mini view, and the game's summary when it has one, for the sandbox.
 * `files` names the pictures in the game's `art/` folder.
 */
export function createMini(
  mini: Mini,
  fn?: Summarizer | null,
  other?: (input: any) => { ok: boolean; value?: any; error?: string },
  files: ArtName[] | undefined = mini && attached.get(mini),
) {
  const run = (input: {
    view: unknown;
    ctx: MiniContext;
    ask?: string;
    art?: boolean;
    /** What the summary is told when a link preview asks for both. */
    plain?: MiniContext;
    /** `voice` and `ask` come along when voice control reads the view. */
    draft?: {
      name: string;
      key: string | number;
      value: unknown;
      voice?: boolean;
      ask?: { id: string; value: unknown };
    };
  }): { ok: boolean; value?: any; error?: string } => {
    const { view, ask, art, draft } = input;
    if (ask === 'preview') {
      // A link preview takes both from one run. A view that fails leaves the summary.
      const own = run({ view, ctx: input.plain ?? input.ctx });
      if (!own.ok) return own;
      const shown = run({ ...input, ask: 'mini' });
      return { ok: true, value: { summary: own.value, shown: shown.ok ? shown.value : null } };
    }
    const only = !!mini?.voiceOnly;
    const ctx =
      ask === 'mini' && (only || draft?.voice) ? { ...input.ctx, voice: true } : input.ctx;
    if (ask !== 'mini' && other) return other(input);
    try {
      let value: unknown;
      if (ask !== 'mini') value = fn ? (fn(view, ctx) ?? null) : null;
      else {
        if (typeof mini?.view !== 'function')
          throw new Error('Export defineMini() as the default of mini.ts');
        let shown = mini.view(view, ctx) ?? {};
        const d = shown.draft;
        if (d && draft && d.name === draft.name && (d.key ?? ctx.seq) === draft.key)
          shown = mini.view(view, { ...ctx, draft: draft.value }) ?? {};
        let moves: any[] = shown.moves ?? [];
        let answered: unknown;
        if (only && Array.isArray(moves)) {
          let n = 0;
          moves = moves.map((g) => {
            if (!g?.answer) return g;
            const { resolve, ...a } = g.answer;
            a.id = a.id ?? String(n);
            n++;
            if (typeof resolve !== 'function') return { answer: a };
            if (draft?.ask && draft.ask.id === a.id && ctx.myTurn)
              try {
                const got = resolve(draft.ask.value);
                answered = {
                  results: got == null ? [] : Array.isArray(got) ? got.slice(0, 6) : [got],
                };
              } catch (e) {
                if (!isRefusal(e)) throw e;
                answered = { refused: e.message };
              }
            return { answer: { ...a, resolves: true } };
          });
        }
        const wants =
          fn &&
          ((!shown.parts && !only) ||
            (mini.scored && !shown.scores) ||
            (ctx.result && shown.prompt === undefined));
        const own = wants ? fn(view, ctx) : null;
        value = {
          ...shown,
          parts: shown.parts ?? (own?.board ? [{ grid: own.board }] : only ? [] : undefined),
          scores: shown.scores ?? (mini.scored ? own?.scores : undefined),
          unit: shown.unit ?? (mini.scored ? own?.unit : undefined),
          prompt: shown.prompt ?? (ctx.result ? own?.note : undefined),
          moves,
          ...(only ? { voiceOnly: true, answered } : { voiceOnly: undefined }),
          things: mini.things,
          ...(art
            ? {
                art: mini.art ?? {},
                files,
                settings: mini.settings ?? {},
                order: mini.order,
                players: mini.players,
                accent: mini.accent,
                lines: mini.lines,
                watch: mini.watch,
                preview: mini.preview === false ? false : undefined,
                scored: mini.scored,
              }
            : {}),
        };
      }
      return { ok: true, value: JSON.parse(JSON.stringify(value)) };
    } catch (e) {
      const message = (e as Error | null)?.message ?? e;
      return { ok: false, error: String(message || 'The mini view failed').slice(0, 300) };
    }
  };
  return run;
}
