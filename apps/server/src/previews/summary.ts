// The one summary of a table that its preview's words and picture come from.
import type { MatchSummary, Summary, TableBrief } from 'zolvery/platform';
import { coopHeadline } from 'zolvery/runtime';
import { clip, names } from '../tables/words';

/** Puts a table and what its game says about the match together. */
export function summarize(t: TableBrief, own: Summary | null = null, label?: string): MatchSummary {
  const m = t.match;
  const base = { game: t.title, host: t.host.name };
  if (t.status === 'waiting')
    return {
      ...base,
      phase: t.free > 0 ? 'invite' : 'playing',
      players: t.players.map((p) => ({ name: p.name })),
      moves: 0,
      ...(t.free > 0 ? {} : { note: 'About to start' }),
    };
  if (!m) return { ...base, phase: 'ended', players: [], moves: 0 };

  const all = m.outcome === 'won';
  const won = m.winners && (all || m.winners.length < m.seats.length) ? m.winners : [];
  const scores = own?.scores?.length === m.seats.length ? own.scores : null;
  return {
    ...base,
    phase: m.winners ? 'over' : t.free > 0 ? 'invite' : 'playing',
    players: m.seats.map((s, i) => ({
      name: s.open ? 'Open seat' : s.name,
      ...(scores ? { score: scores[i] } : {}),
      ...(!m.winners && m.turn.includes(i) ? { turn: true as const } : {}),
      ...(won.includes(i) ? { won: true as const } : {}),
      ...(s.open ? { open: true as const } : {}),
    })),
    moves: m.seq,
    ...(m.coop ? { coop: true as const } : {}),
    ...(scores && own?.unit ? { unit: own.unit } : {}),
    ...(own?.note ? { note: own.note } : {}),
    ...(m.winners
      ? {
          result: {
            winners: [...won],
            ...(label ? { label } : {}),
            ...(m.forfeit !== undefined ? { forfeit: m.forfeit } : {}),
            ...(m.outcome ? { coop: m.outcome } : {}),
          },
        }
      : {}),
  };
}

/** Who holds each place in `summarize(t).players`, and where the host and the likely sender sit. */
export function castOf(t: TableBrief) {
  const m = t.status === 'waiting' ? null : t.match;
  const ids =
    t.status === 'waiting'
      ? t.players.map((p) => p.id)
      : (m?.seats.map((s) => (s.open || s.bot ? null : s.player)) ?? []);
  const host = ids.indexOf(t.host.id);
  // A link doesn't say who sent it. Invitations come from the host, and moves from whoever made one.
  const sender = t.free > 0 || m?.mover == null ? host : m.mover;
  return { ids, host, sender };
}

export function score(n: number): string {
  const a = Math.abs(n);
  if (a < 1e6) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
    n,
  );
}

export const scored = (s: MatchSummary) =>
  s.players.length > 0 && s.players.every((p) => p.score !== undefined);

/** The game's own account of a side winning, which says more than a list of names. */
function sideWon(s: MatchSummary) {
  const r = s.result;
  return r?.label &&
    !r.coop &&
    r.winners.length > 1 &&
    r.forfeit === undefined &&
    r.label.length <= 40
    ? r.label
    : null;
}

/** "Ada won", "Draw", or "Won together". */
export function verdict(s: MatchSummary) {
  if (s.result?.coop) return coopHeadline(s.result, s.players.length);
  const won = s.players.filter((p) => p.won).map((p) => p.name);
  return sideWon(s) ?? (won.length ? `${names(won)} won` : 'Draw');
}

/** Whether a result's label only repeats the scores. */
const repeats = (label: string) =>
  /^(tied( at| with)? |closed )?\d+( (to|–|-) \d+)?( (points?|boxes|each))?$/i.test(label);

/** "Ada's turn", or null when nobody holds it. */
export function whose(s: MatchSummary) {
  const up = s.players.filter((p) => p.turn).map((p) => p.name);
  if (!up.length) return null;
  if (up.length === 1) return `${up[0]}'s turn`;
  if (up.length === s.players.length)
    return s.players.length === 2 ? 'Both to move' : 'All to move';
  return up.length === 2 ? `${up[0]} & ${up[1]}'s turn` : `${up.length} to move`;
}

/** A second thought about the moment, if there is one. */
export function aside(s: MatchSummary): string | null {
  const r = s.result;
  if (r) {
    if (r.forfeit !== undefined) return `${s.players[r.forfeit]?.name ?? 'Someone'} forfeited`;
    if (r.label && !sideWon(s) && !(scored(s) && repeats(r.label))) return r.label;
    return s.note ?? null;
  }
  if (s.phase === 'invite') return s.moves > 0 ? `${s.host} moved first` : null;
  if (s.note) return s.note;
  return s.moves > 0 && !scored(s) ? `Move ${s.moves}` : null;
}

/** "Ada 12–9 Bo", or the first few players of a larger table. */
export function scoreline(s: MatchSummary): string | null {
  if (!scored(s)) return null;
  const p = s.players;
  if (p.length === 2 && !s.coop) {
    const [a, b] = p.map((x) => x.score!);
    return `${p[0].name} ${score(a)}${a < 0 || b < 0 ? ' to ' : '–'}${score(b)} ${p[1].name}`;
  }
  return p
    .slice(0, 4)
    .map((x) => `${x.name} ${score(x.score!)}`)
    .concat(p.length > 4 ? [`+${p.length - 4}`] : [])
    .join(' · ');
}

const lineup = (s: MatchSummary) =>
  s.players.length === 2 && !s.coop
    ? `${s.players[0].name} vs ${s.players[1].name}`
    : names(s.players.map((p) => p.name));

/** The few words beside a preview's picture. */
export function wording(s: MatchSummary): { title: string; description: string } {
  const said = (title: string, ...more: (string | null | undefined | false)[]) => ({
    title: clip(title, 60),
    description: clip(more.filter(Boolean).join(' · '), 100),
  });
  const line = scoreline(s);
  switch (s.phase) {
    case 'invite': {
      const others = s.players.filter((p) => !p.open && p.name !== s.host).map((p) => p.name);
      return said(
        `Play ${s.game} with ${s.host}`,
        aside(s) ??
          (others.length
            ? `${names(others)} ${others.length === 1 ? 'is' : 'are'} in`
            : 'Tap to join'),
      );
    }
    case 'ended':
      return said(s.game, 'This game has ended');
    case 'over': {
      const r = s.result!;
      const extra = r.forfeit !== undefined || (r.label && !line) ? aside(s) : null;
      return said(`${verdict(s)} · ${s.game}`, line ?? lineup(s), extra);
    }
    default:
      return said(
        `${whose(s) ?? s.note ?? 'In play'} · ${s.game}`,
        line ?? lineup(s),
        whose(s) && s.note,
      );
  }
}
