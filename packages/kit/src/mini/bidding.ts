// Bidding and the scores of a hand, for mini views.
import type { Move, Seat } from '../api';
import { plainScore, signedScore } from '../play/bidding';
import { type Suit, suitName } from '../play/cards';
import { MINI_INPUT, MINI_SUITS, miniButton, miniGrid } from './helpers';
import type {
  MiniA11y,
  MiniCell,
  MiniChoice,
  MiniContext,
  MiniMove,
  MiniPart,
  MiniTap,
  MiniTone,
  MiniView,
} from './types';

type Ctx = Pick<MiniContext, 'myTurn' | 'result' | 'room'>;
type Built = MiniView & { parts: MiniPart[]; moves: MiniMove[] };

const cut = (s: string, max: number) => {
  const c = [...s];
  return c.length <= max
    ? s
    : `${c
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
};
const facts = (l: MiniA11y['about']) => {
  const out = (l ?? []).flatMap((f) => (f ? [cut(f, 100)] : [])).slice(0, 5);
  return out.length ? out : undefined;
};
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * The bids on offer and their moves, like `<BidPicker>`. One tap bids, and
 * with `suits` a menu then asks for the suit. Long runs of evenly spaced bids
 * become a number chooser. Gives nothing outside the player's turn.
 * `miniBid(ctx, { bids: bidRange(0, 13), bid: (n) => ['bid', n] })`
 */
export function miniBid(
  ctx: Ctx,
  o: {
    /** The bids that may be made now, lowest first. */
    bids: readonly number[];
    /** The move for a bid. `suit` is null without `suits`. */
    bid: (bid: number, suit: Suit | null) => Move;
    /** The move that passes. */
    pass?: Move;
    passLabel?: string;
    /** Defaults to "Your bid?". */
    prompt?: string;
    /** The word for bidding, such as "Bet". */
    verb?: string;
    /** Words for a bid, such as "Nil" for 0. */
    text?: (bid: number) => string;
    /** Up to 10 characters beside a bid, such as what it is worth. */
    caption?: (bid: number) => string;
    /** Facts about a bid. */
    about?: (bid: number, suit: Suit | null) => MiniA11y['about'];
    suits?: readonly Suit[] | ((bid: number) => readonly Suit[]);
    /** A likely bid. A watch shows the bids around it and lists the rest. */
    near?: number;
  },
): Built {
  const verb = o.verb ?? 'Bid';
  const text = o.text ?? plainScore;
  const parts: MiniPart[] = [];
  const moves: MiniMove[] = [];
  if (!ctx.myTurn || ctx.result) return { prompt: '', parts, moves };
  const small = ctx.room === 'watch';
  const suitsFor = (n: number): readonly (Suit | null)[] =>
    !o.suits ? [null] : typeof o.suits === 'function' ? o.suits(n) : o.suits;
  const bids = o.bids.filter((n) => suitsFor(n).length > 0);
  const ask = o.prompt ?? `Your ${verb.toLowerCase()}?`;
  const said = (n: number, s: Suit | null) =>
    cut(`${verb} ${text(n)}${s ? ` in ${suitName(s)}` : ''}`, 80);
  const told = (n: number, s: Suit | null): MiniA11y => ({
    label: said(n, s),
    icon: 'bid',
    value: n,
    about: facts(o.about?.(n, s)),
  });
  const taps = (n: number, to: string, listed = false): MiniTap[] => {
    const all = suitsFor(n);
    return all.map((s) => {
      const tap: MiniTap = { to, move: o.bid(n, s), a11y: told(n, s) };
      if (s) tap.mark = MINI_SUITS[s];
      if (listed) {
        tap.label = cut(s ? `${text(n)} ${suitName(s)}` : text(n), 40);
        tap.ask = ask;
      } else if (s && all.length > 1) {
        tap.label = capital(suitName(s));
        tap.ask = `${verb} ${text(n)} in which suit?`;
      }
      return tap;
    });
  };

  const step = bids.length > 1 ? bids[1] - bids[0] : 1;
  const even =
    step > 0 &&
    Number.isInteger(step) &&
    bids.every((n, i) => Number.isInteger(n) && n === bids[0] + i * step);
  const items: MiniChoice[] = [];
  const item = (n: number, i: number) => {
    const id = `b${i}`;
    const caption = o.caption?.(n);
    items.push({
      id,
      label: cut(text(n), 40),
      ...(caption ? { value: cut(caption, 10) } : {}),
      a11y: o.suits ? { label: said(n, null), icon: 'bid', value: n } : undefined,
    });
    moves.push(...taps(n, `bids:${id}`));
  };
  const passLabel = cut(o.passLabel ?? 'Pass', 40);
  const passTap = (to: string): MiniTap => ({
    to,
    move: o.pass,
    a11y: { label: passLabel, icon: 'pass' },
  });

  if (bids.length > 16 && even && !o.suits) {
    const label = `${verb} {n}`;
    parts.push({
      id: 'bids',
      a11y: `${verb}s`,
      choices: {
        range: {
          min: bids[0],
          max: bids[bids.length - 1],
          step,
          start: o.near !== undefined && bids.includes(o.near) ? o.near : bids[0],
          label: label.length <= 20 ? label : '{n}',
          move: o.bid(MINI_INPUT as unknown as number, null),
          a11y: { label: verb, icon: 'bid' },
        },
      },
    });
    if (o.pass) {
      parts.push({ id: 'pass', choices: { items: [{ id: 'pass', label: passLabel }] } });
      moves.push(passTap('pass:pass'));
    }
    return { prompt: ask, parts, moves };
  }

  const room = (small ? 4 : 16) - (o.pass ? 1 : 0);
  if (bids.length > room) {
    const keep = room - 1;
    const at =
      o.near === undefined
        ? 0
        : Math.max(
            0,
            bids.findIndex((n) => n >= o.near!),
          );
    const from = Math.max(0, Math.min(bids.length - keep, at - Math.floor(keep / 2)));
    const shown = bids.slice(from, from + keep);
    shown.forEach(item);
    items.push({ id: 'more', label: '…', a11y: `Other ${verb.toLowerCase()}s` });
    const each = Math.max(1, ...bids.map((n) => suitsFor(n).length));
    for (const n of bids.filter((b) => !shown.includes(b)).slice(0, Math.floor(100 / each)))
      moves.push(...taps(n, 'bids:more', true));
  } else bids.forEach(item);
  if (o.pass) {
    items.push({ id: 'pass', label: passLabel });
    moves.push(passTap('bids:pass'));
  }
  if (!items.length) return { prompt: ask, parts, moves };
  const most = small ? 4 : o.caption ? 3 : o.pass || items.some((i) => i.label.length > 3) ? 4 : 7;
  const cols = Math.ceil(items.length / Math.ceil(items.length / most));
  parts.push({
    id: 'bids',
    a11y: `Your ${verb.toLowerCase()}`,
    choices: { items, cols },
  });
  return { prompt: ask, parts, moves };
}

/** One player's or one side's line for `miniRecap`. */
export interface MiniRecapRow {
  seat?: Seat;
  /** The seats of a side that scored together, in place of `seat`. */
  seats?: readonly Seat[];
  /** A name for a side, up to 12 characters, such as "Us". */
  name?: string;
  /** One value for each column, up to 6 characters each. */
  values?: readonly (number | string)[];
  change?: number;
  total?: number;
  /** Colors `change`. */
  tone?: MiniTone;
  /** More facts about this line. */
  about?: MiniA11y['about'];
}

/**
 * What each player or side scored in the hand just played, like `<HandRecap>`,
 * with a button for the next hand while the player may move.
 * `miniRecap(ctx, { prompt: 'You made your bid', columns: ['Bid', 'Took'], rows, next: ['next'] })`
 */
export function miniRecap(
  ctx: Ctx,
  o: {
    /** How the hand went. Defaults to "Hand over". */
    prompt?: string;
    brief?: string;
    columns?: readonly string[];
    rows: readonly MiniRecapRow[];
    changeLabel?: string;
    totalLabel?: string;
    /** True when the lowest score wins. */
    low?: boolean;
    /** The move to the next hand. */
    next?: Move;
    nextLabel?: string;
    /** Facts about the hand as a whole. */
    about?: MiniA11y['about'];
  },
): Built {
  const small = ctx.room === 'watch';
  const rows = o.rows.slice(0, 12);
  const columns = small ? [] : (o.columns ?? []).slice(0, 6);
  const changes = rows.some((r) => r.change !== undefined);
  const totals = rows.some((r) => r.total !== undefined) && !(small && changes);
  const heads = [
    ...columns,
    ...(changes ? [o.changeLabel ?? 'Hand'] : []),
    ...(totals ? [o.totalLabel ?? 'Total'] : []),
  ];
  const seatsOf = (r: MiniRecapRow) => r.seats ?? (r.seat === undefined ? [] : [r.seat]);
  const who = (r: MiniRecapRow) =>
    r.name ??
    (seatsOf(r)
      .map((s) => `{${s}}`)
      .join(' and ') ||
      'Score');
  const write = (v: number | string | undefined) =>
    v === undefined ? '' : typeof v === 'number' ? plainScore(v) : v;
  const line = (r: MiniRecapRow) =>
    cut(
      [
        who(r),
        ...(o.columns ?? []).flatMap((c, i) =>
          r.values?.[i] === undefined ? [] : [`${c.toLowerCase()} ${write(r.values[i])}`],
        ),
        ...(r.change === undefined ? [] : [`${signedScore(r.change)} this hand`]),
        ...(r.total === undefined ? [] : [`total ${plainScore(r.total)}`]),
      ].join(', '),
      80,
    );
  const toneOf = (r: MiniRecapRow): MiniTone | undefined =>
    r.tone ?? (!r.change ? undefined : r.change > 0 !== !!o.low ? 'good' : 'bad');

  const named = rows.some((r) => r.name);
  const marked = rows.some((r) => seatsOf(r).length > 0);
  const lead = marked ? 1 : 0;
  const cols = lead + heads.length;
  const cell = (r: MiniRecapRow, c: number): MiniCell | null => {
    const seats = seatsOf(r);
    if (c < lead)
      return seats.length
        ? { piece: { seat: seats[0] }, a11y: { label: line(r), about: facts(r.about) } }
        : { off: true };
    const k = c - lead;
    const head = heads[k].toLowerCase();
    let text: string;
    let tint: MiniTone | undefined;
    if (k < columns.length) text = write(r.values?.[k]);
    else if (changes && k === columns.length) {
      text = r.change === undefined ? '' : signedScore(r.change);
      tint = toneOf(r);
    } else text = write(r.total);
    return {
      text: cut(text, 6),
      ...(tint === undefined ? {} : { tint }),
      a11y: cut(`${who(r)}, ${head} ${text || 'none'}`, 80),
    };
  };

  const parts: MiniPart[] = [];
  if (rows.length && cols)
    parts.push({
      id: 'recap',
      a11y: 'Scores for this hand',
      directions: false,
      ...miniGrid(rows.length, cols, (_, r, c) => cell(rows[r], c), {
        look: 'tiles',
        wide: cols <= 2 ? 2.4 : cols <= 4 ? 1.8 : 1.3,
        clues: {
          top: [...(lead ? [''] : []), ...heads.map((h) => cut(h, 12))],
          ...(named ? { left: rows.map((r) => cut(r.name ?? '', 12)) } : {}),
        },
      }),
    });
  let moves: MiniMove[] = [];
  if (o.next && ctx.myTurn && !ctx.result) {
    const label = cut(o.nextLabel ?? 'Next hand', 40);
    const go = miniButton(label, o.next, 'next', { label, icon: 'yes' });
    parts.push(go.part);
    moves = go.moves;
  }
  const prompt = cut(o.prompt ?? 'Hand over', 140);
  let sum = prompt;
  for (const r of rows) {
    const more = `${sum}${sum === prompt ? ': ' : '; '}${line(r)}`;
    if ([...more].length > 200) break;
    sum = more;
  }
  return {
    prompt,
    ...(o.brief ? { brief: cut(o.brief, 40) } : {}),
    a11y: { label: sum, about: facts(o.about) },
    parts,
    moves,
  };
}
