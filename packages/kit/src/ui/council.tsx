// Pieces for games of hidden roles: a coverable role, a table of players,
// statements, secret choices, reveals, and a record of votes.
import {
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Seat } from '../api';
import type { Stance } from '../play/roles';
import { MatchContext, useMatch } from '../view/context';
import { lag, sound } from '../view/sound';
import { Button, cx, vars } from './base';
import type { Beat, Beats } from './beat';
import { Figure, type FigureName } from './figure';
import { Token } from './grid';
import { bump, cheer, flip, land, pulse, rise, shake, useChange } from './motion';
import type { Tone } from './pieces';
import { releaseHeld, unsteady, useSteady } from './steady';
import { useDraft, useTable } from './table';

const art = (a: FigureName | ReactNode, size?: number) =>
  typeof a === 'string' && /^[a-z]+$/.test(a) ? <Figure name={a as FigureName} size={size} /> : a;

/** The number in "Bot 3", or the first letter of a name. */
const initial = (n: string) => /\d+$/.exec(n)?.[0].slice(-2) ?? [...n][0]?.toUpperCase();

export interface Cover {
  /** Whether private things may show. Always true once the match is over. */
  open: boolean;
  toggle(): void;
  show(): void;
  hide(): void;
}

/** The draft `miniCouncil` keeps the cover in. */
const COUNCIL = 'council';
interface Kept {
  hide?: boolean;
  [more: string]: unknown;
}

/**
 * Whether this player's role and secrets are showing. Pass it to
 * `<RoleHeader cover>` and draw private marks only while `cover.open`.
 * A new `key` puts the cover back as it started. Without arguments the cover
 * is shared with the `miniCouncil` of the game's mini view.
 */
export function useCover(startOpen = true, key: string | number = ''): Cover {
  const over = !!useContext(MatchContext)?.result;
  const shared = startOpen && key === '';
  const [held, set] = useState({ key, shown: startOpen });
  const [kept, keep] = useDraft<Kept | null>(null, 'match', shared ? COUNCIL : undefined);
  const shown = shared ? kept?.hide !== true : held.key === key ? held.shown : startOpen;
  const put = (to: boolean | null) => {
    if (!shared) return set((h) => ({ key, shown: to ?? !(h.key === key ? h.shown : startOpen) }));
    const { hide: _, ...rest } = kept && typeof kept === 'object' ? kept : {};
    const next = (to ?? !shown) ? rest : { ...rest, hide: true };
    keep(Object.keys(next).length ? next : null);
  };
  return {
    open: shown || over,
    toggle: () => put(null),
    show: () => put(true),
    hide: () => put(false),
  };
}

const Lock = () => (
  <svg className="z-lock" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="3" y="7" width="10" height="7.5" rx="2" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  </svg>
);

/**
 * Frames something only this player can see, such as their hand, in the
 * same dashed outline and lock as the role in `RoleHeader`.
 */
export function Private({
  label = 'Only you see this',
  aside,
  className,
  children,
}: {
  label?: string;
  aside?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={cx('z-private', className)} aria-label={label}>
      <div className="z-private-head">
        <span>
          <Lock />
          {label}
        </span>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * The top of a hidden-role game. `prompt` is the one statement of what is
 * happening and what to do now, with `news` as a brief line about the latest
 * event. Below it, everything private sits in one outlined panel marked
 * "Only you see this". Leave `role` out for spectators. The header keeps its
 * height as its words change. While a `beat` is told, it takes the prompt's place.
 */
export function RoleHeader({
  title,
  prompt,
  error,
  active,
  held,
  beat,
  step,
  news,
  secret,
  goal,
  role,
  art: face,
  tone,
  color,
  cover,
  className,
  children,
}: {
  /** Where the game stands, such as "Round 2 of 3". Once it is over, the verdict. */
  title: ReactNode;
  /** What to do now, or what everyone is waiting for, in one sentence. */
  prompt?: ReactNode;
  /** Shown in place of `prompt`. */
  error?: string | null;
  /** Whether this player must act. Defaults to whether it is their turn. */
  active?: boolean;
  /** Keeps `prompt` up after the match ends, while its last moves are still landing. */
  held?: boolean;
  /** From `useBeat`. Tells who just acted and what happened. */
  beat?: Beats;
  /** A short extra beside `title`, such as "3 cards left". */
  step?: string;
  /** The latest thing everyone learned. */
  news?: ReactNode;
  /** What only this player knows. Hidden while covered. */
  secret?: ReactNode;
  /** What this role wants. Hidden while covered. */
  goal?: ReactNode;
  /** The name of this player's role. */
  role?: string | null;
  art?: FigureName | ReactNode;
  /** Fills the art's tile, as `bad` for the hidden side. Leave out for most roles. */
  tone?: Tone;
  color?: string;
  cover?: Cover;
  className?: string;
  /** More private content for the panel, such as a reference list. */
  children?: ReactNode;
}) {
  const { result, me, turn } = useMatch();
  const table = useTable();
  const told = beat?.now ?? null;
  const over = !!result && !held && !beat?.busy;
  const open = cover?.open ?? true;
  const card = useRef<HTMLDivElement>(null);
  useChange(open, () => card.current && rise(card.current, 0, 3));
  const line = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLElement>(null);
  const asking = !over && prompt !== undefined;
  const yours = asking && !result && (active ?? (me !== null && turn.includes(me)));
  // Whoever goes on choosing keeps their prompt and reads the news beneath it.
  const aside = yours && !error && told?.hold === false ? told : null;
  const telling = asking && !error && !aside ? told : null;
  const said = error || (telling ? telling.text : prompt);
  const below = telling
    ? telling.detail
    : aside
      ? [aside.text, aside.detail].filter(Boolean).join(' ')
      : news;
  const mine = yours && !telling;
  useSteady(box, asking);
  useLayoutEffect(() => {
    if (over) releaseHeld();
  }, [over]);
  useSteady(side);
  useChange(typeof said === 'string' ? said : '', () => rise(line.current, 0, 4));
  useChange(telling?.id ?? -1, () => telling && pulse(box.current));

  return (
    <header className={cx('z-rolehead', className)}>
      <div
        ref={box}
        className="z-rolehead-text"
        data-ask={asking || undefined}
        data-mine={mine || undefined}
        data-error={(asking && !!error) || undefined}
        data-beat={telling ? (telling.tone ?? 'plain') : undefined}
      >
        {asking ? (
          <>
            <p className="z-rolehead-at">
              {mine && <b>Your move</b>}
              {telling && (
                <b key={telling.id} className="z-beat-who">
                  {telling.by != null ? table.name(telling.by) : 'Just now'}
                </b>
              )}
              <span>
                {title}
                {step && ` · ${step}`}
              </span>
            </p>
            <div role="status">
              <h2 ref={line}>{said}</h2>
            </div>
          </>
        ) : (
          <h2>
            {title}
            {step && <small>{step}</small>}
          </h2>
        )}
        {(below || (asking && (news !== undefined || beat))) && (
          <div className="z-rolehead-news">{below}</div>
        )}
        {telling && beat && (
          <i
            key={telling.id}
            className="z-beat-time"
            style={{ animationDuration: `${beat.ms}ms` }}
          />
        )}
      </div>
      {role && !over && (
        <section
          ref={side}
          className="z-private z-rolecard"
          aria-label="Only you see this"
          data-tone={open ? tone : undefined}
          data-down={!open || undefined}
          style={vars({ '--z-role': open ? color : undefined })}
        >
          <div className="z-private-head">
            <span>
              <Lock />
              {open ? 'Only you see this' : 'Your role is hidden'}
            </span>
            {cover && (
              <button
                type="button"
                aria-label={open ? `You are ${role}. Hide your role` : 'Show your role'}
                onClick={() => {
                  cover.toggle();
                  requestAnimationFrame(() => unsteady(side.current));
                }}
              >
                {open ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
          {open && (
            <div className="z-rolecard-body" ref={card}>
              {face != null && (
                <span className="z-rolecard-art" aria-hidden="true">
                  {art(face, 28)}
                </span>
              )}
              <div>
                <b className="z-rolecard-name">Your role: {role}</b>
                {secret && <p className="z-rolehead-secret">{secret}</p>}
                {goal && <p className="z-rolehead-goal">{goal}</p>}
              </div>
            </div>
          )}
          {open && children}
        </section>
      )}
    </header>
  );
}

export interface RosterTag {
  text: string;
  /** `draft` marks something not yet said. */
  tone?: Tone | 'draft';
}

export interface RosterSeat {
  /** A bold line under the name, such as a known or claimed role. */
  role?: ReactNode;
  /** A quiet line, such as what they said. Keep to one short line per player. */
  note?: ReactNode;
  /** What only this viewer knows about them. Drawn with the lock of `Private`. */
  secret?: ReactNode;
  /** One large value at the end, such as a claimed total. */
  value?: ReactNode;
  /** Drawn in the player's disc in place of their initial. */
  art?: FigureName | ReactNode;
  /** Fills the disc. */
  color?: string;
  /** Tints the tile, as for a known side. */
  tone?: Tone;
  /** Out of the game. */
  out?: boolean;
  /** Whose turn it is. */
  now?: boolean;
  /** A tick beside the name, with what it means, such as "voted". */
  done?: string | false;
  /** How many suspect this player. */
  heat?: number;
  /** A short word on the top edge, such as "Lead". */
  mark?: string;
  /** Part of the team under discussion. */
  team?: boolean;
  /** A revealed yes or no vote. */
  vote?: boolean | null;
  won?: boolean;
  tags?: RosterTag[];
  /** Exposed as `data-role` for styles and tests. */
  id?: string;
}

/** Arrow keys move between the players who can be picked. */
function arrows(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  const list = [...e.currentTarget.querySelectorAll('button')];
  const next = list[list.indexOf(e.target as HTMLButtonElement) + by];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

const Mark = ({ yes }: { yes: boolean }) => (
  <svg className="z-votemark" data-yes={yes || undefined} viewBox="0 0 20 20" aria-hidden="true">
    <path d={yes ? 'M5.5 10.5l3 3 6-7' : 'M6.5 6.5l7 7M13.5 6.5l-7 7'} />
  </svg>
);

/**
 * Every player as a tile to pick, with what is known and said about them.
 * Players `canPick` allows are buttons while `onPick` is given. Discs stay
 * plain, so that color is left for sides and outcomes. Tiles keep their
 * height as notes come and go, and a `beat` marks who acted and whom it hit.
 */
export function Roster({
  names,
  seat = () => ({}),
  onPick,
  canPick,
  picked,
  beat,
  marks,
  dim,
  realNames,
  seatColors,
  label = 'Players',
  className,
}: {
  /** Players kept inside one game, such as `roster.names`, in place of the match's seats. */
  names?: readonly string[];
  seat?: (seat: Seat) => RosterSeat;
  onPick?: (seat: Seat) => void;
  canPick?: (seat: Seat) => boolean;
  picked?: Seat | readonly Seat[] | null;
  /** From `useBeat`. Marks who just acted and whom it happened to. */
  beat?: Beats;
  /** Keeps room for `mark`s before any shows. */
  marks?: boolean;
  /** Shades the table, as at night. */
  dim?: boolean;
  /** Shows this player's own name in place of "You". */
  realNames?: boolean;
  /** Fills each disc with its seat's color. Only for games that draw players' pieces in that color elsewhere. */
  seatColors?: boolean;
  label?: string;
  className?: string;
}) {
  const match = useMatch();
  const seats = names ? names.map((name, i) => ({ seat: i, name })) : match.seats;
  const table = useTable();
  const ref = useRef<HTMLUListElement>(null);
  const told = beat?.now ?? null;
  const all = seats.map((s) => {
    const r = seat(s.seat);
    if (!told) return r;
    const by = told.by === s.seat;
    const hit = beat!.hits(s.seat);
    const mark = (by ? told.mark : hit ? told.hit : undefined) ?? r.mark;
    return { ...r, mark, now: beat!.busy ? by : r.now };
  });
  const marked = useRef(false);
  if (marks || beat || all.some((r) => r.mark)) marked.current = true;
  useSteady(ref, true, undefined, true);
  const each = (
    test: (r: RosterSeat, i: number) => boolean,
    go: (el: Element, k: number) => void,
  ) => {
    let k = 0;
    all.forEach((r, i) => {
      const el = ref.current?.children[i]?.firstElementChild;
      if (el && test(r, i)) go(el, k++);
    });
  };
  const key = (f: (r: RosterSeat) => unknown) => all.map((r) => String(f(r) ?? '')).join('|');
  const changed = (was: string, now: string) => {
    const a = was.split('|');
    const b = now.split('|');
    return (_: RosterSeat, i: number) => !!b[i] && a[i] !== b[i];
  };
  const votes = key((r) => r.vote);
  const hear = (was: string, now: string, name: 'card' | 'flip' | 'tap', gap: number) =>
    each(changed(was, now), (el, k) => {
      if (k < 4) sound(name, { at: el, force: 0.8, delay: lag(k * gap) });
    });
  useChange(
    votes,
    (was) => each(changed(was, votes), (el, k) => land(el.querySelector('.z-votemark'), k * 50)),
    (was) => hear(was, votes, 'card', 80),
  );
  const ids = key((r) => r.id);
  useChange(
    ids,
    (was) =>
      each(changed(was, ids), (el, k) => {
        const disc = el.querySelector('.z-token');
        if (disc) flip(disc, k * 60);
      }),
    (was) => hear(was, ids, 'flip', 80),
  );
  const now = key((r) => r.now || '');
  useChange(now, (was) => each(changed(was, now), (el) => bump(el, 0, 1.03)));
  const notes = key((r) => (typeof r.note === 'string' ? r.note : ''));
  useChange(notes, (was) =>
    each(changed(was, notes), (el) => rise(el.querySelector('.z-roster-note'), 0, 3)),
  );
  const done = key((r) => r.done || '');
  useChange(
    done,
    (was) => each(changed(was, done), (el) => land(el.querySelector('.z-roster-done'))),
    (was) => hear(was, done, 'tap', 80),
  );
  const out = key((r) => r.out || '');
  useChange(out, (was) => each(changed(was, out), (el) => shake(el, true)));
  useChange(told?.id ?? -1, () => {
    if (!told) return;
    each(
      (_, i) => i === told.by,
      (el) => {
        pulse(el);
        land(el.querySelector('.z-roster-mark'));
      },
    );
    each(
      (_, i) => beat!.hits(i),
      (el, k) => {
        pulse(el, 220 + k * 60);
        bump(el, 220 + k * 60, 1.03);
        land(el.querySelector('.z-roster-mark'), 220 + k * 60);
      },
    );
  });
  useChange(
    key((r) => r.won || ''),
    (_, wait) =>
      each(
        (r) => !!r.won,
        (el, k) => cheer(el, wait + 300 + k * 60, 5),
      ),
  );

  return (
    <ul
      ref={ref}
      className={cx('z-roster', className)}
      aria-label={label}
      data-dim={dim || undefined}
      data-many={seats.length > 6 || undefined}
      data-marks={marked.current || undefined}
      onKeyDown={arrows}
    >
      {seats.map(({ seat: i, name }) => {
        const r = all[i];
        const can = !!onPick && (canPick?.(i) ?? true);
        const on = Array.isArray(picked) ? picked.includes(i) : picked === i;
        const body = (
          <>
            <span className="z-roster-face">
              <span aria-hidden="true">
                <Token seat={i} color={r.color ?? (r.out || !seatColors ? 'light' : undefined)}>
                  {r.art != null ? art(r.art) : initial(name)}
                </Token>
              </span>
              {r.vote != null && (
                <span
                  className="z-roster-vote"
                  role="img"
                  aria-label={r.vote ? 'voted yes' : 'voted no'}
                >
                  <Mark yes={r.vote} />
                </span>
              )}
            </span>
            <span className="z-roster-who">
              <b>
                {realNames || names ? name : table.name(i)}
                {r.done && (
                  <span className="z-roster-done" role="img" aria-label={` ${r.done}`}>
                    ✓
                  </span>
                )}
              </b>
              {r.secret && (
                <span className="z-roster-secret">
                  <Lock />
                  <span className="z-hidden">Only you know: </span>
                  {r.secret}
                </span>
              )}
              {r.role && <span className="z-roster-role">{r.role}</span>}
              {r.note && <span className="z-roster-note">{r.note}</span>}
            </span>
            {r.mark && <span className="z-roster-mark">{r.mark}</span>}
            {r.value != null && r.value !== false && (
              <span className="z-roster-value">{r.value}</span>
            )}
            {!!r.heat && (
              <span className="z-roster-heat" title="Players who suspect them">
                {r.heat}
                <span className="z-hidden"> suspecting</span>
              </span>
            )}
            {r.won && <span className="z-roster-won">Won</span>}
            {!!r.tags?.length && (
              <span className="z-roster-tags">
                {r.tags.map((t, k) => (
                  <span key={k} data-tone={t.tone}>
                    {t.text}
                  </span>
                ))}
              </span>
            )}
          </>
        );
        const props = {
          className: 'z-roster-seat',
          'data-out': r.out || undefined,
          'data-now': r.now || undefined,
          'data-acted': (told && told.by === i) || undefined,
          'data-hit': told && told.by !== i && beat!.hits(i) ? (told.tone ?? 'plain') : undefined,
          'data-team': r.team || undefined,
          'data-tone': r.tone,
          'data-role': r.id,
          'data-secret': r.secret ? true : undefined,
        };
        return (
          <li key={i}>
            {can ? (
              <button type="button" {...props} aria-pressed={on} onClick={() => onPick!(i)}>
                {body}
              </button>
            ) : (
              <div {...props} data-team={on || r.team || undefined}>
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The table of a hidden-role game. `head`, usually a `RoleHeader`, spans the
 * top. `side` sits beside the table on wide screens and below it on narrow
 * ones. Give the `Board` a `width` near 1000 when there is a `side`.
 */
export function Council({
  head,
  side,
  children,
  className,
}: {
  head?: ReactNode;
  side?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('z-council', className)}>
      {head}
      <div className="z-council-cols" data-alone={!side || undefined}>
        <div>{children}</div>
        {side && <aside>{side}</aside>}
      </div>
    </div>
  );
}

/** Whether the full record may show: once the match is over, or with `recordSetting` on. */
export function useRecord(): boolean {
  const { result, settings } = useMatch();
  return !!result || settings?.record === true;
}

/**
 * Holds a game's full record of what happened. Players remember for
 * themselves while they play, so it shows only at the end, unless the table
 * turned on `recordSetting`.
 */
export function GameRecord({ children }: { children?: ReactNode }) {
  return useRecord() ? children : null;
}

/** Reference that players may want now and then, such as the roles in play. Starts closed. */
export function Reference({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <details className="z-reference">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

/** Words for a stance, such as "Suspects Ada". */
export function useStanceWords() {
  const table = useTable();
  return (s: Stance) => {
    const who = table.name(s.target);
    return `${s.kind === 'suspect' ? 'Suspects' : 'Trusts'} ${who === 'You' ? 'you' : who}`;
  };
}

/**
 * Words a stance as a `Beat` for `useBeat`: "Ada suspects Bo." Without a
 * stance it says the speaker stayed quiet.
 */
export function useStanceBeat() {
  const table = useTable();
  return (by: Seat, s: Stance | null | undefined): Beat => {
    if (!s) return { by, text: `${table.say(by, 'stay', 'stays')} quiet.`, mark: 'Quiet' };
    const who = table.name(s.target);
    const doubt = s.kind === 'suspect';
    return {
      by,
      at: s.target,
      text: `${doubt ? table.say(by, 'suspect', 'suspects') : table.say(by, 'trust', 'trusts')} ${who === 'You' ? 'you' : who}.`,
      mark: doubt ? 'Suspects' : 'Trusts',
      hit: doubt ? 'Suspected' : 'Trusted',
      tone: doubt ? 'hold' : 'good',
    };
  };
}

/**
 * Composes one statement. With a player `about`, it offers Suspect and Trust
 * and any `children` about them. Without one, it shows `children`, such as
 * claims. `said` previews the statement. `onSay` gets whether anything was said.
 */
export function Talk<C extends string = string>({
  about,
  stance,
  onStance,
  claims,
  claim,
  claimed,
  onClaim,
  claimLabel = 'Claim a role',
  said,
  onSay,
  onClear,
  quiet = 'Stay quiet',
  ready = true,
  children,
}: {
  /** The player picked in the `Roster`, or null. */
  about: Seat | null;
  stance?: Stance | null;
  /** Leave out when this player can't be suspected or trusted. */
  onStance?: (s: Stance | null) => void;
  /** Roles anyone may claim. */
  claims?: readonly { value: C; label: string }[];
  claim?: C | null;
  /** True once a claim stands, which takes away "None". */
  claimed?: boolean;
  onClaim?: (c: C | null) => void;
  /** What a screen reader calls the claims. */
  claimLabel?: string;
  /** The statement in words. Empty means nothing to say. */
  said: string;
  onSay: (something: boolean) => void;
  /** Leave out when a statement can't be taken back, as for a required claim. */
  onClear?: () => void;
  quiet?: string;
  /** False holds back a statement that is not finished. */
  ready?: boolean;
  children?: ReactNode;
}) {
  const { seats } = useMatch();
  const ref = useRef<HTMLDivElement>(null);
  useSteady(ref);
  const choose = (kind: Stance['kind']) =>
    onStance?.(stance?.kind === kind && stance.target === about ? null : { kind, target: about! });
  return (
    <div ref={ref} className="z-talk">
      {about !== null ? (
        <fieldset className="z-talk-row" aria-label={`About ${seats[about]?.name}`}>
          {onStance && (
            <>
              <Button onClick={() => choose('suspect')}>Suspect</Button>
              <Button onClick={() => choose('trust')}>Trust</Button>
            </>
          )}
          {children}
        </fieldset>
      ) : (
        <>
          {children}
          {claims && claims.length > 0 && onClaim && (
            <div className="z-talk-claim">
              <span aria-hidden="true">Claim</span>
              <fieldset className="z-choice" aria-label={claimLabel}>
                {!claimed && (
                  <button type="button" aria-pressed={claim == null} onClick={() => onClaim(null)}>
                    None
                  </button>
                )}
                {claims.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={claim === c.value}
                    onClick={() => onClaim(c.value)}
                  >
                    {c.label}
                  </button>
                ))}
              </fieldset>
            </div>
          )}
        </>
      )}
      {said && <p className="z-talk-said">“{said}”</p>}
      <div className="z-talk-row">
        {said ? (
          <>
            <Button primary disabled={!ready} onClick={() => onSay(true)}>
              Say it
            </Button>
            {onClear && <Button onClick={onClear}>Clear</Button>}
          </>
        ) : (
          <Button onClick={() => onSay(false)}>{quiet}</Button>
        )}
      </div>
    </div>
  );
}

/** Two buttons for a yes or no vote. */
export function VoteButtons({
  yes = 'Approve',
  no = 'Reject',
  onVote,
}: {
  yes?: string;
  no?: string;
  onVote: (yes: boolean) => void;
}) {
  return (
    <div className="z-votebuttons">
      <Button onClick={() => onVote(true)}>
        <Mark yes />
        {yes}
      </Button>
      <Button onClick={() => onVote(false)}>
        <Mark yes={false} />
        {no}
      </Button>
    </div>
  );
}

export interface SecretCard {
  art: FigureName | ReactNode;
  /** What a screen reader says. */
  label: string;
  tone?: Tone;
}

/**
 * Cards that were played in secret, turned face up one after another. Give
 * them in an order that hides who played which, as `anonymousVotes` does.
 * A new `id` replays the reveal. `sealed` draws that many face down.
 */
export function Reveal({
  cards,
  id,
  sealed = 0,
  waiting = 0,
  label = 'Revealed',
}: {
  cards: readonly SecretCard[];
  id?: string | number;
  /** Face-down cards already played. */
  sealed?: number;
  /** Empty places for cards still to come. */
  waiting?: number;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useChange(
    id ?? '',
    () => {
      const list = ref.current?.querySelectorAll('.z-secret[data-up]') ?? [];
      list.forEach((el, k) => {
        rise(el, 0, 4);
        flip(el, 120 + k * 160);
      });
    },
    () => {
      const list = ref.current?.querySelectorAll('.z-secret[data-up]') ?? [];
      list.forEach((_, k) => {
        if (k < 4) sound('flip', { material: 'paper', delay: lag(120 + k * 160) });
      });
    },
  );
  useChange(
    sealed,
    (was) => {
      if (sealed > was) land(ref.current?.querySelectorAll('.z-secret[data-down]')[sealed - 1]);
    },
    (was) => {
      if (sealed > was) sound('card');
    },
  );
  return (
    <div
      ref={ref}
      className="z-reveal"
      role="img"
      aria-label={`${label}: ${
        cards.length
          ? cards.map((c) => c.label).join(', ')
          : `${sealed} of ${sealed + waiting} sealed`
      }`}
    >
      {cards.map((c, k) => (
        <span key={k} className="z-secret" data-up data-tone={c.tone}>
          {art(c.art, 28)}
        </span>
      ))}
      {Array.from({ length: sealed }, (_, k) => (
        <span key={`s${k}`} className="z-secret" data-down />
      ))}
      {Array.from({ length: waiting }, (_, k) => (
        <span key={`w${k}`} className="z-secret" data-empty />
      ))}
    </div>
  );
}

/** What one player did in a round, where that was more than yes or no. */
export interface HistoryCell {
  /** A short mark, such as a claim and what came of it. */
  show: ReactNode;
  /** The same in words for screen readers. */
  label: string;
  tone?: Tone;
}

export interface VoteRound {
  /** A short heading, such as "2". */
  title: ReactNode;
  /** Who proposed, if anyone. */
  by?: Seat;
  /** The players proposed. */
  team?: readonly Seat[];
  /** Each seat's vote. Leave out while voting goes on. */
  votes?: readonly (boolean | null)[];
  /** Each seat's part in the round, drawn in place of a vote. */
  cells?: readonly (HistoryCell | null)[];
  passed?: boolean;
  /** What came of it afterward, such as whether the team succeeded. */
  outcome?: { tone: Tone; text: string; art?: FigureName | ReactNode };
  /** The round in words for screen readers. */
  label: string;
}

/**
 * A record of proposals and votes: a row per player and a column per round,
 * newest at the right. Filled cells mark the proposed team and a corner
 * marks who proposed. The latest `most` rounds show until expanded.
 * Like any `GameRecord`, it waits for the end of the match.
 */
export function VoteHistory(props: Parameters<typeof History>[0]) {
  return useRecord() ? <History {...props} /> : null;
}

function History({
  rounds,
  most = 6,
  title = 'Votes so far',
  empty = 'Proposals and votes will show here.',
  legend = ['Proposed', 'On the team'],
  total = 'Result',
}: {
  rounds: readonly VoteRound[];
  most?: number;
  title?: string;
  empty?: string;
  legend?: [by: string, team: string];
  /** The name of the last row. */
  total?: string;
}) {
  const { seats } = useMatch();
  const table = useTable();
  const [all, setAll] = useState(false);
  const from = all ? 0 : Math.max(0, rounds.length - most);
  const shown = rounds.slice(from);
  const votes = !rounds.some((r) => r.cells) || rounds.some((r) => r.votes);
  const keyed = votes || rounds.some((r) => r.by !== undefined || r.team);
  const ref = useRef<HTMLTableElement>(null);
  useChange(rounds.length, (was) => {
    if (rounds.length > was)
      ref.current?.querySelectorAll('tr > :last-child').forEach((el) => {
        rise(el, 0, 4);
      });
  });
  return (
    <section className="z-history" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {rounds.length > most && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? 'Show fewer' : `Show all ${rounds.length}`}
          </button>
        )}
      </header>
      {rounds.length === 0 ? (
        <p className="z-history-empty">{empty}</p>
      ) : (
        <>
          <div className="z-history-scroll">
            <table ref={ref} style={{ maxWidth: 110 + shown.length * 84 }}>
              <thead>
                <tr>
                  <td />
                  {shown.map((r, k) => (
                    <th key={from + k} scope="col" aria-label={r.label} title={r.label}>
                      {r.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {seats.map(({ seat }) => (
                  <tr key={seat}>
                    <th scope="row">{table.name(seat)}</th>
                    {shown.map((r, k) => {
                      const cell = r.cells?.[seat];
                      if (r.cells)
                        return (
                          <td
                            key={from + k}
                            data-cell
                            data-tone={cell?.tone}
                            aria-label={cell?.label ?? 'none'}
                          >
                            {cell?.show}
                          </td>
                        );
                      const v = r.votes?.[seat];
                      const on = !!r.team?.includes(seat);
                      const by = r.by === seat;
                      const words = [
                        by && legend[0],
                        on && legend[1],
                        v == null ? '' : v ? 'yes' : 'no',
                      ]
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <td
                          key={from + k}
                          data-team={on || undefined}
                          data-by={by || undefined}
                          aria-label={words || 'none'}
                        >
                          {v != null && <Mark yes={v} />}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{total}</th>
                  {shown.map((r, k) => {
                    const yes = r.votes?.filter((v) => v === true).length ?? 0;
                    const no = r.votes?.filter((v) => v === false).length ?? 0;
                    return (
                      <td
                        key={from + k}
                        data-tone={r.outcome?.tone}
                        data-failed={r.passed === false || undefined}
                        title={r.outcome?.text}
                      >
                        {r.outcome?.art != null ? (
                          <span role="img" aria-label={r.outcome.text}>
                            {art(r.outcome.art, 20)}
                          </span>
                        ) : r.votes ? (
                          `${yes}–${no}`
                        ) : (
                          '…'
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
          {keyed && (
            <p className="z-history-key" aria-hidden="true">
              {rounds.some((r) => r.by !== undefined) && (
                <span>
                  <i data-by /> {legend[0]}
                </span>
              )}
              {rounds.some((r) => r.team) && (
                <span>
                  <i data-team /> {legend[1]}
                </span>
              )}
              {votes && (
                <>
                  <span>
                    <Mark yes /> Yes
                  </span>
                  <span>
                    <Mark yes={false} /> No
                  </span>
                </>
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
