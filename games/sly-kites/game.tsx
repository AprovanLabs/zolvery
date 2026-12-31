import { type KeyboardEvent, useState } from 'react';
import {
  Board,
  Button,
  type CardFaces,
  Controls,
  Council,
  defineGame,
  GameRecord,
  Hand,
  Meter,
  Panel,
  Private,
  Reference,
  RoleHeader,
  Row,
  recordSetting,
  Tile,
  useCover,
  useDraft,
  useKeepFocus,
  useKeys,
  usePace,
  useRecord,
  useSend,
  useTable,
  type ViewProps,
} from 'zolvery';
import { Diamond, Emblem, Face } from './art';
import { choose } from './bot';
import {
  ACTS,
  type Act,
  type Answer,
  act,
  after,
  aimed,
  aloft,
  answer,
  BLOCKS,
  CUT_AT,
  copiesFor,
  DIVE,
  forced,
  GUST,
  isKite,
  judgeFor,
  KITES,
  type Kite,
  legal,
  lose,
  NAMES,
  type Play,
  problem,
  ROUNDS,
  type View as Seen,
  SNATCH,
  SOAR,
  START,
  setup,
  strikes,
  TOP,
  type Turn,
  turn,
  view,
} from './rules';
import './style.css';

export const game = defineGame({
  name: 'Sly Kites',
  description:
    'Bluff about the kites you fly, call out other liars, and be the last flyer in the sky.',
  seats: [3, 5],
  serverHosted: true,
  settings: { record: recordSetting('Show past claims during play') },
  setup: ({ seats, random }) => setup(seats, random),
  turn,
  moves: {
    act: (s, play: { act: Act; target?: number }, { random }) => act(s, play, random),
    answer: (s, a: Answer, { random }) => answer(s, a, random),
    lose: (s, kite: Kite, { random }) => lose(s, kite, random),
  },
  view,
  end: (s) => {
    if (!s.winners) return null;
    if (aloft(s).length === 1) return { winners: s.winners, label: 'Last kites in the sky' };
    return {
      winners: s.winners,
      label: s.winners.length > 1 ? 'Level at dusk' : 'Flying highest at dusk',
    };
  },
  bot: (v, { seat, strength, random }) => choose(v, seat, strength, random),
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

const LABEL: Record<Act, string> = { climb: 'Climb', cut: 'Cut', ...NAMES };
const BRIEF: Record<Act, string> = {
  climb: '+1 height',
  cut: 'Take down a kite',
  crane: `+${SOAR} height`,
  octopus: `Take ${SNATCH} height`,
  hawk: `−${DIVE}, take down`,
  turtle: '+1 and peek',
};
const ABOUT: Record<Act, string> = {
  climb: 'Climb 1. Anyone may.',
  cut: `From height ${CUT_AT}, bring down a kite of a rival below you and drop to 0. At ${TOP} you must cut, and may cut anyone.`,
  crane: `Climb ${SOAR}. The lookout answers.`,
  octopus: `Take up to ${SNATCH} height from a rival. An Octopus blocks it.`,
  hawk: `Drop ${DIVE} to bring down a rival's kite. A Turtle blocks it.`,
  turtle: "Climb 1 and peek at one of a rival's kites. Blocks the Hawk.",
};

const ASK: Partial<Record<Act, string>> = {
  cut: 'Whose string will you cut?',
  octopus: 'Whose height will the Octopus take?',
  hawk: 'Who will the Hawk strike?',
  turtle: 'Whose kites will the Turtle peek at?',
};

const FACES: CardFaces<Kite> = {
  draw: (k) => <Face of={k} name={NAMES[k]} />,
  name: (k) => `${NAMES[k]}: ${ABOUT[k]}`,
  back: 'Hidden kite',
  className: 'sk-card',
};

const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const an = (k: Kite) => `${k === 'octopus' ? 'an' : 'a'} ${NAMES[k]}`;

/** Who claimed the kite that was challenged. */
const holderOf = (r: Turn) => (r.block ? r.judge! : r.by);
const claimed = (r: Turn) => r.block ?? (r.act as Kite);

/** Where height `h` sits in the sky, as a percentage from the top. */
const yOf = (h: number) => 84 - h * 12;

function Column({
  height,
  kites,
  shown,
  aim,
  lit,
}: {
  height: number;
  kites: number;
  shown: Kite[];
  aim: number | null;
  lit: boolean;
}) {
  const xs = kites === 2 ? [25, 75] : [50];
  const at = (h: number) => ({ top: `${yOf(h)}%` });
  return (
    <span className="sk-col" aria-hidden="true" data-pair={kites === 2 || undefined}>
      <i className="sk-line" style={at(CUT_AT)} />
      {kites > 0 && (
        <>
          {aim !== null && aim !== height && (
            <span className="sk-fly sk-aim" style={at(aim)}>
              {xs.map((x) => (
                <Diamond key={x} />
              ))}
            </span>
          )}
          <span className="sk-fly" style={at(height)}>
            <svg
              className="sk-strings"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {xs.map((x) => (
                <path key={x} d={`M${x} 0L50 100`} vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
            {xs.map((x, i) =>
              shown[i] ? <Emblem key={x} of={shown[i]} /> : <Diamond key={x} lit={lit} />,
            )}
          </span>
        </>
      )}
    </span>
  );
}

function arrows(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  const all = [...e.currentTarget.querySelectorAll('button')];
  const next = all[all.indexOf(e.target as HTMLButtonElement) + by];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

export default function View({ state: v, me, result, move, myTurn }: ViewProps<typeof game>) {
  const table = useTable();
  const cover = useCover();
  const open = cover.open;
  const record = useRecord();
  const n = v.flyers.length;

  // Turns that arrive together play out one by one.
  const steps = v.log.map((r) => ({ seat: r.by }));
  if (v.now) steps.push({ seat: v.now.by });
  const pace = usePace(steps, v.salt, 1300);
  const late = pace.shown < steps.length;
  const busy = late || (pace.busy && !myTurn);
  const log = late ? v.log.slice(0, pace.shown) : v.log;
  const last: Turn | undefined = log[log.length - 1];
  const now = late ? null : v.now;
  const over = !!result && !busy;
  const acting = myTurn && !result && !busy && me !== null;

  const flyers = v.flyers.map((f, i) => {
    if (!late) return f;
    const lost = log.flatMap((r) => r.losses.filter((l) => l.seat === i).map((l) => l.kite));
    return {
      ...f,
      lost,
      kites: 2 - lost.length,
      height: last ? last.heights[i] : START,
      seen: [],
    };
  });
  const sky = { flyers, lookout: v.lookout };
  const gust = late ? (last?.gust ?? 0) : v.gust;
  const round = late ? (last?.round ?? 1) : v.round;
  const heights = flyers.map((f) => f.height);

  const key = `${v.log.length}:${v.phase}:${v.losing}:${v.now?.losses.length ?? 0}`;
  const [draft, setDraft] = useDraft<{ act: Act | null; target: number | null }>(
    { act: null, target: null },
    key,
  );
  const [giving, setGiving] = useDraft<Kite | null>(null, key);
  const [error, setError] = useDraft('', key);
  const send = useSend((o) => setError(o.ok ? '' : o.reason));
  useKeepFocus(acting && key);
  useKeys((k) => {
    if (k === 'Escape') {
      setDraft({ act: null, target: null });
      setGiving(null);
    }
  });

  const hand = me === null ? [] : (v.flyers[me].hand ?? []);
  const out = me !== null && flyers[me].kites === 0;
  const obj = (i: number) => (table.name(i) === 'You' ? 'you' : table.name(i));
  const whose = (i: number) => (table.name(i) === 'You' ? 'your' : table.whose(i));

  /** What a move does, after "to". */
  const intent = (r: Play) => {
    const t = r.target ?? r.by;
    const took = Math.min(SNATCH, heights[t]);
    if (r.act === 'crane') return `climb ${SOAR}`;
    if (r.act === 'octopus') return `take ${took} height from ${obj(t)}`;
    if (r.act === 'hawk') return `bring down ${whose(t)} kite`;
    if (r.act === 'cut') return `cut ${whose(t)} string`;
    if (r.act === 'turtle') return `climb 1 and peek at ${whose(t)} kites`;
    return 'climb 1';
  };

  const duel = (r: Turn) => {
    const c = r.caller!;
    const h = holderOf(r);
    const k = claimed(r);
    const w = r.proved ? h : c;
    const told = r.proved
      ? `${obj(h)} had ${an(k)}`
      : `${obj(h)} ${table.name(h) === 'You' ? 'were' : 'was'} bluffing`;
    return `${table.say(c, 'challenged', 'challenged')} ${whose(h)} ${NAMES[k]}: ${told}.${
      r.won ? ` ${table.say(w, 'rode', 'rode')} the gust up ${r.won}.` : ''
    }`;
  };
  const losses = (r: Turn) =>
    r.losses.map((l) => `${table.say(l.seat, 'lost', 'lost')} ${an(l.kite)}.`).join(' ');
  const tell = (r: Turn) => {
    const parts: string[] = [];
    const t = r.target ?? r.by;
    if (r.caller !== null) parts.push(duel(r));
    else if (r.block)
      parts.push(
        `${table.say(r.judge!, 'blocked', 'blocked')} ${whose(r.by)} ${LABEL[r.act]} with ${an(r.block)}.`,
      );
    if (r.done) {
      const did = (verb: string) => table.say(r.by, verb, verb);
      const what = {
        climb: `${did('climbed')} 1.`,
        cut: `${did('cut')} ${whose(t)} string.`,
        crane: `${did('claimed')} a Crane and climbed ${SOAR}.`,
        octopus: `${did('claimed')} an Octopus and took height from ${obj(t)}.`,
        hawk: `${did('sent')} a Hawk at ${obj(t)}.`,
        turtle: `${did('claimed')} a Turtle and peeked at ${whose(t)} kites.`,
      }[r.act];
      if (r.caller === null) parts.push(what);
      else if (!strikes(r.act))
        parts.push(
          r.act === 'crane'
            ? `${did('climbed')} ${SOAR}.`
            : r.act === 'octopus'
              ? `${did('took')} height from ${obj(t)}.`
              : `${did('peeked')} at ${whose(t)} kites.`,
        );
    }
    if (r.losses.length) parts.push(losses(r));
    return parts.join(' ');
  };

  // Choosing a move.
  const choosing = acting && v.phase === 'act';
  const must = choosing && forced(v, me!);
  const chosen: Act | null = choosing ? (must ? 'cut' : draft.act) : null;
  const moves = choosing ? legal(v, me!) : [];
  const can = (a: Act) => moves.some((p) => p.act === a);
  const aiming = chosen !== null && aimed(chosen);
  const target = aiming ? draft.target : null;
  const ready = chosen !== null && (!aiming || target !== null);
  const play: Play | null = ready ? { by: me!, act: chosen!, target } : null;
  const preview = play ? after(heights, play) : null;
  const answering = acting && (v.phase === 'answer' || v.phase === 'block');
  const losing = acting && v.phase === 'lose';
  const covered = acting && !open;

  let news = last ? tell(last) : 'Be the last flyer with a kite in the sky.';
  let prompt = '';
  if (over) {
    if (!v.winners) news = 'The game ended early.';
    else if (aloft(v).length > 1)
      news = `Dusk fell after ${ROUNDS} rounds. The most kites, then the most height, wins.`;
  } else if (late) {
    prompt = news;
    news = '';
  } else if (now) {
    const k = now.act as Kite;
    const claim = `${table.say(now.by, 'claim', 'claims')} ${an(k)} to ${intent(now)}.`;
    const block = now.block
      ? `${table.say(now.judge!, 'block', 'blocks')} with ${an(now.block)}.`
      : '';
    if (v.phase === 'lose') {
      const why =
        now.caller !== null
          ? duel(now)
          : now.act === 'cut'
            ? `${table.say(now.by, 'cut', 'cut')} ${whose(now.target!)} string.`
            : `${table.say(now.by, 'sent', 'sent')} a Hawk at ${obj(now.target!)}.`;
      news = [why, losses(now)].filter(Boolean).join(' ');
      prompt = losing
        ? 'Choose a kite to give up.'
        : `${table.name(v.losing!)} is choosing a kite to give up…`;
    } else if (v.phase === 'block') {
      news = claim;
      prompt = answering
        ? `${block} Allow it or challenge?`
        : `${block} ${table.name(now.by)} is deciding…`;
    } else {
      prompt = answering ? `${claim} Do you believe it?` : claim;
      if (!answering) news = `${table.name(now.judge!)} is deciding…`;
    }
  } else if (choosing) {
    if (must && target === null) prompt = 'You are at the top of the sky. Choose a rival to cut.';
    else if (!chosen) prompt = 'Choose a move. You may claim any kite.';
    else if (!play) prompt = ASK[chosen] ?? '';
    else if (!isKite(play.act))
      prompt =
        play.act === 'cut'
          ? `Cut ${whose(target!)} string and drop to 0?`
          : 'Climb 1? Nobody can stop it.';
    else
      prompt = `Claim ${an(play.act)} to ${intent(play)}? ${table.name(judgeFor(v, me!, target))} answers.`;
  } else prompt = `${out ? 'You are out. ' : ''}${table.name(v.turn)} is choosing a move…`;
  if (covered) prompt = 'Show your kites to make your move.';

  // What only this player knows about the moment.
  let secret = 'Be the last flyer in the sky. You may claim any kite, even one you don’t hold.';
  if (me !== null && !late) {
    if (losing) secret = giving ? `${ABOUT[giving]}` : 'Everyone will see the kite you give up.';
    else if (chosen && isKite(chosen))
      secret = hand.includes(chosen)
        ? `You hold ${an(chosen)}. A challenger will lose a kite.`
        : `This is a bluff. If challenged, you lose a kite.`;
    else if (now && now.caller === null && v.phase !== 'lose') {
      const k = claimed(now);
      const h = holderOf(now);
      if (h === me)
        secret = hand.includes(k)
          ? `You really hold ${an(k)}.`
          : `You are bluffing about the ${NAMES[k]}.`;
      else if (answering) {
        const known = flyers.reduce(
          (c, f) => c + [...f.lost, ...f.seen].filter((x) => x === k).length,
          hand.filter((x) => x === k).length,
        );
        const total = copiesFor(n);
        secret =
          known >= total
            ? `You can see all ${total} ${NAMES[k]} kites. This is a bluff.`
            : known
              ? `You can see ${known} of the ${total} ${NAMES[k]} kites.`
              : `None of the ${total} ${NAMES[k]} kites is in sight.`;
      }
    } else if (now && now.caller !== null && now.proved && holderOf(now) === me)
      secret = `You swapped your ${NAMES[claimed(now)]} for a fresh kite.`;
    else if (!now && last && last.done) {
      if (last.act === 'turtle' && last.by === me && flyers[last.target!].seen.length)
        secret = `${table.say(last.target!, 'have', 'has')} ${list(flyers[last.target!].seen.map(an))}.`;
      else if (last.caller !== null && last.proved && holderOf(last) === me)
        secret = `You swapped your ${NAMES[claimed(last)]} for a fresh kite.`;
    }
  }

  const shownTurn = now ?? (late ? last : undefined);
  const lookout = choosing && chosen === 'crane' ? judgeFor(v, me!, null) : null;
  const markOf = (i: number) => {
    if (over) return result!.winners.includes(i) ? 'Won' : '';
    if (lookout === i) return 'Answers';
    if (!shownTurn) return '';
    if (shownTurn.by === i) return LABEL[shownTurn.act];
    if (shownTurn.judge === i && shownTurn.block) return NAMES[shownTurn.block];
    if (shownTurn.target === i) return 'Target';
    if (shownTurn.judge === i) return 'Answers';
    return '';
  };
  const mover = late
    ? last?.by
    : v.phase === 'answer'
      ? v.now!.judge
      : v.phase === 'lose'
        ? v.losing
        : v.turn;

  const skyBoard = (
    <Panel
      className="sk-sky"
      title={over ? 'The sky' : gust ? `Gust: next challenge winner climbs ${gust}` : 'Gust: calm'}
      aside={!over && <Meter label="Gust" value={gust} max={GUST} hideLabel />}
    >
      <div className="sk-field" data-many={n > 4 || undefined}>
        <div className="sk-scale" aria-hidden="true">
          {Array.from({ length: TOP + 1 }, (_, h) => (
            <span key={h} style={{ top: `${yOf(h)}%` }} data-cut={h >= CUT_AT || undefined}>
              {h}
            </span>
          ))}
        </div>
        <ul className="sk-flyers" aria-label="Players" onKeyDown={arrows}>
          {flyers.map((f, i) => {
            const pickable = aiming && !covered && !problem(sky, me!, chosen!, i);
            const mark = markOf(i);
            const seen = open && !over ? f.seen : [];
            const shown = over ? (f.hand ?? []) : seen;
            const words = [
              table.name(i),
              f.kites
                ? `height ${f.height}, ${f.kites} ${f.kites === 1 ? 'kite' : 'kites'}`
                : 'out',
              over && f.hand?.length ? `holds ${list(f.hand.map((k) => NAMES[k]))}` : '',
              seen.length ? `only you know they hold ${list(seen.map((k) => NAMES[k]))}` : '',
              f.lost.length ? `lost ${list(f.lost.map((k) => NAMES[k]))}` : '',
              mark,
            ]
              .filter(Boolean)
              .join(', ');
            const body = (
              <>
                <span className="sk-top">
                  {mark && (
                    <span className="sk-mark" key={mark}>
                      {mark}
                    </span>
                  )}
                </span>
                <span className="sk-air">
                  <Column
                    height={f.height}
                    kites={f.kites}
                    shown={shown}
                    aim={preview && f.kites ? preview[i] : null}
                    lit={i === me}
                  />
                </span>
                <span className="sk-who">
                  <b>{table.name(i)}</b>
                  <span className="sk-height">
                    {f.kites ? (
                      <span key={f.height} className="z-bump">
                        {f.height}
                      </span>
                    ) : (
                      'Out'
                    )}
                  </span>
                  {shown.length > 0 && (
                    <span className="sk-note" data-secret={!over || undefined}>
                      {shown.map((k) => NAMES[k]).join(', ')}
                    </span>
                  )}
                  {f.lost.length > 0 && (
                    <span className="sk-note">
                      Lost <s>{f.lost.map((k) => NAMES[k]).join(', ')}</s>
                    </span>
                  )}
                </span>
              </>
            );
            const props = {
              className: 'sk-flyer',
              'aria-label': words,
              'data-now': (!over && mover === i) || undefined,
              'data-out': !f.kites || undefined,
              'data-won': (over && result!.winners.includes(i)) || undefined,
            };
            return (
              <li key={i}>
                {pickable ? (
                  <button
                    type="button"
                    {...props}
                    aria-pressed={target === i}
                    onClick={() => setDraft({ act: chosen, target: target === i ? null : i })}
                  >
                    {body}
                  </button>
                ) : (
                  <div role="img" {...props}>
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {!over && <p className="sk-key">From the dashed line up, you can cut a lower rival</p>}
    </Panel>
  );

  const mine = me !== null && !over && hand.length > 0 && (
    <Private
      key="hand"
      className="sk-mine"
      label={open ? 'Only you see your kites' : 'Your kites are hidden'}
      aside={
        <button
          type="button"
          onClick={cover.toggle}
          aria-label={open ? 'Hide your kites' : 'Show your kites'}
        >
          {open ? 'Hide' : 'Show'}
        </button>
      }
    >
      <div className="sk-hand">
        <Hand
          cards={hand.map((k) => (open ? k : null))}
          faces={FACES}
          layout="row"
          label="Your kites"
          onPlay={losing && open ? (k) => setGiving(giving === k ? null : k) : undefined}
          selected={losing && open ? (k) => giving === k : undefined}
        />
        {open && <p className="sk-secret">{secret}</p>}
      </div>
    </Private>
  );

  const reply = (a: Answer) => send(() => move('answer', a));
  let answers = null;
  if (answering && now && !covered) {
    const k = now.act as Kite;
    const two = hand.length > 1;
    const risk = k === 'hawk' && two ? 'Risk 2 kites' : 'Risk 1 kite';
    const prize = gust ? ` to win +${gust}` : '';
    const b = now.block ? undefined : BLOCKS[k];
    const allow = now.block
      ? k === 'hawk'
        ? `You still drop ${DIVE}`
        : 'Nothing happens'
      : k === 'hawk'
        ? 'Lose 1 kite'
        : k === 'octopus'
          ? `Give up ${Math.min(SNATCH, heights[me!])} height`
          : k === 'turtle'
            ? 'They peek at you'
            : `They climb ${SOAR}`;
    answers = (
      <Row columns={b ? 3 : 2} className="sk-answers">
        <Tile caption={allow} onClick={() => reply('allow')}>
          Allow
        </Tile>
        <Tile caption={`${risk}${prize}`} onClick={() => reply('challenge')}>
          Challenge
        </Tile>
        {b && (
          <Tile
            caption={hand.includes(b) ? 'You hold it' : `Bluff, ${risk.toLowerCase()}`}
            onClick={() => reply('block')}
          >
            <Emblem of={b} />
            Block with {NAMES[b]}
          </Tile>
        )}
      </Row>
    );
  }

  const why = (a: Act) => {
    if (a === 'cut') return heights[me!] < CUT_AT ? `Needs height ${CUT_AT}` : 'No rival below';
    if (a === 'hawk') return `Needs height ${DIVE}`;
    return 'Nothing to take';
  };
  const go = () =>
    play &&
    send(() => move('act', target === null ? { act: play.act } : { act: play.act, target }));
  const goLabel = !chosen
    ? 'Choose a move'
    : !play
      ? 'Choose a rival'
      : chosen === 'climb'
        ? 'Climb 1'
        : chosen === 'cut'
          ? `Cut ${whose(target!)} string`
          : `Claim ${NAMES[chosen]}`;

  const controls = (
    <Controls key="controls">
      {late && <Button onClick={pace.skip}>Skip ahead</Button>}
      {covered && (
        <Button primary onClick={cover.show}>
          Show my kites
        </Button>
      )}
      {choosing && !covered && (
        <>
          {!must && (
            <Row columns={3} className="sk-moves">
              {ACTS.map((a) => {
                const held = isKite(a) && hand.includes(a);
                return (
                  <Tile
                    key={a}
                    className={held ? 'sk-held' : undefined}
                    disabled={!can(a)}
                    selected={chosen === a}
                    label={`${LABEL[a]}, ${can(a) ? BRIEF[a] : why(a)}${held ? ', you hold it' : ''}`}
                    caption={can(a) ? BRIEF[a] : why(a)}
                    onClick={() => setDraft({ act: chosen === a ? null : a, target: null })}
                  >
                    <Emblem of={a} />
                    {LABEL[a]}
                  </Tile>
                );
              })}
            </Row>
          )}
          <Button primary disabled={!play} onClick={go}>
            {goLabel}
          </Button>
        </>
      )}
      {answers}
      {losing && !covered && (
        <Button
          primary
          disabled={!giving}
          onClick={() => giving && send(() => move('lose', giving))}
        >
          {giving ? `Give up ${NAMES[giving]}` : 'Choose a kite'}
        </Button>
      )}
    </Controls>
  );

  const title = !over
    ? `Round ${round} of ${ROUNDS}`
    : !v.winners
      ? 'Game over'
      : v.winners.length > 1
        ? 'A draw'
        : me === null
          ? `${table.name(v.winners[0])} wins`
          : v.winners[0] === me
            ? 'You win'
            : 'You lose';

  const showing = record && !(result && busy);
  const bluffs = (r: Turn) => {
    // Lies a challenge caught are already told.
    const out: string[] = [];
    const known = (who: number, called: boolean) => !called && (over || (open && who === me));
    if (r.lie && known(r.by, r.caller !== null && !r.block))
      out.push(`${table.say(r.by, 'were', 'was')} bluffing`);
    if (r.blockLie && known(r.judge!, r.caller !== null))
      out.push(`${table.say(r.judge!, 'were', 'was')} bluffing the block`);
    return out;
  };

  return (
    <Board className="sly-kites" accent="clay" width={showing ? 1040 : 680}>
      <Council
        head={
          <RoleHeader
            title={title}
            prompt={prompt}
            error={error || null}
            active={acting}
            held={busy}
            news={news}
          />
        }
        side={
          showing && (
            <GameRecord>
              <Past turns={log.map((r) => ({ r, text: tell(r), bluffs: bluffs(r) }))} />
            </GameRecord>
          )
        }
      >
        {skyBoard}
        {losing ? [mine, controls] : [controls, mine]}
        {!over && <Guide v={v} />}
      </Council>
    </Board>
  );
}

/** Past turns, newest first. */
function Past({ turns }: { turns: { r: Turn; text: string; bluffs: string[] }[] }) {
  const [all, setAll] = useState(false);
  const shown = turns.map((t, i) => ({ ...t, i })).reverse();
  return (
    <Panel
      title="Claims and challenges"
      className="sk-past"
      aside={
        turns.length > 8 && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${turns.length}`}
          </button>
        )
      }
    >
      {turns.length ? (
        <ol aria-label="Claims and challenges">
          {(all ? shown : shown.slice(0, 8)).map(({ r, text, bluffs, i }) => (
            <li key={i}>
              <Emblem of={r.act} />
              <p>
                {text}
                {bluffs.map((b) => (
                  <b key={b}>{b}</b>
                ))}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="z-muted">Every claim and challenge will show here.</p>
      )}
    </Panel>
  );
}

function Guide({ v }: { v: Seen }) {
  return (
    <Reference title={`Kites and moves · ${copiesFor(v.flyers.length)} of each kite`}>
      <ul className="sk-guide">
        {[...KITES, 'climb', 'cut'].map((a) => (
          <li key={a}>
            <Emblem of={a as Act} />
            <p>
              <b>{LABEL[a as Act]}</b> {ABOUT[a as Act]}
            </p>
          </li>
        ))}
      </ul>
      <p className="sk-more">
        One rival answers each claim. Whoever is wrong in a challenge loses a kite. Each claim
        nobody challenges adds 1 to the gust, up to {GUST}, and the winner of the next challenge
        climbs by that much.
      </p>
    </Reference>
  );
}
