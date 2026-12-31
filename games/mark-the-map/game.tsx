import { useEffect, useRef, useState } from 'react';
import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  Heading,
  isLatLon,
  type LatLon,
  type MapChart,
  type MapPin,
  RegionMap,
  Row,
  refuse,
  Stat,
  Stats,
  Tile,
  useData,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
  withCommas,
} from 'zolvery';
import {
  DAYS,
  FULL,
  PER_FILE,
  type Place,
  promptOf,
  REGIONS,
  ROUNDS,
  readPlaces,
  score,
} from './places';
import './style.css';

interface Done {
  guess: LatLon;
  km: number;
  points: number;
}

interface State {
  places: Place[];
  at: number;
  done: Done[];
}

interface Seen {
  at: number;
  region: string;
  prompt: string;
  /** The map after this one, so the view can load it early. */
  next: string | null;
  done: (Done & { place: Place })[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);
const fine = (v: number) => Math.round(v * 1000) / 1000;

export const game = defineGame({
  name: 'Mark the Map',
  description: 'Tap where each place is on the map and score more the closer you land.',
  settings: {
    region: {
      type: 'choice',
      label: 'Region',
      options: [
        { value: 'mixed', label: 'Mixed' },
        ...Object.keys(REGIONS).map((value) => ({ value, label: REGIONS[value].name })),
      ],
      default: 'mixed',
    },
  },
  daily: { optional: true, attempts: 1, distinct: DAYS },
  data: ({ daily, day, settings, keys, random }) => {
    if (daily) return `days/${Math.floor((dayNumber(day) % DAYS) / PER_FILE)}`;
    const only = `regions/${settings.region}`;
    if (keys.includes(only)) return only;
    return random.shuffle(keys.filter((k) => k.startsWith('days/'))).slice(0, 2);
  },
  setup: ({ content, random, daily, day }): State => {
    return { places: readPlaces(content, random, daily, dayNumber(day) % DAYS), at: 0, done: [] };
  },
  moves: {
    mark(s, at: LatLon) {
      if (s.done.length > s.at) refuse('You already marked this one');
      if (!isLatLon(at)) refuse('Choose a place on the map');
      const guess = { lat: fine(at.lat), lon: fine(at.lon) };
      s.done.push({ guess, ...score(s.places[s.at], guess) });
    },
    next(s) {
      if (s.done.length <= s.at) refuse('Mark this place first');
      if (s.at >= ROUNDS - 1) refuse('That was the last place');
      s.at++;
    },
  },
  view(s): Seen {
    const p = s.places[s.at];
    return {
      at: s.at,
      region: p.region,
      prompt: promptOf(p),
      next: s.places[s.at + 1]?.region ?? null,
      done: s.done.map((d, k) => ({ ...d, place: s.places[k] })),
    };
  },
  end: (s) =>
    s.done.length >= ROUNDS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.done.length > v.at) return ['next'];
    // The bot knows roughly where things are.
    const p = [content]
      .flat(3)
      .find((q: Place) => q?.region === v.region && promptOf(q) === v.prompt);
    if (!p) return ['mark', { lat: 0, lon: 0 }];
    const off = REGIONS[v.region].span / 4000;
    return [
      'mark',
      { lat: p.lat + (random.next() - 0.5) * off, lon: p.lon + (random.next() - 0.5) * off },
    ];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score: (s) => total(s.done),
    },
  },
});

function verdict(d: Done) {
  const far = `${withCommas(d.km)} km away.`;
  if (d.points === FULL) return `Spot on! ${d.km} km away. +${d.points}`;
  if (d.points >= 80) return `So close! ${far} +${d.points}`;
  if (d.points >= 50) return `Not bad. ${far} +${d.points}`;
  return `${far} +${d.points}`;
}

const SIZE: [number, number] = [600, 500];

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const [guess, setGuess] = useDraft<LatLon | null>(null);
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const place = done?.place;
  const region = place?.region ?? s.region;
  const prompt = place ? promptOf(place) : s.prompt;
  const chart = useData<MapChart>(`maps/${region}`);
  useData(done && !result && s.next ? `maps/${s.next}` : null);
  const marking = live && !done;

  const mark = () => {
    if (marking && guess) send(() => move('mark', guess));
  };
  const next = () => send(() => move('next'));
  useKeepFocus(live && seq);
  const box = useRef<HTMLDivElement>(null);
  const keyed = useRef(false);
  useEffect(() => {
    if (marking && chart && keyed.current)
      box.current?.querySelector<SVGElement>('svg[tabindex]')?.focus({ preventScroll: true });
  }, [marking, chart]);
  useKeys(
    live
      ? (k) => {
          keyed.current = true;
          if (k === 'Enter' && (!marking || guess)) {
            if (marking) mark();
            else next();
            return true;
          }
          // An arrow from anywhere on the page starts moving the pin.
          if (marking && k.startsWith('Arrow')) {
            const map = box.current?.querySelector<SVGElement>('svg[tabindex]');
            if (!map) return;
            map.focus({ preventScroll: true });
            map.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            return true;
          }
        }
      : undefined,
  );

  const pins: MapPin[] = done
    ? [
        { ...done.guess, shape: 'pin', tone: 'accent', kind: 'guess' },
        { ...done.place, shape: 'bullseye', tone: 'good', size: 13, kind: 'answer' },
      ]
    : guess
      ? [{ ...guess, shape: 'pin', tone: 'hold', kind: 'guess' }]
      : [];
  const name = REGIONS[region].name;
  const title = place ? place.name : prompt;
  const note = place?.clue ? place.where : place?.fact;
  const label = done
    ? `Map of ${name}. ${done.place.name} is ${done.km} kilometers from your mark.`
    : `Map of ${name}. Use the arrow keys to move your pin and Enter to mark it.`;

  return (
    <Board accent="sea" width={560} className="markmap">
      <Stats>
        <Stat label="Place" value={`${shown + 1}/${ROUNDS}`} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <Heading
        kicker={place ? (place.clue ? place.clue : (place.where ?? name)) : name}
        className={title.length > 34 ? 'm-ask m-long' : 'm-ask'}
      >
        {title}
      </Heading>
      <div
        className="m-map"
        ref={box}
        onPointerDown={() => {
          keyed.current = false;
        }}
      >
        <RegionMap
          scene={shown}
          chart={chart}
          size={SIZE}
          label={label}
          zoom={5}
          pins={pins}
          lines={done ? [{ path: [done.guess, done.place], dashed: true }] : []}
          frame={done ? [done.guess, done.place] : undefined}
          cursor={guess}
          onPick={marking ? (at) => setGuess({ lat: fine(at.lat), lon: fine(at.lon) }) : undefined}
        />
      </div>
      <div className="m-below">
        {note && (
          <p key={shown} className="m-fact z-rise">
            {note}
          </p>
        )}
        <Controls
          status={
            done
              ? verdict(done)
              : !live
                ? ''
                : guess
                  ? 'Tap again to move your pin.'
                  : 'Tap the map where you think this is.'
          }
          tone={done && done.points >= 80 ? 'good' : undefined}
        >
          {marking && (
            <Button primary disabled={!guess} onClick={mark}>
              Mark here
            </Button>
          )}
          {live && done && (
            <Button primary onClick={next}>
              Next place
            </Button>
          )}
        </Controls>
      </div>
      {result && s.done.length > 1 && (
        <Row columns={ROUNDS} className="m-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={d.place.name}
              label={`${d.place.name}, ${d.points} points`}
              selected={k === shown}
              tone={k === shown ? 'accent' : undefined}
              onClick={() => setBack(k)}
            >
              {d.points}
            </Tile>
          ))}
        </Row>
      )}
    </Board>
  );
}
