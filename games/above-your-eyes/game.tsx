import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Board,
  Button,
  Choice,
  defineGame,
  Figure,
  type FigureName,
  Heading,
  Meter,
  Row,
  Scorecard,
  Tile,
  useKeepFocus,
  useKeys,
  useRoom,
  useSend,
  useTilt,
  type ViewProps,
} from 'zolvery';
import {
  bank,
  begin,
  deal,
  deckOf,
  FEWEST,
  finish,
  fix,
  homeOf,
  LENGTHS,
  leave,
  leftIn,
  MIX,
  MIXED,
  MOST_PLAYERS,
  MOST_ROUNDS,
  points,
  type Round,
  record,
  type State,
  score,
  totals,
  verdict,
} from './session';
import './style.css';

export const game = defineGame({
  name: 'Above Your Eyes',
  description:
    'Hold the screen to your forehead and guess the card while friends give clues. Thousands of cards in themed decks.',
  orientation: 'any',
  setup: (): State => begin(),
  moves: {
    deal(s, arg: { deck: string; seconds: number; players: number }, { random }) {
      deal(s, arg, random);
    },
    record(s, marks: string) {
      record(s, marks);
    },
    fix(s, i: number) {
      fix(s, i);
    },
    leave(s) {
      leave(s);
    },
    finish(s) {
      finish(s);
    },
  },
  end: (s) => (s.phase === 'over' ? { winners: [0], label: verdict(s) } : null),
  bot(s, { random }) {
    if (s.phase === 'play') {
      let marks = '';
      for (let i = 0; i < 8; i++) marks += random.next() < 0.7 ? '1' : '0';
      return ['record', marks];
    }
    if (s.rounds.length >= 2) return ['finish'];
    return ['deal', { deck: random.pick(bank().decks).id, seconds: 60, players: 1 }];
  },
});

const ICONS: Record<string, FigureName> = {
  mix: 'question',
  animals: 'cat',
  food: 'mushroom',
  treats: 'fruit',
  jobs: 'key',
  home: 'house',
  clothes: 'gem',
  sports: 'disc',
  games: 'pawn',
  act: 'face',
  sayings: 'bulb',
  movies: 'eye',
  cartoons: 'cloud',
  tv: 'square',
  characters: 'shield',
  stars: 'star',
  music: 'heart',
  songs: 'wave',
  history: 'crown',
  athletes: 'bolt',
  countries: 'flag',
  cities: 'tower',
  landmarks: 'mountain',
  outdoors: 'tree',
  vehicles: 'boat',
  myths: 'ghost',
  books: 'moon',
};

const COUNT = 3;
/** How long the answer to a card stays up. */
const FLASH = 650;
/** How long the end of a round shows before its answers. */
const LINGER = 1200;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const many = (n: number) => n.toLocaleString('en-US');

/** Text set as large as its box allows. */
function Big({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const word = el.firstElementChild as HTMLElement;
    const fit = () => {
      let low = 14;
      let high = Math.max(low, Math.min(160, el.clientHeight * 0.62, el.clientWidth * 0.3));
      for (let i = 0; i < 9; i++) {
        const mid = (low + high) / 2;
        word.style.fontSize = `${mid}px`;
        if (word.scrollWidth <= el.clientWidth && word.offsetHeight <= el.clientHeight) low = mid;
        else high = mid;
      }
      word.style.fontSize = `${Math.floor(low)}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    void document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, [text]);
  return (
    <div ref={box} className="a-fit">
      <b key={text} className="a-word z-rise">
        {text}
      </b>
    </div>
  );
}

/** One round, from the countdown to the end of time. */
function Play({
  cards,
  seconds,
  deck,
  tilt,
  onDone,
}: {
  cards: number[];
  seconds: number;
  deck: string;
  tilt: boolean;
  onDone: (marks: string) => Promise<boolean>;
}) {
  const room = useRoom();
  const [start] = useState(() => Date.now() + COUNT * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [marks, setMarks] = useState('');
  const [flash, setFlash] = useState<{ good: boolean; at: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const held = useRef({ marks: '', until: 0, sent: false });
  const done = useRef(onDone);
  done.current = onDone;

  const left = Math.max(0, Math.ceil((start + seconds * 1000 - now) / 1000));
  const count = Math.ceil((start - now) / 1000);
  const over = left === 0 || marks.length >= cards.length;

  const send = () => {
    held.current.sent = true;
    setFailed(false);
    void done.current(held.current.marks).then((ok) => {
      if (!ok) setFailed(true);
    });
  };
  const sendNow = useRef(send);
  sendNow.current = send;

  useEffect(() => {
    if (over) {
      const t = setTimeout(() => {
        if (!held.current.sent) sendNow.current();
      }, LINGER);
      return () => clearTimeout(t);
    }
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [over]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), FLASH);
    return () => clearTimeout(t);
  }, [flash]);

  const answer = (good: boolean) => {
    const h = held.current;
    const t = Date.now();
    if (t < start || t < h.until || t >= start + seconds * 1000 || h.sent) return;
    if (h.marks.length >= cards.length) return;
    h.marks += good ? '1' : '0';
    h.until = t + FLASH;
    setMarks(h.marks);
    setFlash({ good, at: t });
  };
  const { hold } = useTilt(tilt ? (g) => answer(g === 'down') : undefined);
  // A screen locked upright stays tall while the phone is held sideways.
  const [turned, setTurned] = useState<'left' | 'right' | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [across, setAcross] = useState(0);
  useEffect(() => {
    if (hold === 'straight' || !room.portrait) return setTurned(null);
    // Give a screen that turns by itself time to do so.
    const t = setTimeout(() => setTurned(hold), 700);
    return () => clearTimeout(t);
  }, [hold, room.portrait]);
  useLayoutEffect(() => {
    const el = frame.current!;
    const read = () => setAcross(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useKeys((k, e) => {
    const good = k === 'ArrowDown' || k === 'ArrowRight' || k === ' ';
    if (!good && k !== 'ArrowUp' && k !== 'ArrowLeft') return;
    if (!e.repeat) answer(good);
    return true;
  });

  const got = marks.split('1').length - 1;
  const height = room.landscape
    ? Math.max(200, room.height - 12)
    : Math.max(220, Math.min(640, room.height - 32));
  const wide = !!turned || room.landscape || (!room.portrait && height < 440);
  const live = count <= 0 && !over;
  const text = over
    ? left === 0
      ? "Time's up!"
      : 'All done!'
    : count > 0
      ? String(count)
      : flash
        ? flash.good
          ? 'Correct!'
          : 'Pass'
        : bank().cards[cards[marks.length]];
  const hint =
    deck === MIX
      ? homeOf(cards[Math.min(marks.length - (flash ? 1 : 0), cards.length - 1)]).name
      : deckOf(deck).hint;
  const tone = over
    ? 'over'
    : count > 0
      ? 'count'
      : flash
        ? flash.good
          ? 'good'
          : 'pass'
        : 'card';

  const note = (
    <p className="a-hint">
      {failed
        ? 'The round was not saved.'
        : over
          ? points(got)
          : count > 0
            ? 'Face the screen toward everyone else'
            : hint}
    </p>
  );

  return (
    <div ref={frame} className="a-stage" style={{ height }}>
      <div
        className="a-play"
        data-wide={wide || undefined}
        data-turned={turned ?? undefined}
        style={turned ? { width: height, height: across } : undefined}
      >
        <div className="a-card" data-tone={tone}>
          <div className="a-bar">
            <span className="a-time" role="timer">
              <Figure name="clock" />
              {clock(Math.min(left, seconds))}
            </span>
            {wide && note}
            <span className="a-got">
              <Figure name="check" label="Correct" />
              {got}
            </span>
          </div>
          <div className="a-meter">
            <Meter
              label="Seconds left"
              value={Math.min(left, seconds)}
              max={seconds}
              bar
              hideLabel
              tone={live && left <= 10 ? 'bad' : undefined}
            />
          </div>
          <div className="a-face" aria-live="polite">
            <Big text={text} />
          </div>
          {!wide && note}
        </div>
        {failed ? (
          <Button primary className="a-pass" onClick={send}>
            Try again
          </Button>
        ) : (
          <>
            <Button className="a-pass" disabled={!live} onClick={() => answer(false)}>
              {tilt && <span aria-hidden="true">↑</span>}Pass
            </Button>
            <Button primary className="a-yes" disabled={!live} onClick={() => answer(true)}>
              {tilt && <span aria-hidden="true">↓</span>}Correct
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function Standings({ s }: { s: State }) {
  if (s.players > 1) {
    const t = totals(s.rounds, s.players);
    const top = Math.max(...t);
    return (
      <Scorecard
        rows={t
          .map((v, i) => ({ v, i }))
          .sort((a, b) => b.v - a.v)
          .map(({ v, i }) => ({
            label: `Player ${i + 1}`,
            value: v,
            tone: v === top && top > 0 ? ('accent' as const) : undefined,
          }))}
      />
    );
  }
  return (
    <Scorecard
      rows={s.rounds.map((r, i) => ({
        label: `${i + 1}. ${deckOf(r.deck).name}`,
        value: score(r),
      }))}
    />
  );
}

function Recap({ r, onFix }: { r: Round; onFix: (i: number) => void }) {
  return (
    <Scorecard
      className="a-recap"
      rows={[
        ...r.cards.map((c, i) => {
          const good = r.marks[i] === '1';
          return {
            label: bank().cards[c],
            name: `${bank().cards[c]}: ${good ? 'correct' : 'passed'}`,
            value: good ? 'Correct' : 'Pass',
            tone: good ? ('good' as const) : undefined,
            onClick: () => onFix(i),
          };
        }),
        ...(r.open >= 0 ? [{ label: bank().cards[r.open], value: 'Out of time' }] : []),
      ]}
    />
  );
}

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const room = useRoom();
  const low = room.landscape || (!room.portrait && room.height < 480);
  const [picked, setPicked] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(s.seconds);
  const [players, setPlayers] = useState(s.players);
  // The move after which this view's round begins.
  const [going, setGoing] = useState<number | null>(null);
  const [tiltOn, setTiltOn] = useState(true);
  const [ending, setEnding] = useState(false);
  const tilt = useTilt(undefined);
  const left = useMemo(() => leftIn(s.rounds), [s.rounds]);
  const n = s.rounds.length;
  const turn = `Player ${(n % s.players) + 1}`;
  const deck = picked ?? (s.phase === 'play' ? s.deck : null);
  const last = s.rounds[n - 1];
  const more = n < MOST_ROUNDS;
  const screen = result
    ? 'over'
    : going !== null && seq > going && s.phase === 'play'
      ? 'play'
      : deck
        ? 'ready'
        : s.phase === 'recap'
          ? 'recap'
          : 'pick';
  useKeepFocus(myTurn && screen !== 'play' && `${screen}${seq}`);
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    top.current?.scrollIntoView({ block: 'nearest' });
  }, [screen]);

  const tilting = tilt.status === 'ready' && tiltOn;
  const who = n ? s.players : players;
  const kicker = who > 1 ? `Round ${n + 1} · Player ${(n % who) + 1}` : `Round ${n + 1}`;

  const start = () => {
    if (!deck) return;
    send(async () => {
      setGoing(seq);
      const o = await move('deal', { deck, seconds, players: who });
      if (!o.ok) setGoing(null);
      return o;
    });
  };
  const back = () => {
    setPicked(null);
    setEnding(false);
    if (s.phase !== 'pick') send(() => move('leave'));
  };
  const end = () => {
    if (!ending) return setEnding(true);
    setEnding(false);
    send(() => move('finish'));
  };
  const endButton = n > 0 && (
    <Button onClick={end} onBlur={() => setEnding(false)}>
      {ending ? 'Tap again to end' : 'End game'}
    </Button>
  );

  if (screen === 'play') {
    return (
      <Board
        accent="sky"
        width={room.landscape ? 1200 : 960}
        fill={false}
        className={room.landscape ? 'above a-full' : 'above'}
      >
        <div ref={top} className="a-top" />
        <Play
          cards={s.stack}
          seconds={s.seconds}
          deck={s.deck}
          tilt={tilting}
          onDone={async (marks) => {
            const o = await move('record', marks);
            if (o.ok) {
              setGoing(null);
              setPicked(null);
            }
            return o.ok;
          }}
        />
      </Board>
    );
  }

  if (screen === 'over') {
    return (
      <Board accent="sky" width={480} fill={false} className="above">
        <div ref={top} className="a-top" />
        <Heading key="over" kicker={`${n} ${n === 1 ? 'round' : 'rounds'} played`}>
          {s.players > 1 ? 'Final scores' : 'Your rounds'}
        </Heading>
        <Standings s={s} />
      </Board>
    );
  }

  if (screen === 'ready' && deck) {
    const d = deckOf(deck);
    return (
      <Board accent="sky" width={low ? 800 : 480} fill={false} className="above">
        <div ref={top} className="a-top" />
        <div className="a-setup" data-low={low || undefined}>
          <Heading key="ready" kicker={kicker} detail={`${d.hint}.`}>
            {d.name}
          </Heading>
          <div className="a-ready">
            <Figure name={ICONS[d.id] ?? 'question'} size={64} />
            <p>
              {tilting
                ? 'Hold your phone to your forehead. Tip it down when you get it and up to pass.'
                : 'Face the screen away from the guesser. Tap Correct or Pass after each card.'}
            </p>
            {tilt.status === 'ask' && <Button onClick={tilt.ask}>Use tilt controls</Button>}
            {tilt.status === 'ready' && (
              <Choice
                label="Controls"
                value={tiltOn ? 'tilt' : 'tap'}
                onChange={(v) => setTiltOn(v === 'tilt')}
                options={[
                  { value: 'tilt', label: 'Tilt and tap' },
                  { value: 'tap', label: 'Tap only' },
                ]}
              />
            )}
            {tilt.status === 'denied' && <small>Tilt is blocked in this browser.</small>}
            {tilt.status === 'none' && <small className="a-keys">Keys: → correct, ← pass</small>}
          </div>
          <div className="a-options">
            <span>Time</span>
            <Choice
              label="Round length"
              value={seconds}
              onChange={setSeconds}
              options={LENGTHS.map((v) => ({ value: v, label: `${v}s` }))}
            />
            {n === 0 && (
              <>
                <span>Keep score</span>
                <div className="a-step">
                  <Button
                    aria-label="Fewer players"
                    disabled={players <= 1}
                    onClick={() => setPlayers(players - 1)}
                  >
                    −
                  </Button>
                  <output aria-live="polite">{players === 1 ? 'Off' : `${players} players`}</output>
                  <Button
                    aria-label="More players"
                    disabled={players >= MOST_PLAYERS}
                    onClick={() => setPlayers(players + 1)}
                  >
                    +
                  </Button>
                </div>
              </>
            )}
          </div>
          <Row className="a-actions">
            <Button onClick={back}>Other deck</Button>
            <Button primary onClick={start}>
              Start round
            </Button>
          </Row>
        </div>
      </Board>
    );
  }

  if (screen === 'recap' && last) {
    const again = more && left[last.deck] >= FEWEST;
    return (
      <Board accent="sky" width={low ? 800 : 480} fill={false} className="above">
        <div ref={top} className="a-top" />
        <div className="a-after" data-low={low || undefined}>
          <div className="a-side">
            <Heading
              key="recap"
              kicker={`${s.players > 1 ? `Player ${((n - 1) % s.players) + 1}` : `Round ${n}`} · ${deckOf(last.deck).name}`}
              detail={
                last.cards.length ? 'Tap a card to fix a mistake.' : 'No cards were answered.'
              }
            >
              {score(last)} correct
            </Heading>
            {more && (
              <Row className="a-actions">
                <Button primary={!again} onClick={back}>
                  Other deck
                </Button>
                {again && (
                  <Button primary onClick={() => setPicked(last.deck)}>
                    {s.players > 1 ? `Next: ${turn}` : 'Next round'}
                  </Button>
                )}
              </Row>
            )}
          </div>
          <div className="a-list">
            <Recap r={last} onFix={(i) => send(() => move('fix', i))} />
            {n > 1 && (
              <>
                <h3 className="a-sub">{s.players > 1 ? 'Scores' : 'All rounds'}</h3>
                <Standings s={s} />
              </>
            )}
          </div>
          <Row className="a-actions a-end">{endButton}</Row>
        </div>
      </Board>
    );
  }

  const tile = (d: { id: string; name: string }) => {
    const k = left[d.id];
    const out = k < FEWEST;
    return (
      <Tile
        key={d.id}
        className={d.id === MIX ? 'a-deck a-mix' : 'a-deck'}
        figure={ICONS[d.id] ?? 'question'}
        tone={d.id === MIX ? 'accent' : undefined}
        caption={out ? 'Used up' : `${many(k)} ${n ? 'left' : 'cards'}`}
        disabled={out || !more}
        onClick={() => {
          setEnding(false);
          setPicked(d.id);
        }}
      >
        {d.name}
      </Tile>
    );
  };
  return (
    <Board accent="sky" width={low ? 960 : 760} fill={false} className="above">
      <div ref={top} className="a-top" />
      <Heading
        key="pick"
        kicker={kicker}
        detail={
          n
            ? 'Cards you have seen stay out for the rest of the game.'
            : 'One player guesses while everyone else gives clues.'
        }
      >
        Pick a deck
      </Heading>
      {n > 0 && <Row className="a-actions">{endButton}</Row>}
      <div className="a-decks" data-low={low || undefined}>
        {tile(MIXED)}
        {bank().decks.map(tile)}
      </div>
    </Board>
  );
}
