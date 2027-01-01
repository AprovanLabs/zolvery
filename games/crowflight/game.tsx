import { useState } from 'react';
import {
  Board,
  Button,
  Controls,
  defineGame,
  withCommas as grouped,
  Heading,
  distanceKm as km,
  type Random,
  Row,
  refuse,
  Stat,
  Stats,
  Steady,
  Tile,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import cities from './cities.txt';
import { type Pin, TripMap } from './map';
import {
  type Atlas,
  atlas,
  best,
  type City,
  length,
  makeTrips,
  OFFERED,
  points,
  REGIONS,
  readTrips,
  STOPS,
  TRIPS,
  type Trip,
} from './trip';
import './style.css';

let known: Atlas | null = null;
const world = () => (known ??= atlas(cities));
const deal = (random: Random, only?: string) => makeTrips(world(), random, only);

interface Done {
  stops: number[];
  km: number;
  best: number[];
  top: number;
  points: number;
}

interface State {
  trips: Trip[];
  at: number;
  stops: number[];
  done: Done[];
}

interface Seen {
  at: number;
  region: string;
  from: City;
  to: City;
  /** Offered cities. Their places stay hidden until visited or the trip ends. */
  offer: { name: string; city: City | null }[];
  stops: number[];
  km: number;
  done: (Done & { trip: Trip })[];
}

const total = (done: Done[]) => done.reduce((n, d) => n + d.points, 0);

export const game = defineGame({
  name: 'Crowflight',
  description: 'Pick three stops from memory to make the shortest trip across the map.',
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
  daily: {
    optional: true,
    attempts: 1,
    distinct: 365,
    content: ({ random }) => deal(random),
  },
  setup: ({ content, random, settings }): State => ({
    trips:
      content !== null && content !== undefined
        ? readTrips(content)
        : deal(random, String(settings.region)),
    at: 0,
    stops: [],
    done: [],
  }),
  moves: {
    fly(s, i: number) {
      if (s.stops.length >= STOPS) refuse('This trip is over');
      if (!Number.isInteger(i) || i < 0 || i >= OFFERED) refuse('Choose a city');
      if (s.stops.includes(i)) refuse('You have already stopped there');
      s.stops.push(i);
      if (s.stops.length < STOPS) return;
      const t = s.trips[s.at];
      const mine = length(t, s.stops);
      const top = best(t);
      s.done.push({
        stops: s.stops.slice(),
        km: mine,
        best: top.stops,
        top: top.km,
        points: points(mine, top.km),
      });
    },
    next(s) {
      if (s.stops.length < STOPS) refuse('Finish this trip first');
      if (s.at >= TRIPS - 1) refuse('That was the last trip');
      s.at++;
      s.stops = [];
    },
  },
  view(s): Seen {
    const t = s.trips[s.at];
    const over = s.stops.length >= STOPS;
    return {
      at: s.at,
      region: t.region,
      from: t.from,
      to: t.to,
      offer: t.offer.map((c, i) => ({
        name: c.name,
        city: over || s.stops.includes(i) ? c : null,
      })),
      stops: s.stops,
      km: length(t, s.stops, over),
      done: s.done.map((d, k) => ({ ...d, trip: s.trips[k] })),
    };
  },
  end: (s) =>
    s.done.length >= TRIPS ? { winners: [0], label: `Scored ${total(s.done)} points` } : null,
  bot(v, { content, random }) {
    if (v.stops.length >= STOPS) return ['next'];
    // The bot knows the map as a well-traveled player would.
    const find = (name: string) =>
      content?.[v.at]?.offer?.find((c: City) => c.name === name) ??
      world()[v.region].find((c) => c.name === name);
    const offer = v.offer.map((o) => o.city ?? find(o.name));
    if (offer.some((c) => !c)) {
      const free = v.offer.flatMap((o, i) => (o.city ? [] : [i]));
      return ['fly', random.pick(free)];
    }
    const way = best({ region: v.region, from: v.from, to: v.to, offer }, v.stops);
    return ['fly', way.stops[v.stops.length]];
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

const dist = (n: number) => `${grouped(n)} km`;

export default function View({ state: s, move, myTurn, result, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const live = myTurn && !result;
  const [back, setBack] = useState<number | null>(null);
  const shown = result && back !== null ? back : s.at;
  const done = s.done[shown];
  const trip = done?.trip;
  const from = trip?.from ?? s.from;
  const to = trip?.to ?? s.to;
  const region = trip?.region ?? s.region;
  const stops = done?.stops ?? s.stops;
  const offer = trip ? trip.offer.map((c) => ({ name: c.name, city: c as City | null })) : s.offer;
  const flying = live && !done;
  const city = (i: number) => offer[i].city!;

  const fly = (i: number) => {
    if (flying && !stops.includes(i)) send(() => move('fly', i));
  };
  const next = () => send(() => move('next'));
  useKeepFocus(live && seq);
  useKeys(
    live
      ? (k) => {
          if (flying && /^[1-6]$/.test(k)) {
            fly(Number(k) - 1);
            return true;
          }
          if (!flying && k === 'Enter') {
            next();
            return true;
          }
        }
      : undefined,
  );

  const route = [from, ...stops.map(city), ...(done ? [to] : [])];
  const perfect = !!done && done.km <= done.top;
  const pins: Pin[] = [
    { city: from, kind: 'start' },
    { city: to, kind: 'end' },
    ...stops.map((i, k): Pin => ({ city: city(i), kind: 'stop', n: k + 1 })),
  ];
  if (done)
    offer.forEach((o, i) => {
      if (!stops.includes(i))
        pins.push({ city: o.city!, kind: done.best.includes(i) ? 'best' : 'other' });
    });
  const names = (list: number[]) => list.map((i) => offer[i].name).join(', ');

  let status = '';
  if (flying) {
    const left = STOPS - stops.length;
    if (!stops.length) status = `Choose ${STOPS} stops in order for the shortest trip.`;
    else {
      const a = stops.length > 1 ? city(stops[stops.length - 2]) : from;
      const b = city(stops[stops.length - 1]);
      status = `${dist(km(a, b))} to ${b.name}. ${left === 1 ? 'One stop' : 'Two stops'} left.`;
    }
  } else if (done) {
    status = perfect
      ? `The shortest way! +${done.points}`
      : `${dist(done.km - done.top)} too far. +${done.points}`;
  }

  return (
    <Board accent="sky" width={560} className="crowflight">
      <Stats>
        <Stat label="Trip" value={`${shown + 1}/${TRIPS}`} />
        <Stat label="Kilometers" value={grouped(done?.km ?? s.km)} />
        <Stat label="Score" value={total(s.done)} />
      </Stats>
      <Heading kicker={REGIONS[region].name}>
        {from.name} to {to.name}
      </Heading>
      <TripMap
        region={region}
        label={`Map of ${REGIONS[region].name}. ${from.name} to ${to.name}${stops.length ? ` by way of ${names(stops)}` : ''}`}
        pins={pins}
        route={route}
        ideal={done && !perfect ? [from, ...done.best.map(city), to] : undefined}
      />
      <Steady>
        {done ? (
          <dl key={shown} className="c-ways z-rise">
            <div>
              <dt data-way="mine">You</dt>
              <dd>{names(done.stops)}</dd>
              <b>{dist(done.km)}</b>
            </div>
            {!perfect && (
              <div>
                <dt data-way="best">Best</dt>
                <dd>{names(done.best)}</dd>
                <b>{dist(done.top)}</b>
              </div>
            )}
          </dl>
        ) : (
          <fieldset className="c-offer" aria-label="Cities">
            <Row columns={3}>
              {offer.map((o, i) => {
                const k = stops.indexOf(i);
                return (
                  <Tile
                    key={i}
                    tone={k >= 0 ? 'accent' : undefined}
                    caption={k >= 0 ? `Stop ${k + 1}` : undefined}
                    label={k >= 0 ? `${o.name}, stop ${k + 1}` : o.name}
                    onClick={k < 0 && flying ? () => fly(i) : undefined}
                  >
                    {o.name}
                  </Tile>
                );
              })}
            </Row>
          </fieldset>
        )}
      </Steady>
      <Controls height={96} status={status} tone={done && done.points >= 80 ? 'good' : undefined}>
        {live && done && (
          <Button primary onClick={next}>
            Next trip
          </Button>
        )}
      </Controls>
      {result && s.done.length > 1 && (
        <Row columns={3} className="c-back">
          {s.done.map((d, k) => (
            <Tile
              key={k}
              caption={REGIONS[d.trip.region].name}
              label={`Trip ${k + 1}, ${d.points} points`}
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
