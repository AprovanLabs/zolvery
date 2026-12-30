// Pieces for games of hidden roles: a coverable role, a table of players,
// statements, secret choices, reveals, and a record of votes.
import { type KeyboardEvent, type ReactNode, useContext, useRef, useState } from 'react';
import type { Seat } from '../api';
import type { Stance } from '../play/roles';
import { MatchContext, useMatch } from '../view/context';
import { Button, cx, vars } from './base';
import { Face } from './face';
import { Figure, type FigureName } from './figure';
import { Token } from './grid';
import { bump, cheer, flip, land, rise, useChange } from './motion';
import type { Tone } from './pieces';
import { useTable } from './table';

const art = (a: FigureName | ReactNode, size?: number) =>
  typeof a === 'string' && /^[a-z]+$/.test(a) ? <Figure name={a as FigureName} size={size} /> : a;

/** The number in "Bot 3", or the first letter of a name. */
const initial = (n: string) => /\d+$/.exec(n)?.[0].slice(-2) ?? [...n][0]?.toUpperCase();

export interface Cover {
  /** Whether private things may show. Always true once the match is over. */
  open: boolean;
  toggle(): void;
  show(): void;
}

/**
 * Whether this player's role and secrets are showing. Pass it to
 * `<RoleHeader cover>` and draw private marks only while `cover.open`.
 */
export function useCover(startOpen = true): Cover {
  const over = !!useContext(MatchContext)?.result;
  const [shown, set] = useState(startOpen);
  return { open: shown || over, toggle: () => set((s) => !s), show: () => set(true) };
}

/**
 * The top of a hidden-role game: the round, what just happened, and this
 * player's role on a card they can tap to cover. Leave `role` out for spectators.
 */
export function RoleHeader({
  title,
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
}: {
  title: ReactNode;
  /** The part of the round, such as "Vote". */
  step?: string;
  /** What everyone just learned. */
  news?: ReactNode;
  /** What only this player learned. Hidden while covered. */
  secret?: ReactNode;
  /** What this role wants. Hidden while covered. */
  goal?: ReactNode;
  /** The name of this player's role. */
  role?: string | null;
  art?: FigureName | ReactNode;
  tone?: Tone;
  color?: string;
  cover?: Cover;
  className?: string;
}) {
  const over = !!useContext(MatchContext)?.result;
  const open = cover?.open ?? true;
  const card = useRef<HTMLDivElement>(null);
  useChange(open, () => card.current && flip(card.current));
  return (
    <header className={cx('z-rolehead', className)}>
      <div className="z-rolehead-text">
        <h2>
          {title}
          {step && <small>{step}</small>}
        </h2>
        {news && <p>{news}</p>}
        {open && secret && <p className="z-rolehead-secret">{secret}</p>}
        {role && !over && (goal || !open) && (
          <p className="z-rolehead-goal">
            {open ? goal : 'Your role is hidden. Tap the card to see it.'}
          </p>
        )}
      </div>
      {role && (
        <div
          ref={card}
          className="z-rolecard"
          data-tone={open ? tone : undefined}
          style={vars({ '--z-role': open ? color : undefined })}
        >
          <Face
            faceDown={!open}
            label={
              !open
                ? 'Show your role'
                : over || !cover
                  ? `You are ${role}`
                  : `You are ${role}. Hide your role`
            }
            onClick={over || !cover ? undefined : cover.toggle}
          >
            {art(face, 36)}
            <span>{role}</span>
          </Face>
        </div>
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
  /** A quiet line, such as what they said. */
  note?: ReactNode;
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
 * Players `canPick` allows are buttons while `onPick` is given.
 */
export function Roster({
  seat,
  onPick,
  canPick,
  picked,
  dim,
  realNames,
  label = 'Players',
  className,
}: {
  seat: (seat: Seat) => RosterSeat;
  onPick?: (seat: Seat) => void;
  canPick?: (seat: Seat) => boolean;
  picked?: Seat | readonly Seat[] | null;
  /** Shades the table, as at night. */
  dim?: boolean;
  /** Shows this player's own name in place of "You". */
  realNames?: boolean;
  label?: string;
  className?: string;
}) {
  const { seats } = useMatch();
  const table = useTable();
  const ref = useRef<HTMLUListElement>(null);
  const all = seats.map((s) => seat(s.seat));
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
  useChange(votes, (was) =>
    each(changed(was, votes), (el, k) => land(el.querySelector('.z-votemark'), k * 50)),
  );
  const ids = key((r) => r.id);
  useChange(ids, (was) =>
    each(changed(was, ids), (el, k) => {
      const disc = el.querySelector('.z-token');
      if (disc) flip(disc, k * 60);
    }),
  );
  const now = key((r) => r.now || '');
  useChange(now, (was) => each(changed(was, now), (el) => bump(el, 0, 1.03)));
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
                <Token seat={i} color={r.color ?? (r.out ? 'light' : undefined)}>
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
                {realNames ? name : table.name(i)}
                {r.done && (
                  <span className="z-roster-done" role="img" aria-label={` ${r.done}`}>
                    ✓
                  </span>
                )}
              </b>
              {r.role && <span className="z-roster-role">{r.role}</span>}
              {r.note && <span className="z-roster-note">{r.note}</span>}
            </span>
            {r.mark && <span className="z-roster-mark">{r.mark}</span>}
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
          'data-team': r.team || undefined,
          'data-tone': r.tone,
          'data-role': r.id,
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
 * The table of a hidden-role game, with `side` for what players consult,
 * such as a `VoteHistory`. `side` sits beside the table on wide screens and
 * below it on narrow ones. Give the `Board` a `width` near 1000.
 */
export function Council({
  side,
  children,
  className,
}: {
  side?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('z-council', className)}>
      <div className="z-council-cols">
        <div>{children}</div>
        {side && <aside>{side}</aside>}
      </div>
    </div>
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
  const choose = (kind: Stance['kind']) =>
    onStance?.(stance?.kind === kind && stance.target === about ? null : { kind, target: about! });
  return (
    <div className="z-talk">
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
  useChange(id ?? '', () => {
    const list = ref.current?.querySelectorAll('.z-secret[data-up]') ?? [];
    list.forEach((el, k) => {
      rise(el, 0, 4);
      flip(el, 120 + k * 160);
    });
  });
  useChange(sealed, (was) => {
    if (sealed > was) land(ref.current?.querySelectorAll('.z-secret[data-down]')[sealed - 1]);
  });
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
 */
export function VoteHistory({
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
