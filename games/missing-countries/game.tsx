import {
  Board,
  Button,
  Controls,
  dayNumber,
  defineGame,
  entryName,
  Meter,
  matchTyped,
  refuse,
  Stat,
  Stats,
  ToolButton,
  TypedAnswer,
  typedKey,
  typedText,
  useData,
  useDraft,
  useSend,
  type ViewProps,
} from 'zolvery';
import { type Chart, GONE, hide, MISSES, REGIONS, type Region, readContent } from './atlas';
import './style.css';

// `pnpm puzzles missing-countries` builds the maps from Natural Earth.
const MOST = GONE * 2;

interface State {
  region: Region;
  gone: string[];
  found: string[];
  hinted: string[];
  misses: string[];
  last: { kind: 'hit' | 'miss' | 'hint'; text: string } | null;
  done: boolean;
}

interface Gap {
  id: string;
  /** Empty until found or the game ends. */
  name: string;
  found: boolean;
  /** The first letter, once a hint is taken. */
  hint: string;
}

interface Seen {
  region: string;
  title: string;
  kind: string;
  gaps: Gap[];
  misses: number;
  score: number;
  last: State['last'];
  done: boolean;
}

const nameOf = (r: Region, id: string) => entryName(r.places.find((p) => p.id === id)!.name);
const score = (s: State) => s.found.reduce((n, id) => n + (s.hinted.includes(id) ? 1 : 2), 0);

export const game = defineGame({
  name: 'Missing Countries',
  description: 'Five places have vanished from the map. Name them to bring them back.',
  settings: {
    region: {
      type: 'choice',
      label: 'Map',
      options: [
        { value: 'mixed', label: 'Any map' },
        ...Object.entries(REGIONS).map(([value, label]) => ({ value, label })),
      ],
      default: 'mixed',
    },
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  data: ({ daily, day, keys, random, settings }) => {
    const all = keys.filter((k) => k.startsWith('regions/'));
    const pick = `regions/${settings.region}`;
    // Stepping by three keeps like maps apart.
    const key = daily
      ? all[(dayNumber(day) * 3) % all.length]
      : all.includes(pick)
        ? pick
        : random.pick(all);
    return [key, 'names'];
  },
  setup: ({ content, random }): State => {
    const [region] = readContent(content);
    return {
      region,
      gone: hide(region.places, (l) => random.shuffle(l)),
      found: [],
      hinted: [],
      misses: [],
      last: null,
      done: false,
    };
  },
  moves: {
    guess(s, said: string, { content }) {
      const text = typedText(said);
      if (!text) refuse('Type a name');
      const here = s.region.places;
      const mine = new Set(here.map((p) => p.name));
      const all = [
        ...here.map((p) => p.name),
        ...readContent(content)[1].filter((n) => !mine.has(n)),
      ];
      let i = matchTyped(text, all);
      // "Congo" or "Korea" means whichever one is missing here.
      const key = typedKey(text);
      if (key === 'congo' || key === 'korea') {
        const open = here.findIndex(
          (p) =>
            s.gone.includes(p.id) &&
            !s.found.includes(p.id) &&
            typedKey(entryName(p.name)).includes(key),
        );
        if (open >= 0) i = open;
      }
      if (i < 0) refuse(`"${text}" isn't a ${s.region.kind} we know`);
      const name = entryName(all[i]);
      const id = here[i]?.id;
      if (id && s.found.includes(id)) refuse(`You already found ${name}`);
      if (s.misses.includes(name)) refuse(`You already tried ${name}`);
      if (id && s.gone.includes(id)) {
        s.found.push(id);
        s.last = { kind: 'hit', text: name };
        if (s.found.length === GONE) s.done = true;
        return;
      }
      s.misses.push(name);
      s.last = {
        kind: 'miss',
        text: id ? `${name} is still on the map.` : `${name} isn't on this map.`,
      };
      if (s.misses.length >= MISSES) s.done = true;
    },
    hint(s) {
      const id = s.gone.find((g) => !s.found.includes(g) && !s.hinted.includes(g));
      if (!id) refuse('No hints left');
      s.hinted.push(id);
      s.last = { kind: 'hint', text: nameOf(s.region, id)[0] };
    },
    finish(s) {
      s.done = true;
      s.last = null;
    },
  },
  view: (s): Seen => ({
    region: s.region.id,
    title: s.region.title,
    kind: s.region.kind,
    gaps: s.gone.map((id) => {
      const found = s.found.includes(id);
      const name = nameOf(s.region, id);
      return {
        id,
        name: found || s.done ? name : '',
        found,
        hint: s.hinted.includes(id) ? name[0] : '',
      };
    }),
    misses: s.misses.length,
    score: score(s),
    last: s.last,
    done: s.done,
  }),
  end: (s) =>
    s.done
      ? { winners: s.found.length === GONE ? [0] : [], label: `Found ${s.found.length} of ${GONE}` }
      : null,
  bot(v, { content }) {
    const gap = v.gaps.find((g) => !g.found);
    return gap ? ['guess', nameOf(readContent(content)[0], gap.id)] : ['finish'];
  },
  boards: {
    today: {
      title: "Today's score",
      period: 'day',
      keep: 'first',
      tiebreak: 'time',
      when: (_, f) => f.daily,
      score,
    },
  },
});

const W = 600;
const H = 520;

/** Spreads labels apart so they stay readable. */
function labels(chart: Chart, gaps: Gap[]) {
  const out = gaps
    .filter((g) => g.name && chart.shapes[g.id])
    .map((g) => {
      const [, x, y] = chart.shapes[g.id];
      const half = g.name.length * 6 + 6;
      return {
        g,
        x: Math.max(half, Math.min(W - half, x)),
        y: Math.max(24, Math.min(H - 10, y + 7)),
        half,
      };
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < out.length; i++)
    for (let j = 0; j < i; j++) {
      const a = out[j];
      const b = out[i];
      if (Math.abs(a.x - b.x) < a.half + b.half && Math.abs(a.y - b.y) < 24) b.y = a.y + 24;
    }
  return out;
}

function MapView({ s }: { s: Seen }) {
  const chart = useData<Chart>(`maps/${s.region}`);
  const gaps = new Map(s.gaps.map((g) => [g.id, g]));
  const named = s.gaps.filter((g) => g.name).map((g) => g.name);
  const label = `Map of ${s.title}${named.length ? `, showing ${named.join(', ')}` : ''}`;
  return (
    <div className="mc-map z-grow">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} aria-busy={!chart || undefined}>
        {chart && (
          <>
            <path className="mc-back" d={chart.back} />
            {Object.entries(chart.shapes).map(([id, [d]]) => {
              const g = gaps.get(id);
              const state = !g
                ? 'land'
                : g.found
                  ? 'found'
                  : s.done
                    ? 'missed'
                    : g.hint
                      ? 'hint'
                      : 'gone';
              return (
                <path
                  key={`${id}${state}`}
                  className={g?.found ? 'z-appear' : undefined}
                  data-is={state}
                  d={d}
                />
              );
            })}
            {s.gaps.map((g) =>
              g.hint && !g.name && chart.shapes[g.id] ? (
                <text
                  key={g.id}
                  className="mc-hint"
                  x={chart.shapes[g.id][1]}
                  y={chart.shapes[g.id][2] + 9}
                >
                  {g.hint}
                </text>
              ) : null,
            )}
            {labels(chart, s.gaps).map(({ g, x, y }) => (
              <text key={g.id} className="mc-name" x={x} y={y}>
                {g.name}
              </text>
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

export default function View({ state: s, move, myTurn, result }: ViewProps<typeof game>) {
  const live = myTurn && !result;
  const send = useSend();
  const [asking, setAsking] = useDraft(false);
  const found = s.gaps.filter((g) => g.found).length;
  const many = s.kind === 'state' ? 'states' : 'countries';
  const canHint = s.gaps.some((g) => !g.found && !g.hint);

  let status = `${GONE} ${many} are missing. Name them.`;
  let tone: 'good' | 'bad' | 'hold' | undefined;
  if (s.done) {
    status =
      found === GONE
        ? `The map is whole again! ${s.score} of ${MOST} points.`
        : 'The places you missed are shown in grey.';
    if (found === GONE) tone = 'good';
  } else if (asking) {
    status = 'Give up and see what was missing?';
    tone = 'hold';
  } else if (s.last?.kind === 'hit') {
    status = `${s.last.text} is back!`;
    tone = 'good';
  } else if (s.last?.kind === 'hint') {
    status = `Look for a ${s.kind} starting with ${s.last.text}.`;
  } else if (s.last) {
    status = s.last.text;
    tone = 'bad';
  }

  return (
    <Board accent="sky" width={560} className="missing">
      <Stats>
        <Stat label="Found" value={`${found}/${GONE}`} />
        <Stat
          label="Misses left"
          value={<Meter label="Misses left" hideLabel value={MISSES - s.misses} max={MISSES} />}
        />
        <Stat label="Score" value={s.score} />
      </Stats>
      <h2 className="mc-title">{s.title}</h2>
      <MapView s={s} />
      {live && (
        <TypedAnswer
          label={`Name a missing ${s.kind}`}
          onAnswer={(t) => {
            setAsking(false);
            return move('guess', t);
          }}
        />
      )}
      <Controls status={status} tone={tone}>
        {live &&
          (asking ? (
            <>
              <ToolButton onClick={() => setAsking(false)}>Keep playing</ToolButton>
              <Button primary onClick={() => send(() => move('finish'))}>
                Show answers
              </Button>
            </>
          ) : (
            <>
              <ToolButton onClick={() => setAsking(true)}>Give up</ToolButton>
              <ToolButton tool="hint" disabled={!canHint} onClick={() => send(() => move('hint'))}>
                Hint (−1)
              </ToolButton>
            </>
          ))}
      </Controls>
      {s.done && (
        <ul className="mc-list" aria-label={`Missing ${many}`}>
          {s.gaps.map((g) => (
            <li
              key={g.id}
              data-is={g.found ? 'found' : s.done ? 'missed' : g.hint ? 'hint' : 'gone'}
            >
              {g.name || (g.hint ? `${g.hint}…` : '?')}
            </li>
          ))}
        </ul>
      )}
    </Board>
  );
}
