// Hidden roles, votes, and statements for mini views, like the pieces of `ui/council`.
import type { Json, Move, Seat } from '../api';
import type { Stance } from '../play/roles';
import { MINI_INPUT } from './helpers';
import type {
  MiniA11y,
  MiniArt,
  MiniChoice,
  MiniContext,
  MiniIcon,
  MiniMark,
  MiniMove,
  MiniPart,
  MiniPlayer,
  MiniStat,
  MiniTap,
  MiniView,
} from './types';

type Maybe = string | boolean | null | undefined;
type Facts = readonly Maybe[];

/** The draft that holds the cover, shared with `useCover()` in the full game. */
const COVER = { name: 'council', key: 'match' };

/** `s` in at most `max` characters, without cutting a seat's `{1}` in two. */
function cut(s: string, max: number) {
  const t = s.trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max - 1);
  const open = head.lastIndexOf('{');
  const whole = open > head.lastIndexOf('}') ? head.slice(0, open) : head;
  return `${whole.replace(/[\s,;:.]+$/, '')}…`;
}
const facts = (...l: (Facts | undefined)[]) => {
  const out = [
    ...new Set(
      l.flatMap((f) => f ?? []).flatMap((f) => (typeof f === 'string' && f ? [cut(f, 100)] : [])),
    ),
  ];
  return out.length ? out.slice(0, 5) : undefined;
};
const also = (l: readonly string[] | undefined, label = '') => {
  const out = [...new Set((l ?? []).map((a) => a.trim().toLowerCase()))].filter(
    (a) => a && a.length <= 40 && a !== label.toLowerCase(),
  );
  return out.length ? out.slice(0, 6) : undefined;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const low = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const bare = (s: string) => s.trim().replace(/\.+$/, '');
const sentences = (l: Facts) =>
  l
    .flatMap((s) => (typeof s === 'string' && s ? [bare(s)] : []))
    .filter(Boolean)
    .join('. ');
const list = (l: readonly string[]) =>
  l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `{1} {1:take|takes}`: a seat and the verb that goes with it. */
export const miniSays = (seat: Seat, you: string, they = `${you}s`) =>
  `{${seat}} {${seat}:${you}|${they}}`;

/** Seats in a sentence: "{1}, {2} and {3}". */
export const miniWho = (seats: readonly Seat[]) => list(seats.map((s) => `{${s}}`));

const LETTERS: Record<string, string[]> = {
  a: ['ay', 'eh'],
  b: ['be', 'bee'],
  c: ['see', 'sea'],
  d: ['dee'],
  e: ['ee'],
  f: ['eff'],
  g: ['gee', 'jee'],
  h: ['aitch'],
};
const COUNTS = 'zero one two three four five six seven eight nine ten'.split(' ');

/** Other ways a square such as "C4" is heard: "c 4", "c four", "see 4". */
export function miniSquare(name: string): string[] {
  const m = /^([a-z])(\d{1,2})$/i.exec(name);
  if (!m) return [name.toLowerCase()];
  const l = m[1].toLowerCase();
  const n = m[2];
  const word = COUNTS[+n];
  return [
    `${l}${n}`,
    `${l} ${n}`,
    ...(word ? [`${l} ${word}`] : []),
    ...(LETTERS[l] ?? []).map((x) => `${x} ${n}`),
  ];
}

/** This player's secret role, like the panel of `<RoleHeader>`. */
export interface MiniRole {
  /** Up to 16 characters, such as "Pirate". */
  name: string;
  /** The role in a sentence, such as "the Pirate" or "crew". Defaults to "a" and the name. */
  says?: string;
  art?: MiniArt;
  /** True for the hidden side. */
  bad?: boolean;
  /** What this role wants. */
  goal?: Maybe;
  /** What only this player knows. */
  secret?: Maybe | Facts;
}

/** What shows about one player, like a `RosterSeat`. */
export interface MiniSeat {
  /** Up to 12 characters drawn under the player, naming no seat. Defaults to their role or `done`. */
  tag?: Maybe;
  /** A role everyone knows, or one they claim, such as "claims Doctor". */
  role?: Maybe;
  /** What only this player knows about them. Left out while the role is covered. */
  secret?: Maybe;
  /** What they said of another player. */
  stance?: Stance | null;
  /** What they said or did, in a few words: "said Left". */
  note?: Maybe;
  /** That they have acted, such as "voted". */
  done?: Maybe;
  /** More public facts. */
  about?: Facts;
  /** More private facts, left out while the role is covered. */
  secrets?: Facts;
  /** Facts from past rounds, told only when the record shows. */
  past?: Facts;
  out?: boolean;
  /** Marks them, as the speaker or this player's pick. */
  on?: boolean;
}

/** One thing to choose or say. */
export interface MiniOption {
  /** The words on its button, up to 40 characters. */
  label: string;
  /** What choosing it does, starting with a verb. Defaults to `label`. */
  says?: string;
  move?: Move;
  /** Changes `step` of the council's draft instead of moving. */
  step?: Json;
  /** What changing the step showed. */
  news?: string;
  /** Up to 40 characters under the label. */
  sub?: Maybe;
  /** Up to 10 characters beside the label. */
  value?: number | string;
  mark?: MiniMark;
  art?: MiniArt;
  main?: boolean;
  on?: boolean;
  about?: Facts;
  aliases?: readonly string[];
  icon?: MiniIcon;
  /** A number to compare options by. */
  rank?: number;
  caution?: string | false;
  /** Several options in a menu this button opens. `ask` is its question. */
  menu?: readonly MiniOption[];
  ask?: string;
}

/** Parts and moves for one step of a turn. Spread them into `view`. */
export interface MiniStep {
  prompt?: string;
  parts: MiniPart[];
  moves: MiniMove[];
}

export interface MiniVote {
  vote: (seat: Seat) => Move;
  /** Who may be chosen. Defaults to everyone else still in. */
  can?: (seat: Seat) => boolean;
  /** What choosing does, with `{who}` for the player. Defaults to "Vote for {who}". */
  does?: string;
  /** Other ways to say it, with `{who}`. The player's bare name always works. */
  aliases?: readonly string[];
  icon?: MiniIcon;
  /**
   * Why to ask first. A plain vote asks, since it can't be changed. A choice
   * worded with `does` asks only when given a reason.
   */
  caution?: string | false;
  about?: (seat: Seat) => Facts;
  /** A way to choose nobody. */
  skip?: Move | MiniOption;
  prompt?: string;
}

/** Something said about one player beside a stance, such as a finding. */
export interface MiniFinding<X = any> {
  is: X;
  target: Seat;
}

/** One statement. Fields left out were not said. */
export interface MiniSaid<C = string, X = any> {
  stance?: Stance;
  claim?: C;
  /** The players named with the claim. */
  named?: Seat[];
  /** The `is` of each remark chosen, by its `group`. */
  extra?: Record<string, X>;
  reports?: MiniFinding<X>[];
}

/** Something to say beside a stance. */
export interface MiniRemark<X = any>
  extends Omit<MiniOption, 'move' | 'step' | 'menu' | 'news' | 'ask' | 'on'> {
  /** What goes into `extra`. */
  is: X;
  /** Remarks of one group exclude each other. Defaults to "remark". */
  group?: string;
}

/** A kind of report about a player, such as "Say {who} is Mafia". */
export interface MiniReport<X = any> {
  is: X;
  /** The words in a player's menu. */
  label: string;
  /** What saying it does, with `{who}` for the player. */
  says: string;
  /** Who it may be about. */
  can: (seat: Seat) => boolean;
  /** Reports of one group share `most`. Defaults to "report". */
  group?: string;
  /** How many of its group one statement holds. Defaults to 1. */
  most?: number;
  /** Up to 12 characters under the player while drafted. Defaults to `label`. */
  tag?: string;
  aliases?: readonly string[];
  icon?: MiniIcon;
  about?: (seat: Seat) => Facts;
}

export interface MiniClaim<C> {
  is: C;
  /** The words on its button, such as "Doctor". */
  label: string;
  /** Defaults to "Claim to be the Doctor". */
  says?: string;
  about?: Facts;
  aliases?: readonly string[];
  /** Players who must be named along with this claim. */
  names?: {
    count: number;
    /** What naming one does, with `{who}`. Defaults to "Name {who}". */
    does?: string;
    /** Who may be named. Defaults to everyone else still in. */
    can?: (seat: Seat) => boolean;
    /** Asked while players are still to name. */
    prompt?: string;
    /** The players named, in words. Defaults to "naming {1} and {2}". */
    says?: (seats: Seat[]) => string;
  };
}

export interface MiniTalk<C = string, X = any> {
  /** The move for a statement. An empty statement stays quiet. */
  say: (said: MiniSaid<C, X>) => Move;
  /** Whether stances are offered, or about whom. Defaults to everyone else still in. */
  stances?: boolean | ((seat: Seat) => boolean);
  /** Other ways to say a stance, with `{who}`. */
  aliases?: (seat: Seat, kind: Stance['kind']) => readonly string[];
  /** Roles or totals anyone may claim. */
  claims?: readonly MiniClaim<C>[];
  /** A claim that already stands. It isn't offered again, and reports may build on it. */
  claimed?: C | null;
  /** Other things to say. */
  remarks?: readonly MiniRemark<X>[];
  /** Reports about players that may join the statement so far. */
  reports?: (said: MiniSaid<C, X>) => readonly MiniReport<X>[];
  /**
   * Lets one statement hold several parts. A single part is still said at
   * once. "Say several things", or a claim that opens reports or needs
   * players named, gathers parts in the draft until "Say it".
   */
  combine?: boolean;
  /** The words for saying nothing, or false when something must be said. */
  quiet?: string | false;
  /** Remarks and claims in a row. */
  cols?: number;
  look?: 'buttons' | 'chips' | 'list';
  prompt?: string;
}

/** Choosing several players together. */
export interface MiniTeam {
  /** How many to choose, or the fewest and most. */
  count: number | readonly [least: number, most: number];
  /** The move, given `MINI_INPUT` in place of the list of seats. */
  move: (seats: Seat[]) => Move;
  /** Who may be chosen. Defaults to everyone still in, this player included. */
  can?: (seat: Seat) => boolean;
  /** What it does, such as "Propose a crew". */
  does: string;
  /** The words on the button that submits. */
  label?: string;
  aliases?: readonly string[];
  about?: Facts;
  icon?: MiniIcon;
  caution?: string | false;
  prompt?: string;
}

export interface MiniCouncilView extends Omit<MiniView, 'a11y' | 'draft' | 'private' | 'news'> {
  /** Where the game stands, in a sentence or two. */
  about?: string;
  /** The latest thing everyone learned. */
  news?: Maybe;
  /** More public facts. */
  facts?: Facts;
  /** Facts from past rounds, oldest first, told only when the record shows. */
  past?: Facts;
  /** Parts above the players, such as a map. */
  board?: MiniPart[];
  /** Whether the players show. Defaults to true. `'optional'` drops them where room is short. */
  players?: boolean | 'optional';
  /**
   * True when this step's moves would give away something private. While the
   * role is covered, only a button to show it is offered.
   */
  secret?: boolean;
  /** What the player is asked while a secret step is covered. */
  covered?: string;
}

const STANCES = {
  suspect: {
    label: 'Suspect',
    icon: 'challenge',
    also: ['i suspect {who}', 'accuse {who}', 'blame {who}', "i don't trust {who}"],
  },
  trust: {
    label: 'Trust',
    icon: 'defend',
    also: ['i trust {who}', 'vouch for {who}', 'believe {who}', 'defend {who}'],
  },
} as const;

const FINAL = "Your vote can't be changed";

/**
 * The table of a hidden-role game for a mini view: this player's role, which
 * they can cover, the players, and steps to vote and to speak.
 *
 * ```ts
 * const t = miniCouncil(ctx, { role: { name: 'Pirate', bad: true }, seat: (i) => ({ stance: v.said[i] }) });
 * return t.view({ about: 'Final vote', ...t.vote({ vote: (i) => ['vote', i] }) });
 * ```
 */
export function miniCouncil(
  ctx: Pick<MiniContext, 'me' | 'myTurn' | 'result' | 'watching' | 'seats' | 'settings'> &
    Partial<Pick<MiniContext, 'draft' | 'seq' | 'turn' | 'room'>>,
  o: {
    /** This player's role. Leave out for spectators. */
    role?: MiniRole | null | false;
    /** Up to 3 numbers beside the role. */
    stats?: readonly MiniStat[];
    /** What shows about each player. `open` and `record` are as on the result. */
    seat?: (seat: Seat, now: { open: boolean; record: boolean; over: boolean }) => MiniSeat;
    /** Seats at the table. Defaults to the match's. */
    seats?: number;
    /** Names the step under way, so that a `step` drafted in it ends with it. Defaults to this move. */
    at?: string | number;
  } = {},
) {
  const { me } = ctx;
  const over = !!ctx.result;
  const acting = ctx.myTurn && !over && !ctx.watching;
  const role = ctx.watching || !o.role ? null : o.role;
  const held = !ctx.watching && isObject(ctx.draft) ? ctx.draft : {};
  const covered = !!role && !over && held.hide === true;
  /** Whether private things may show. */
  const open = !covered;
  const record = over || ctx.settings?.record === true;
  const at = o.at ?? ctx.seq ?? 0;
  const step: any = acting && held.at === at ? held.step : undefined;
  const keep = (next: Json | null | undefined, hide = covered) => ({
    ...(hide ? { hide: true } : {}),
    ...(next == null ? {} : { at, step: next }),
  });
  const seats = Array.from({ length: o.seats ?? ctx.seats }, (_, i) => i);
  const known = seats.map((i) => o.seat?.(i, { open, record, over }) ?? {});
  const others = (i: Seat) => i !== me && !known[i]?.out;
  const target = (i: Seat) => `roster:${i}`;
  /** Players marked in the step being drafted. */
  const marks = new Map<Seat, string>();
  let plainNames = false;
  const named = (s: string, i: Seat) => s.replace(/\{who\}/g, i === me ? 'yourself' : `{${i}}`);

  const cover = (to: string): MiniTap => {
    const label = covered ? 'Show my role' : 'Hide my role';
    return {
      to,
      ...(to === 'menu' ? { label } : {}),
      draft: keep(step, !covered),
      a11y: covered
        ? {
            label,
            icon: 'choose',
            aliases: ['show role', 'show your role', 'uncover my role', 'reveal my role'],
          }
        : {
            label,
            icon: 'defend',
            aliases: ['hide role', 'hide your role', 'cover my role', 'cover role'],
            about: ['keeps your role off the screen'],
          },
    };
  };

  const seatFacts = (i: Seat): Maybe[] => {
    const s = known[i];
    const st = s.stance;
    return [
      open && s.secret && `only you know: ${s.secret}`,
      s.role,
      st && `${st.kind}s {${st.target}}`,
      s.note,
      ...(open ? (s.secrets ?? []) : []),
      ...(s.about ?? []),
      s.done,
      ...(record ? (s.past ?? []) : []),
    ];
  };

  const player = (i: Seat): MiniPlayer => {
    const s = known[i];
    const st = s.stance;
    // Drawn tags keep their text as written, so they name no seat.
    const heat = known.filter((k) => k.stance?.kind === 'suspect' && k.stance.target === i).length;
    const mark = marks.get(i);
    const tag = [mark, s.tag, open && s.secret, s.role, heat && `${heat} suspect`, s.done].find(
      (t): t is string => typeof t === 'string' && !!t && !t.includes('{'),
    );
    const told = facts(seatFacts(i));
    // The label carries the gist, since only labels reach the situation voice control reads.
    const gist = [
      open && s.secret && `${s.secret} (secret)`,
      s.role,
      st && `${st.kind}s {${st.target}}`,
      s.note,
    ]
      .filter(Boolean)
      .join(', ');
    // Picks read "me" as filler unless it is the whole label.
    const label = cut(
      plainNames && i === me ? 'Me' : gist && !plainNames ? `{${i}} (${gist})` : `{${i}}`,
      80,
    );
    return {
      seat: i,
      ...(tag ? { tag: cut(cap(tag), 12) } : {}),
      ...(s.out ? { out: true } : {}),
      ...(s.on || mark ? { on: true } : {}),
      a11y: {
        label,
        aliases: plainNames
          ? i === me
            ? ['myself', 'you']
            : undefined
          : gist
            ? [`{${i}}`]
            : undefined,
        ...(told ? { about: told } : {}),
      },
    };
  };

  const tap = (x: MiniOption, to: string): MiniTap => {
    const label = cut(x.says ?? x.label, 80);
    return {
      to,
      ...(x.step !== undefined
        ? { draft: keep(x.step), ...(x.news ? { news: cut(x.news, 140) } : {}) }
        : { move: x.move }),
      a11y: {
        label,
        about: facts(x.about),
        aliases: also(x.aliases, label),
        icon: x.icon,
        value: x.rank,
        caution: typeof x.caution === 'string' ? cut(x.caution, 80) : x.caution,
      },
    };
  };

  /** Buttons for a handful of options. */
  function choose(
    options: readonly (MiniOption | false | null | undefined)[],
    c: {
      id?: string;
      label?: string;
      cols?: number;
      look?: 'buttons' | 'chips' | 'list';
      prompt?: string;
    } = {},
  ): MiniStep {
    const id = c.id ?? 'choices';
    const all = options.filter((x): x is MiniOption => !!x && (!x.menu || x.menu.length > 0));
    const out: MiniStep = { ...(c.prompt ? { prompt: c.prompt } : {}), parts: [], moves: [] };
    if (!acting || !all.length) return out;
    const items = all.map((x, k): MiniChoice => {
      const to = `${id}:c${k}`;
      if (x.menu)
        for (const m of x.menu.slice(0, 100))
          out.moves.push({
            ...tap(m, to),
            label: cut(m.label, 40),
            ask: cut(x.ask ?? `Which ${low(x.label)}?`, 140),
            ...(m.mark ? { mark: m.mark } : {}),
          });
      else out.moves.push(tap(x, to));
      return {
        id: `c${k}`,
        label: cut(x.label, 40),
        ...(typeof x.sub === 'string' && x.sub ? { sub: cut(x.sub, 40) } : {}),
        ...(x.value !== undefined ? { value: cut(String(x.value), 10) } : {}),
        ...(x.mark ? { mark: x.mark } : {}),
        ...(x.art ? { art: x.art } : {}),
        ...(x.main ? { main: true } : {}),
        ...(x.on ? { on: true } : {}),
      };
    });
    const long = Math.max(...items.map((i) => i.label.length));
    const most = long > 16 ? 2 : long > 8 ? 3 : 6;
    const cols = c.cols ?? Math.ceil(items.length / Math.ceil(items.length / most));
    out.parts.push({
      id,
      a11y: c.label ?? 'Choices',
      choices: {
        items,
        ...(c.look ? { look: c.look } : {}),
        ...(c.look === 'list' ? {} : { cols }),
      },
    });
    return out;
  }

  /** Choosing one player: a vote, or any other pick worded with `does`. */
  function vote(v: MiniVote): MiniStep {
    const out: MiniStep = { prompt: v.prompt ?? 'Who gets your vote?', parts: [], moves: [] };
    if (!acting) return { parts: [], moves: [] };
    const does = v.does ?? 'Vote for {who}';
    const caution = v.caution ?? (v.does ? undefined : FINAL);
    const more = v.aliases ?? (v.does ? [] : ['vote {who}', 'accuse {who}', 'vote out {who}']);
    for (const i of seats) {
      if (!(v.can ?? others)(i)) continue;
      const t = tap(
        {
          label: 'Choose',
          says: named(does, i),
          move: v.vote(i),
          icon: v.icon ?? (v.does ? 'choose' : 'challenge'),
          about: v.about?.(i),
          aliases: [...(i === me ? ['myself', 'me'] : [`{${i}}`]), ...more.map((a) => named(a, i))],
          caution,
        },
        target(i),
      );
      if (caution) {
        t.confirm = true;
        t.label = cut(v.does ? cap(does.replace(/\s*\{who\}.*/, '')) || 'Choose' : 'Vote', 40);
        t.ask = cut(`${named(does, i)}?`, 140);
      }
      out.moves.push(t);
    }
    if (v.skip) {
      const skip: MiniOption = Array.isArray(v.skip) ? { label: 'Skip', move: v.skip } : v.skip;
      const s = choose(
        [
          {
            says: 'Skip the vote',
            icon: 'pass',
            aliases: ['skip', 'abstain', 'vote for nobody', 'nobody', 'pass'],
            ...skip,
          },
        ],
        { id: 'skip', label: 'Other choices' },
      );
      out.parts.push(...s.parts);
      out.moves.push(...s.moves);
    }
    return out;
  }

  /** A yes or no vote, like `<VoteButtons>`. */
  function approve(v: {
    vote: (yes: boolean) => Move;
    yes?: string;
    no?: string;
    /** What is voted on, such as "the crew". */
    what?: string;
    caution?: string | false;
    about?: (yes: boolean) => Facts;
    prompt?: string;
  }): MiniStep {
    const yes = v.yes ?? 'Approve';
    const no = v.no ?? 'Reject';
    const says = (l: string) => (v.what ? `${l} ${v.what}` : l);
    return choose(
      [
        {
          label: yes,
          says: says(yes),
          move: v.vote(true),
          mark: 'check',
          icon: 'yes',
          aliases: [yes, 'vote yes', 'yes', 'approve', 'accept', 'agree'],
          about: v.about?.(true),
          caution: v.caution,
        },
        {
          label: no,
          says: says(no),
          move: v.vote(false),
          mark: 'cross',
          icon: 'challenge',
          aliases: [no, 'vote no', 'no', 'reject', 'decline', 'refuse'],
          about: v.about?.(false),
          caution: v.caution,
        },
      ],
      { id: 'vote', label: 'Vote', cols: 2, prompt: v.prompt ?? `${yes} or ${low(no)}?` },
    );
  }

  /** Choosing several players, such as a team. */
  function team(v: MiniTeam): MiniStep {
    if (!acting) return { parts: [], moves: [] };
    const [min, max] = typeof v.count === 'number' ? [v.count, v.count] : v.count;
    const from = seats.filter(v.can ?? ((i) => !known[i]?.out));
    plainNames = true;
    return {
      prompt: v.prompt ?? `Choose ${min === max ? min : `${min} to ${max}`} players`,
      parts: [],
      moves: [
        {
          pick: {
            from: from.map(target),
            values: from,
            min,
            max,
            // Every team is the player's own choice.
            suggest: [],
            label: cut(v.label ?? 'Done', 40),
            move: v.move(MINI_INPUT as unknown as Seat[]),
            a11y: {
              label: cut(v.does, 80),
              icon: v.icon ?? 'choose',
              aliases: also(v.aliases, v.does),
              about: facts(v.about),
              caution: typeof v.caution === 'string' ? cut(v.caution, 80) : v.caution,
            },
          },
        },
      ],
    };
  }

  const claimOf = <C>(c: MiniClaim<C>): MiniOption => ({
    label: c.label,
    says: c.says ?? `Claim to be the ${c.label}`,
    about: c.about,
    icon: 'choose',
    aliases: c.aliases ?? [
      c.label,
      `claim ${c.label}`,
      `i'm the ${c.label}`,
      `i am the ${c.label}`,
    ],
  });
  const quietOf = (label: string, move: Move): MiniOption => ({
    label,
    says: label,
    move,
    icon: 'pass',
    aliases: ['stay quiet', 'say nothing', 'nothing to say', 'no comment', 'pass', 'skip'],
  });

  /** One statement, like `<Talk>`: suspect or trust a player, claim, remark, or stay quiet. */
  function talk<C = string, X = any>(t: MiniTalk<C, X>): MiniStep {
    if (!acting) return { parts: [], moves: [] };
    type Said = MiniSaid<C, X>;
    const can =
      t.stances === false ? () => false : typeof t.stances === 'function' ? t.stances : others;
    const claims = (t.claims ?? []).filter((c) => c.is !== t.claimed);
    const remarks = t.remarks ?? [];
    const groupOf = (r: { group?: string }, d = 'remark') => r.group ?? d;
    const kinds = (s: Said) => t.reports?.(s) ?? [];
    const kindOf = (s: Said, f: MiniFinding<X>) =>
      kinds(s).find((k) => same(k.is, f.is) && k.can(f.target));
    const claimIn = (s: Said) => claims.find((c) => s.claim !== undefined && same(c.is, s.claim));
    const nameable = (c: MiniClaim<C>, i: Seat) => seats.includes(i) && (c.names?.can ?? others)(i);

    /** Only what may be said, whatever the draft holds. */
    const clean = (d: any): Said => {
      const s: Said = {};
      if (!isObject(d)) return s;
      const c = claims.find((x) => d.claim !== undefined && same(x.is, d.claim));
      if (c) {
        s.claim = c.is;
        if (c.names)
          s.named = [...new Set<Seat>(Array.isArray(d.named) ? d.named : [])]
            .filter((i) => nameable(c, i))
            .slice(0, c.names.count);
      }
      const st = d.stance;
      if (
        isObject(st) &&
        (st.kind === 'suspect' || st.kind === 'trust') &&
        seats.includes(st.target) &&
        can(st.target)
      )
        s.stance = { kind: st.kind, target: st.target };
      if (isObject(d.extra))
        for (const r of remarks) {
          const g = groupOf(r);
          if (d.extra[g] !== undefined && same(d.extra[g], r.is))
            s.extra = { ...s.extra, [g]: r.is };
        }
      const reports: MiniFinding<X>[] = [];
      for (const f of Array.isArray(d.reports) ? d.reports : []) {
        if (!isObject(f) || !seats.includes(f.target)) continue;
        const k = kindOf(s, f as MiniFinding<X>);
        if (!k || reports.some((o) => o.target === f.target)) continue;
        const g = groupOf(k, 'report');
        const used = reports.filter((o) => groupOf(kindOf(s, o)!, 'report') === g).length;
        if (used < (k.most ?? 1)) reports.push({ is: k.is, target: f.target });
      }
      if (reports.length) s.reports = reports;
      return s;
    };

    const composing = !!t.combine && isObject(step) && step.talk === true;
    const now: Said = composing ? clean(step.said) : {};
    const hold = (s: Said): Json => ({ talk: true, said: s as Json });
    const claim = claimIn(now);
    const want = claim?.names?.count ?? 0;
    const chosen = now.named ?? [];
    const naming = want > chosen.length;
    const empty = !Object.keys(now).length;

    const reportWords = (s: Said, f: MiniFinding<X>) => named(kindOf(s, f)!.says, f.target);
    const wordsOf = (s: Said): string[] => {
      const c = claimIn(s);
      const out: string[] = [];
      if (c) {
        out.push(claimOf(c).says!);
        if (c.names && s.named?.length)
          out.push(c.names.says?.(s.named) ?? `naming ${miniWho(s.named)}`);
      }
      for (const f of s.reports ?? []) out.push(reportWords(s, f));
      for (const r of remarks)
        if (s.extra && same(s.extra[groupOf(r)], r.is)) out.push(r.says ?? r.label);
      if (s.stance) out.push(`${STANCES[s.stance.kind].label} {${s.stance.target}}`);
      return out;
    };
    const whole = (s: Said) =>
      wordsOf(s)
        .map((w, i) => (i ? low(w) : w))
        .join(', ');

    /** Says `one` at once, or gathers `next` in the draft. */
    const put = (
      one: Said,
      next: Said,
      gather = composing,
    ): Pick<MiniOption, 'move' | 'step' | 'news'> => {
      if (!gather) return { move: t.say(one) };
      const s = clean(next);
      const c = claimIn(s);
      const left = (c?.names?.count ?? 0) - (s.named?.length ?? 0);
      const w = whole(s);
      return {
        step: hold(s),
        news: !w
          ? 'Nothing to say yet'
          : left > 0
            ? `${w}. ${c!.names!.prompt ?? `Name ${left} more`}`
            : `${cut(w, 110)}. Add more, or say it`,
      };
    };

    const moves: MiniMove[] = [];
    const perSeat = (i: Seat, list: MiniOption[]) => {
      for (const x of list)
        moves.push({
          ...tap(x, target(i)),
          label: cut(x.label, 40),
          ask: `What do you say about ${named('{who}', i)}?`,
        });
    };

    if (composing) {
      if (now.stance) marks.set(now.stance.target, `You ${now.stance.kind}`);
      for (const f of now.reports ?? []) {
        const k = kindOf(now, f)!;
        marks.set(f.target, k.tag ?? k.label);
      }
      for (const i of chosen) marks.set(i, 'Named');
    }

    const offered = kinds(now);
    for (const i of seats) {
      const list: MiniOption[] = [];
      if (naming) {
        if (!nameable(claim!, i)) continue;
        const on = chosen.includes(i);
        const next = on ? chosen.filter((x) => x !== i) : [...chosen, i];
        perSeat(i, [
          {
            label: on ? 'Drop' : 'Name',
            says: named(on ? 'Drop {who}' : (claim!.names!.does ?? 'Name {who}'), i),
            icon: on ? 'undo' : 'choose',
            aliases: on ? [] : i === me ? ['myself', 'me'] : [`{${i}}`, `name {${i}}`],
            ...put({}, { ...now, named: next }),
          },
        ]);
        continue;
      }
      if (can(i))
        for (const kind of ['suspect', 'trust'] as const) {
          const s = STANCES[kind];
          if (now.stance?.kind === kind && now.stance.target === i) continue;
          const stance = { kind, target: i };
          list.push({
            label: s.label,
            says: `${s.label} {${i}}`,
            icon: s.icon,
            aliases: [...(t.aliases?.(i, kind) ?? []), ...s.also.map((a) => named(a, i))],
            ...put({ stance }, { ...now, stance }),
          });
        }
      for (const k of offered) {
        if (!k.can(i)) continue;
        const f = { is: k.is, target: i };
        const had = now.reports ?? [];
        if (had.some((o) => o.target === i && same(o.is, k.is))) continue;
        const g = groupOf(k, 'report');
        let rest = had.filter((o) => o.target !== i);
        const kin = rest.filter((o) => groupOf(kindOf(now, o)!, 'report') === g);
        const most = k.most ?? 1;
        if (most <= 0) continue;
        if (kin.length >= most) {
          if (most > 1) continue;
          rest = rest.filter((o) => !kin.includes(o));
        }
        list.push({
          label: k.label,
          says: named(k.says, i),
          icon: k.icon ?? 'choose',
          about: k.about?.(i),
          aliases: k.aliases?.map((a) => named(a, i)),
          ...put({ reports: [f] }, { ...now, reports: [...rest, f] }),
        });
      }
      perSeat(i, list);
    }
    const speaks = moves.length > 0;

    const options: MiniOption[] = [];
    if (!naming) {
      for (const r of remarks) {
        const { is, group, ...x } = r;
        const g = group ?? 'remark';
        if (now.extra && same(now.extra[g], is)) continue;
        options.push({
          icon: 'choose',
          ...x,
          ...put({ extra: { [g]: is } }, { ...now, extra: { ...now.extra, [g]: is } }),
        });
      }
      const offers = claims.flatMap((c): MiniOption[] => {
        if (c === claim) return [];
        const one: Said = { claim: c.is };
        const opens = !!t.combine && (!!c.names || kinds(one).length > 0);
        return [
          { ...claimOf(c), ...put(one, { ...now, claim: c.is, named: [] }, composing || opens) },
        ];
      });
      // Many claims fold into one menu beside other controls.
      if (t.combine && offers.length > 1)
        options.push({ label: 'Claim role', ask: 'Which role do you claim?', menu: offers });
      else options.push(...offers);
    }

    const quiet = t.quiet !== false && quietOf(t.quiet ?? 'Stay quiet', t.say({}));
    // Statements of several parts keep their controls in one row beside the players.
    const row = (n: number) =>
      t.combine
        ? {
            id: 'talk',
            label: 'Statements',
            cols: t.cols ?? Math.min(n, 4),
            look: t.look ?? ('chips' as const),
          }
        : { id: 'talk', label: 'Statements', cols: t.cols, look: t.look };
    if (!composing) {
      if (quiet) options.push(quiet);
      if (t.combine)
        options.push({
          label: 'Say several',
          says: 'Say several things',
          icon: 'choose',
          aliases: [
            'combine statements',
            'say more than one thing',
            'build a statement',
            'several things',
          ],
          about: ['gathers parts of one statement before saying it'],
          step: hold({}),
          news: 'Choose the parts of your statement, then say it',
        });
      const rest = choose(options, row(options.length));
      return {
        prompt: t.prompt ?? (speaks ? 'Speak about a player, or stay quiet' : 'What will you say?'),
        parts: rest.parts,
        moves: [...moves, ...rest.moves],
      };
    }

    const said = whole(now);
    const end = choose(
      [
        !empty &&
          !naming && {
            label: 'Say it',
            says: `Say it: ${low(said)}`,
            main: true,
            icon: 'yes',
            aliases: ['say it', 'say that', 'speak', 'done', 'send it', "that's all"],
            about: wordsOf(now),
            move: t.say(now),
          },
        empty && quiet,
        {
          label: empty ? 'Back' : 'Clear',
          says: empty ? 'Go back to single statements' : 'Clear my statement',
          icon: 'undo',
          caution: false,
          aliases: empty ? ['back', 'go back'] : ['clear', 'clear it', 'scratch that', 'undo'],
          step: {},
        },
      ],
      { id: 'say', label: 'Your statement', cols: 2, look: 'chips' },
    );
    const rest = choose(options, row(options.length));
    return {
      prompt: naming
        ? (claim!.names!.prompt ?? `Name ${want - chosen.length} more`)
        : empty
          ? 'Choose the parts of your statement'
          : `${cut(said, 110)}. Add more, or say it`,
      parts: [...rest.parts, ...end.parts],
      moves: [...moves, ...end.moves, ...rest.moves],
    };
  }

  const roleSays = role
    ? (role.says ?? `${/^[aeiou]/i.test(role.name) ? 'an' : 'a'} ${role.name}`)
    : '';

  /** The whole view: role and numbers, the board, the players, and the step's controls. */
  function view(v: MiniCouncilView): MiniView {
    const { about, news, facts: more, past, board, players, secret, covered: ask, ...rest } = v;
    const shut = acting && !!secret && covered;
    const parts: MiniPart[] = [];
    const moves: MiniMove[] = [];
    const stats: MiniStat[] = [];
    if (role && !over)
      stats.push(
        covered
          ? { label: 'Hidden', mark: 'lock', a11y: 'Your role is hidden' }
          : {
              label: cut(role.name, 16),
              ...(role.art
                ? { art: role.art }
                : { mark: role.bad ? ('cross' as const) : ('check' as const) }),
              ...(role.bad ? { tone: 'bad' as const } : {}),
              a11y: cut(`You are ${roleSays}`, 80),
            },
      );
    stats.push(...(o.stats ?? []).slice(0, 4 - stats.length));
    if (stats.length) parts.push({ id: 'council', a11y: 'Table', optional: true, stats });
    parts.push(...(board ?? []));
    if (players !== false)
      parts.push({
        id: 'roster',
        a11y: over ? 'Roles revealed' : 'Players',
        ...(players === 'optional' ? { optional: true } : {}),
        roster: { players: seats.map(player) },
      });
    if (shut) {
      parts.push({
        id: 'cover',
        a11y: 'Your role',
        choices: { items: [{ id: 'show', label: 'Show my role', main: true, mark: 'lock' }] },
      });
      moves.push(cover('cover:show'));
    } else {
      parts.push(...(rest.parts ?? []));
      if (acting) moves.push(...(rest.moves ?? []));
      if (acting && role) moves.push(cover('menu'));
    }

    const mine: Maybe[] =
      !role || over
        ? []
        : covered
          ? ['your role is hidden']
          : [
              `you are ${roleSays}${typeof role.goal === 'string' && role.goal ? `: ${low(bare(role.goal))}` : ''}`,
              ...(Array.isArray(role.secret) ? role.secret : [role.secret as Maybe]).map(
                (s) => typeof s === 'string' && s && `only you know: ${bare(s)}`,
              ),
            ];
    const head = sentences([about, news]);
    const a11y: MiniA11y = {
      ...(head ? { label: cut(head, 200) } : {}),
      about: facts(mine, more, record ? [...(past ?? [])].reverse() : undefined),
    };
    const prompt = shut ? (ask ?? 'Show your role to go on') : rest.prompt;
    return {
      ...rest,
      ...(prompt !== undefined ? { prompt: cut(bare(prompt), 140) } : {}),
      a11y,
      parts,
      moves,
      ...(role && !over ? { private: true } : {}),
      ...(!ctx.watching && !over ? { draft: COVER } : {}),
    };
  }

  return {
    /** Whether this player may move now. */
    acting,
    /** Whether private things may show. Always true once the match is over. */
    open,
    /** Whether the full record may show, like `useRecord()`. */
    record,
    /** Whether the match is over. */
    over,
    /** What was set up in this step with `step` on an option or `draft()`. Check its shape. */
    step,
    /** The draft value that sets `step`, for a move of your own. */
    draft: (next: Json | null) => keep(next),
    /** The target of a player in the roster. */
    at: target,
    choose,
    vote,
    team,
    approve,
    talk,
    view,
  };
}

export type MiniCouncil = ReturnType<typeof miniCouncil>;
