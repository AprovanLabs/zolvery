import type { CSSProperties, ReactNode } from 'react';
import {
  type Beat,
  Board,
  Button,
  CardTable,
  defineGame,
  Hand,
  type Seat,
  Status,
  seatColor,
  seatOrder,
  TableBar,
  useBeat,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { FACES, Icon, KIND_GLYPHS, some } from './art';
import { choose } from './bot';
import {
  act,
  apply,
  countOf,
  HAND,
  HOARD,
  hoards,
  hoardsIn,
  hoardWorth,
  idle,
  isRaid,
  KIND_NAMES,
  KIND_PLURALS,
  kindOf,
  looseIn,
  type Nest,
  type NestCard,
  type News,
  outcome,
  over,
  type Play,
  playsOf,
  ROUNDS,
  roundOf,
  SET,
  type View as Seen,
  score,
  see,
  start,
  TOP,
  turnOf,
  turnsLeft,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Nest Raiders',
  description: 'Gather shiny trinkets into hoards, build up your nest, and raid your rivals.',
  seats: [2, 4],
  setup: ({ seats, random }) => start(seats, random),
  turn: (s) => (over(s) ? [] : turnOf(s)),
  moves: {
    play(s, p: Play, { seat, random }) {
      act(s, seat, p, random);
    },
  },
  view: see,
  end: outcome,
  bot: (v, { seat, strength, random }) => ['play', choose(v, seat, strength, random)],
  boards: {
    wins: {
      title: 'Most wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      when: (_, f) => f.humans >= 2 && f.won,
      score: () => 1,
    },
  },
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pts = (n: number) => plural(n, 'point');
const copy = (nests: Nest[]) => nests.map((n) => ({ ...n, held: n.held.slice() }));
const after = (nests: Nest[], by: Seat, p: Play) => {
  const next = copy(nests);
  const news = apply(next, by, p);
  return { next, news };
};

type Table = ReturnType<typeof useTable>;
const lower = (s: string) => (s === 'Your' ? 'your' : s);

function tell(e: News, t: Table): string {
  const did = (plain: string, third: string) => t.say(e.by, plain, third);
  const whose = e.at === null ? '' : lower(t.whose(e.at));
  if (e.weave)
    return e.built ? `${did('build', 'builds')} 1 level.` : `${did('discard', 'discards')} a card.`;
  const k = kindOf(e.card);
  const done = e.hoard ? ' Hoard complete!' : '';
  if (k >= 0) return `${did('stash', 'stashes')} ${some(k, countOf(e.card))}.${done}`;
  if (e.card === 'twigs') return `${did('build', 'builds')} ${plural(e.built, 'level')}.`;
  if (e.card === 'thorns') return `${did('put', 'puts')} up thorns.`;
  if (e.blocked) return `${t.whose(e.at!)} thorns stop ${lower(t.whose(e.by))} raid.`;
  if (e.card === 'topple') return `${did('topple', 'topples')} a level of ${whose} nest.`;
  return `${did('snatch', 'snatches')} ${whose} ${KIND_NAMES[e.kind].toLowerCase()}.${done}`;
}

function label(p: Play, nests: Nest[], me: Seat, t: Table) {
  const k = kindOf(p.card);
  const { news } = after(nests, me, p);
  if (k >= 0)
    return news.hoard
      ? `Finish ${KIND_NAMES[k].toLowerCase()} hoard`
      : `Stash ${some(k, countOf(p.card))}`;
  if (p.card === 'twigs') return `Build ${plural(news.built, 'level')}`;
  if (p.card === 'thorns') return 'Put up thorns';
  if (news.blocked) return `Break ${t.whose(p.at!)} thorns`;
  if (p.card === 'topple') return `Topple ${t.name(p.at!)}`;
  return `Snatch ${t.whose(p.at!)} ${KIND_NAMES[p.kind!].toLowerCase()}`;
}

/** A place in a nest. It is a button only while the chosen card can land there. */
function Spot({
  said,
  onPick,
  lit,
  hit,
  className,
  children,
}: {
  said: string;
  onPick?: () => void;
  lit?: boolean;
  hit?: 'gain' | 'loss';
  className: string;
  children: ReactNode;
}) {
  const props = {
    className: `nr-spot ${className}`,
    'data-lit': lit || undefined,
    'data-hit': hit,
    'aria-label': said,
  };
  return onPick ? (
    <button type="button" onClick={onPick} {...props}>
      {children}
    </button>
  ) : (
    <div role="img" {...props}>
      {children}
    </div>
  );
}

function Pile({ kind, held, was }: { kind: number; held: number; was: number }) {
  const h = hoardsIn(held);
  const l = looseIn(held);
  // A hoard just finished in a preview still shows full.
  const full = h > hoardsIn(was);
  return (
    <>
      <span className="nr-pile-top">
        <Icon name={KIND_GLYPHS[kind]} />
        {h > 0 && (
          <b key={h} className="nr-hoards z-bump">
            {h > 2 ? `${h}★` : '★'.repeat(h)}
          </b>
        )}
      </span>
      <span className="nr-pips">
        {Array.from({ length: SET }, (_, i) => (
          <i
            key={i}
            data-on={full || i < l || undefined}
            data-new={(full || i < l) && h * SET + i >= was ? true : undefined}
          />
        ))}
      </span>
    </>
  );
}

function Levels({ height, was }: { height: number; was: number }) {
  return (
    <>
      <span className="nr-pile-top">
        <Icon name="nest" />
        <b key={height} className="nr-height z-bump">
          {height}
        </b>
      </span>
      <span className="nr-pips nr-steps">
        {Array.from({ length: TOP }, (_, i) => (
          <i
            key={i}
            data-on={i < height || undefined}
            data-new={(i < height && i >= was) || undefined}
          />
        ))}
      </span>
    </>
  );
}

export default function View({ state: v, me, result, move, seq }: ViewProps<typeof game>) {
  const table = useTable();
  const n = v.nests.length;
  const last = v.last;

  const beat = useBeat<Seen>(v, (was, now) => {
    const e = now.last;
    if (!e || now.turns <= was.turns) return null;
    const mine = e.by === me;
    const onMe = e.at !== null && e.at === me;
    const b: Beat = {
      by: e.by,
      at: e.at,
      text: tell(e, table),
      hold: !mine && (onMe || undefined),
      tone: onMe
        ? e.blocked
          ? 'good'
          : 'bad'
        : mine && e.blocked
          ? 'bad'
          : mine && e.hoard
            ? 'good'
            : undefined,
    };
    return b;
  });

  const live = table.active && me !== null && !beat.busy;
  const [pick, setPick] = useDraft<number | null>(null);
  const [aim, setAim] = useDraft<number | null>(null);
  const [error, setError] = useDraft('');
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(live && seq);

  const chosen: NestCard | null = live && pick !== null ? (v.hand[pick] ?? null) : null;
  const options = chosen && me !== null ? playsOf(v.nests, me, chosen) : [];
  const only = options.length === 1 ? options[0] : null;
  const aimed = aim !== null ? (options[aim] ?? null) : null;
  const shown = aimed ?? only;
  const preview = shown && me !== null ? after(v.nests, me, shown) : null;

  const go = (p: Play) => {
    if (live) send(() => move('play', p));
  };
  const select = (i: number | null) => {
    setPick(i);
    setAim(null);
    setError('');
  };
  const mine = me === null ? null : v.nests[me];
  const weave = () => chosen && go({ card: chosen, weave: true });

  useKeys(
    live
      ? (key, e) => {
          if (e.repeat) return;
          const i = Number(key) - 1;
          if (key.length === 1 && i >= 0 && i < v.hand.length) {
            select(i === pick ? null : i);
            // Enter then plays the card just chosen.
            document.querySelectorAll<HTMLElement>('.nr-hand button')[i]?.focus();
            return true;
          }
          if (key === 'Escape' && pick !== null) {
            select(null);
            return true;
          }
          if (key === 'Enter' && only) {
            go(only);
            return true;
          }
          if ((key === 'b' || key === 'B') && chosen) {
            weave();
            return true;
          }
        }
      : undefined,
  );

  const turn = over(v) || result ? null : turnOf(v);
  const order = seatOrder(n, table.bottom + 1);

  const spot = (seat: Seat, kind: number) => {
    if (!chosen || me === null) return {};
    let i = -1;
    if (isRaid(chosen))
      i = options.findIndex(
        (o) => o.at === seat && (chosen === 'topple' ? kind < 0 : o.kind === kind),
      );
    else if (seat === me && options.length && kindOf(chosen) === kind && chosen !== 'thorns') i = 0;
    if (i < 0) return {};
    const p = options[i];
    return {
      lit: true,
      onPick: () => go(p),
      hover: {
        onPointerEnter: () => setAim(i),
        onPointerLeave: () => setAim(null),
        onFocus: () => setAim(i),
        onBlur: () => setAim(null),
      },
      does: label(p, v.nests, me, table),
    };
  };

  const hitOn = (seat: Seat, kind: number): 'gain' | 'loss' | undefined => {
    if (!last || chosen || last.blocked) return undefined;
    const where =
      last.weave || last.card === 'twigs' || last.card === 'topple'
        ? -1
        : last.card === 'thorns'
          ? -2
          : last.kind;
    if (where !== kind) return undefined;
    if (last.at === seat) return 'loss';
    if (last.by === seat && (kind >= 0 || last.built)) return 'gain';
    return undefined;
  };

  const row = (seat: Seat) => {
    const real = v.nests[seat];
    const nest = preview ? preview.next[seat] : real;
    const pts0 = score(real);
    const pts1 = score(nest);
    const won = !!result && result.winners.includes(seat) && result.winners.length < n;
    const acting = beat.busy ? beat.by === seat : turn === seat;
    const cell = (kind: number, said: string, body: ReactNode, extra = '') => {
      const s = spot(seat, kind);
      const hit = hitOn(seat, kind);
      return (
        <div key={kind} className="nr-cell" {...s.hover}>
          <Spot
            className={`${extra}${hit ? (hit === 'loss' ? ' z-shake' : ' z-bump') : ''}`}
            said={s.does ? `${s.does}. ${said}` : said}
            onPick={s.onPick}
            lit={s.lit}
            hit={hit}
          >
            {body}
          </Spot>
        </div>
      );
    };
    const thornSpot = chosen === 'thorns' && seat === me && only;
    return (
      <li
        key={seat}
        className="nr-nest"
        aria-label={`${table.whose(seat)} nest`}
        aria-current={acting || undefined}
        data-mine={seat === me || undefined}
        data-won={won || undefined}
        data-raided={(beat.hits(seat) && !last?.blocked) || undefined}
        style={{ '--nr-seat': seatColor(seat) } as CSSProperties}
      >
        <div className="nr-head">
          <span className="nr-name">{table.name(seat)}</span>
          {won && <span className="nr-won">Won</span>}
          <span
            key={nest.thorns}
            className={`nr-thorns${nest.thorns ? ' z-bump' : ''}`}
            data-lit={thornSpot ? true : undefined}
            data-none={!nest.thorns || undefined}
            role="img"
            aria-label={nest.thorns ? `Guarded by ${plural(nest.thorns, 'thorn')}` : 'Unguarded'}
          >
            {Array.from({ length: nest.thorns }, (_, i) => (
              <Icon key={i} name="thorns" />
            ))}
            {nest.thorns > 0 && <span>Guarded</span>}
          </span>
          <span
            className="nr-worth"
            role="img"
            aria-label={`${plural(hoards(nest), 'hoard')}, each worth ${hoardWorth(nest)}`}
          >
            {hoards(nest) ? `${hoards(nest)}★ × ${hoardWorth(nest)}` : `★ = ${hoardWorth(nest)}`}
          </span>
          <b key={pts0} className="nr-score z-bump" data-preview={pts1 !== pts0 || undefined}>
            {pts1}
            <span className="z-hidden"> points</span>
          </b>
        </div>
        <div className="nr-cells">
          {[0, 1, 2].map((k) => {
            const h = hoardsIn(real.held[k]);
            const l = looseIn(real.held[k]);
            return cell(
              k,
              `${KIND_PLURALS[k]}: ${plural(h, 'hoard')}, ${l} loose`,
              <Pile kind={k} held={nest.held[k]} was={real.held[k]} />,
              h ? 'nr-full ' : nest.held[k] ? '' : 'nr-empty ',
            );
          })}
          {cell(
            -1,
            `Nest height ${real.height} of ${TOP}`,
            <Levels height={nest.height} was={real.height} />,
            'nr-levels ',
          )}
        </div>
      </li>
    );
  };

  const gainText = (p: Play) => {
    const { next, news } = after(v.nests, me!, p);
    const d = score(next[me!]) - score(mine!);
    if (news.blocked) return `${table.whose(p.at!)} thorns will stop this raid and break.`;
    const plus = d ? `+${pts(d)}` : '';
    if (p.card === 'thorns') return 'Stops the next raid on you. Worth 1 point if unused.';
    if (p.card === 'twigs')
      return `Each hoard becomes worth ${hoardWorth(next[me!])}.${plus && ` ${plus}.`}`;
    if (p.card === 'topple') {
      const lost = score(v.nests[p.at!]) - score(next[p.at!]);
      return `Take a level. ${plus ? `${plus}, ` : ''}${table.name(p.at!)} loses ${lost}.`;
    }
    const k = news.kind;
    if (news.hoard) return `Finishes a hoard, safe from raids. ${plus}.`;
    const need = SET - looseIn(next[me!].held[k]);
    return `${plus}. ${need} more for a ${KIND_NAMES[k].toLowerCase()} hoard.`;
  };

  const news = last ? tell(last, table) : '';
  let hint: string;
  let tone: 'good' | 'bad' | undefined;
  if (result) hint = result.forfeit !== undefined ? 'The match ended early.' : news;
  else if (!live)
    hint = beat.busy
      ? news
      : me === null
        ? `${news} ${table.waiting}`.trim()
        : news
          ? `${news} ${table.waiting}`
          : table.waiting;
  else if (chosen) {
    if (shown) hint = gainText(shown);
    else if (!options.length)
      hint = `${idle(chosen)}. ${mine!.height < TOP ? 'Build with it instead.' : 'Discard it.'}`;
    else if (options.every((o) => v.nests[o.at!].thorns))
      hint = 'Every target is guarded. A raid only breaks thorns.';
    else hint = chosen === 'snatch' ? 'Choose a trinket to snatch.' : 'Choose a nest to topple.';
  } else {
    const left = turnsLeft(v, me!);
    const ask = left === 1 ? 'Last turn. Choose a card.' : 'Your turn.';
    hint = news
      ? `${news} ${left === 1 ? 'Your last turn.' : 'Your turn.'}`
      : `${ask} Three alike make a hoard.`;
    if (last && last.at === me) tone = last.blocked ? 'good' : 'bad';
  }

  const capped = !!mine && mine.height >= TOP;

  return (
    <Board accent="sky" width={n > 2 ? 760 : 600} className={`nest-raiders nr-${n}`}>
      <TableBar>
        <span>{result ? 'Final nests' : `Round ${roundOf(v)} of ${ROUNDS}`}</span>
        <span className="nr-key">Each ★ = {HOARD} + height</span>
      </TableBar>
      <CardTable label="Nests" className="nr-table">
        <ul className="nr-nests z-grow">{order.map(row)}</ul>
      </CardTable>
      <Status
        className="nr-hint"
        error={!!error}
        tone={tone}
        turn={live && !tone && (!chosen || (!shown && options.length > 0)) ? me : null}
        beat={chosen ? undefined : beat}
      >
        {error || hint}
      </Status>
      {me !== null && !result && (
        <>
          <Hand
            className="nr-hand"
            cards={v.hand}
            faces={FACES}
            layout="row"
            slots={HAND - v.hand.length}
            onPlay={(_, i) => {
              if (!live) return;
              if (i === pick) {
                if (only) go(only);
                else select(null);
              } else select(i);
            }}
            playable={() => live}
            selected={(_, i) => live && i === pick}
          />
          <div className="nr-actions">
            <Button disabled={!chosen} onClick={weave}>
              {capped ? 'Discard' : 'Build +1'}
            </Button>
            <Button primary disabled={!only} onClick={() => only && go(only)}>
              {only
                ? label(only, v.nests, me!, table)
                : !live
                  ? 'Waiting…'
                  : !chosen
                    ? 'Choose a card'
                    : options.length
                      ? 'Choose a target'
                      : "Can't play"}
            </Button>
          </div>
        </>
      )}
    </Board>
  );
}
