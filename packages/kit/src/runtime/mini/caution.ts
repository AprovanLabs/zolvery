// Works out which moves deserve a yes before they are played, and why.
import type { Move } from '../../api';
import {
  EDGE,
  INNER,
  MENU,
  MINI_LIMITS,
  type MiniShown,
  PER_PILE,
  type Pick,
  SPAN,
  type Tap,
  type Words,
} from './check';
import type { MiniAction } from './describe';

const MOST = 80;

const nameOf = (m: Move | undefined) =>
  String(m?.[0] ?? '')
    .replace(/[-_\s]/g, '')
    .toLowerCase();

const GIVES_UP =
  /^(resign|forfeit|surrender|concede|quit|abandon)\b|\b(resign|forfeit|surrender|concede)\b|^give up( (now|(the|this) (game|match|run|puzzle)))?$/i;
const GIVING_UP = new Set(['resign', 'forfeit', 'surrender', 'concede', 'giveup', 'abandon']);
const DRAWS = /^(accept|agree to|take)( the| a| their| this)? draw\b/i;
const DRAWING = new Set(['acceptdraw', 'agreedraw']);
const RESTARTS =
  /^(restart|reset)\b|^(start|begin)( [\w']+){0,3} (over|afresh|from scratch)\b|^(start|begin) again$|^start from the beginning$/i;
const RESTARTING = new Set(['restart', 'reset', 'startover']);
const CLEARS =
  /^(clear|erase|wipe|remove|delete)( out)? (all|every|everything|the (whole |entire )?(board|grid|puzzle|sheet))\b|^(clear|erase|wipe)( it)?( out)?$/i;
const CLEARING = new Set(['clear', 'clearall', 'erase', 'wipe']);
const HINTS =
  /^(hint|((get|use|take|ask for|show|see|play|reveal)( me)?( a| another| the| one)?) hint)\b/i;
const CHECKS =
  /^check( (my|your|the) (answers?|words?|work|grid|board|puzzle|solution|entries))?$/i;
const REVEALS = /^(reveal|show)( me)? (the )?(answer|solution)$|^solve (it|the puzzle|for me)$/i;
const FINISHES =
  /^(finish|end|stop|quit|leave)( now| early| here| (the|this|your) (game|run|puzzle|attempt|day))?$|^finish (with|in|at|now)\b|^(go|head|walk) home\b|^cash (out|in)\b|^retire\b/i;
const FINISHING = new Set(['finish', 'end', 'endgame', 'quit', 'retire', 'cashout', 'giveup']);
/** A fact saying the whole game ends, and not only a turn or a round. */
const ENDS =
  /\bends? (the|this|your|today's) (game|run|match|puzzle|attempt|day|walk|crossing|party|trip|journey|stroll|hunt)\b|\bends? (the|this|your) \w+ with this\b/i;
const COSTS = /\b(costs?|uses? up|loses?|counts as|takes? .* off|penalt|leaderboard)/i;
/** A menu's question that asks which move, and not whether to make one. */
const WHICH =
  /^(what|which|who|whom|whose|where|how|choose|pick|select)\b|^(more )?(actions|options|moves|choices)$/i;
const SURE = /^(are you )?(really )?sure\??$|^confirm\??$|^(really|proceed|continue)\?$/i;
const AGAIN = /\b(tap|press|click) (it |here )?again\b|\bconfirm\b|\bsure\b/i;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const short = (t: string) => {
  const one = t.trim().replace(/[.!]+$/, '');
  return one.length <= MOST ? cap(one) : `${cap(one.slice(0, MOST - 1).trimEnd())}…`;
};

/** The words given for target `t`. */
function wordsAt(s: MiniShown, t: number): Words | undefined {
  const p = s.parts[Math.floor(t / SPAN)];
  const j = t % SPAN;
  switch (p?.kind) {
    case 'grid':
    case 'track': {
      if (p.kind === 'track' && j >= EDGE) return p.linkA11y?.[j - EDGE] ?? undefined;
      const c = p.cells[j];
      return [c?.a11y, c?.piece?.a11y, c?.card?.a11y].find((w) => w?.caution !== undefined);
    }
    case 'hand':
      return p.cards[j]?.a11y;
    case 'table': {
      if (j < INNER)
        return [p.piles[j]?.a11y, p.piles[j]?.card?.a11y].find((w) => w?.caution !== undefined);
      return p.piles[Math.floor((j - INNER) / PER_PILE)]?.cards?.[(j - INNER) % PER_PILE]?.a11y;
    }
    case 'choices':
    case 'stats':
      return p.items[j]?.a11y;
    case 'keys':
      return p.keys[j]?.a11y;
    case 'roster':
      return p.players[j]?.a11y;
    case 'scene': {
      const x = p.spots[j];
      const card = x?.card === undefined ? undefined : p.shapes[x.card];
      return x?.a11y?.caution === undefined && card && 'card' in card ? card.card.a11y : x?.a11y;
    }
  }
}

/** What the prompt of a second tap says, without "Tap again". */
function asked(ask: string | undefined) {
  const rest = (ask ?? '')
    .replace(
      /[,.;:!]?\s*(tap|press|click)( it| here)? again( to (confirm|\w+( \w+){0,5}))?[.!]?/i,
      '',
    )
    .trim();
  return rest.length > 3 ? rest : undefined;
}

interface Source {
  move?: Move;
  given?: string | false;
  tap?: Tap;
}

/** Adds `caution` to each action that should be confirmed first. */
export function warn(
  s: MiniShown,
  actions: MiniAction[],
  seats: number,
  fill: (text: string) => string,
) {
  const key = (m: Move | undefined) => JSON.stringify(m);
  const taps = new Map<string, Tap[]>();
  for (const t of s.taps) if (t.move) taps.set(key(t.move), [...(taps.get(key(t.move)) ?? []), t]);
  const sets = new Map<string, Source>();
  const offered = (p: Pick) => p.sets ?? p.suggest ?? [];
  for (const p of s.picks)
    for (const x of offered(p))
      if (x.move)
        sets.set(key(x.move), { move: x.move, given: x.a11y?.caution ?? p.a11y?.caution });
  const within = (p: Pick, a: MiniAction) => {
    const lead = p.after ?? [];
    const set = a.targets.slice(lead.length);
    return (
      p.move?.[0] === a.move?.[0] &&
      lead.every((t, i) => a.targets[i] === t) &&
      set.every((t) => p.from.includes(t))
    );
  };

  const source = (a: MiniAction): Source => {
    switch (a.kind) {
      case 'move': {
        const ways = taps.get(key(a.move));
        if (!ways) {
          const set = sets.get(key(a.move));
          if (set) return set;
          const g = s.parts.find(
            (q) => q.kind === 'groups' && q.draft && q.move?.[0] === a.move?.[0],
          );
          if (g?.kind === 'groups') return { move: a.move, given: g.does?.caution };
          const p = s.picks.find((q) => within(q, a));
          const on = a.targets.slice(p?.after?.length ?? 0).join();
          const x = p && offered(p).find((y) => y.set.join() === on);
          return { move: a.move, given: x?.a11y?.caution ?? p?.a11y?.caution };
        }
        const [tap] = ways;
        const on = [...tap.path].reverse().map((t) => wordsAt(s, t)?.caution);
        return {
          move: tap.move,
          tap: ways.find((t) => confirms(s, t)) ?? tap,
          given: tap.a11y?.caution ?? on.find((c) => c !== undefined),
        };
      }
      case 'pick': {
        const of = a.of ?? -1;
        if (of >= MINI_LIMITS.picks) {
          const g = s.parts[of - MINI_LIMITS.picks];
          return g?.kind === 'groups' ? { move: g.move, given: g.does?.caution } : {};
        }
        const p = s.picks[of];
        return { move: p?.move, given: p?.a11y?.caution };
      }
      case 'answer': {
        const x = s.answers?.[a.of ?? -1];
        return { move: x?.move, given: x?.a11y?.caution };
      }
      case 'enter':
        return { move: s.enter?.move, given: s.enter?.a11y?.caution };
      case 'range': {
        const p = s.parts[a.of ?? -1];
        const g = p?.kind === 'choices' ? p.range : undefined;
        return { move: g?.move, given: g?.a11y?.caution };
      }
      default:
        return {};
    }
  };

  const daily = seats === 1 ? s.daily : undefined;
  const hints = s.daily?.hints;
  const all = actions.map((a) => {
    const src = source(a);
    const name = nameOf(src.move);
    const label = a.label.trim();
    const facts = a.about ?? [];
    const plain = a.kind === 'move';
    const help =
      name === 'hint' || HINTS.test(label)
        ? 'hint'
        : name === 'check' || CHECKS.test(label)
          ? 'check'
          : name === 'reveal' || REVEALS.test(label)
            ? 'reveal'
            : undefined;
    const ends =
      plain && (FINISHING.has(name) || FINISHES.test(label) || facts.some((f) => ENDS.test(f)));
    return { a, src, name, label, facts, plain, help: plain ? help : undefined, ends };
  });
  const onward = all.some((x) => !x.ends && !x.help && x.a.kind !== 'open' && x.a.icon !== 'undo');

  for (const { a, src, name, label, facts, plain, help, ends } of all) {
    if (a.kind === 'open' || src.given === false) continue;
    if (src.given) {
      a.caution = fill(src.given);
      continue;
    }
    if (!plain) continue;
    const fact = (r: RegExp) => facts.find((f) => r.test(f));
    let why: string | undefined;

    const asking = src.tap && confirms(s, src.tap) ? question(src.tap, fill) : undefined;
    if (help) {
      if (hints === 0)
        why =
          (src.tap?.confirm && asking) ||
          `${help === 'reveal' ? 'This' : `A ${help}`} takes this solve off today's leaderboard`;
      else if (daily && hints === undefined) why = fact(COSTS);
    }
    if (!why && (DRAWING.has(name) || DRAWS.test(label))) why = 'Ends the game in a draw';
    if (!why && (GIVING_UP.has(name) || GIVES_UP.test(label))) why = 'Gives up this game';
    if (!why && (RESTARTING.has(name) || RESTARTS.test(label)))
      why = facts[0] ?? 'Undoes all your progress';
    if (!why && (CLEARING.has(name) || CLEARS.test(label)))
      why = facts[0] ?? 'Clears everything you entered';
    if (!why && daily && ends && onward) {
      const told = fact(ENDS);
      // An ordinary move that ends the run says why in its own words.
      why = told && !/^ends?\b/i.test(told) ? told : "Ends today's run";
    }
    if (!why && src.tap && confirms(s, src.tap)) {
      const bare = (t = '') =>
        t
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      const echoes = [label, src.tap.label].some((t) => bare(t) === bare(asking));
      const told = asking && !SURE.test(asking) ? asking : undefined;
      why =
        fact(ENDS) ??
        fact(COSTS) ??
        (echoes ? undefined : told) ??
        facts[0] ??
        told ??
        'This move asks first';
    }
    if (why) a.caution = short(why);
  }
}

/** The words a tap asks with before it moves. */
function question(t: Tap, fill: (text: string) => string = (x) => x) {
  const n = t.path.length;
  const q = t.confirm ? t.asks?.[n - 1] || (n === 1 ? t.ask : '') : t.asks?.at(-1) || t.ask;
  return q ? asked(fill(q)) : undefined;
}

/**
 * Whether a tap asks before it moves: with `confirm`, or by tapping one target
 * twice. The side menu and a menu that asks which move confirm nothing, and
 * neither does a second tap that is one of several ways on.
 */
function confirms(s: MiniShown, t: Tap) {
  if (t.path[0] === MENU) return false;
  const q = question(t) ?? '';
  if (t.confirm) return !WHICH.test(q);
  if (t.path.length !== 2 || t.path[0] !== t.path[1]) return false;
  const alone = !s.taps.some((o) => o !== t && o.path[0] === t.path[0] && o.tool === t.tool);
  const ask = t.asks?.at(-1) ?? t.ask ?? '';
  return alone || (AGAIN.test(ask) && !/\bor\b/i.test(ask));
}
