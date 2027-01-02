import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Board,
  Button,
  Choice,
  Column,
  Controls,
  countOf,
  defineGame,
  Figure,
  Heading,
  Meter,
  Row,
  refuse,
  SceneView,
  Text,
  Tile,
  ToolButton,
  useDraft,
  useRoom,
  useSend,
  type ViewProps,
} from 'zolvery';
import { ACCENT, type Build, extra, KINDS, type Kind, part, portrait, thumb } from './beast';
import {
  type Beast,
  BUDGET,
  buildProblem,
  costOf,
  type Day,
  dayFor,
  entryOf,
  has,
  invent,
  MAX_EXTRAS,
  makeDay,
  met,
  nameProblem,
  noteOf,
  promptCount,
  readDay,
  sameBuild,
  starter,
  wear,
} from './day';
import { MARKS, TRAITS, type Trait } from './traits';
import './style.css';

interface State {
  day: Day;
  start: Build;
  /** Where this player's name lists begin. */
  words: [number, number];
  beast: Beast | null;
  daily: boolean;
}

export const game = defineGame({
  name: 'Muddlebeast',
  description: "Build a creature for today's habitat, then pick your favorite from other players.",
  daily: { content: ({ day }) => dayFor(day), distinct: promptCount },
  setup: ({ content, daily, random, personal }): State => {
    const given = readDay(content);
    // Practice wanders through other habitats.
    const day = daily ? given : makeDay(random.int(0, promptCount - 1), random.int(0, 1e9));
    return {
      day,
      start: starter(day.tray, day.needs, personal),
      words: [personal.int(0, day.first.length - 1), personal.int(0, day.second.length - 1)],
      beast: null,
      daily,
    };
  },
  moves: {
    submit(s, b: Beast) {
      const why = buildProblem(b, s.day.tray) ?? nameProblem(b.name, s.day);
      if (why) refuse(why);
      s.beast = { body: b.body, legs: b.legs, eyes: b.eyes, extras: [...b.extras], name: b.name };
    },
  },
  view: (s) => ({
    day: { ...s.day, examples: s.beast && !s.daily ? s.day.examples : [] },
    start: s.start,
    words: s.words,
    beast: s.beast,
  }),
  end: (s) =>
    s.beast
      ? { winners: [0], label: s.daily ? 'Creature released' : 'Practice creature finished' }
      : null,
  bot: (v, { random }) => {
    if (v.beast) return null;
    const { tray, needs, first, second } = v.day;
    const b = invent(tray, needs, () => random.next());
    return ['submit', { ...b, name: `${random.pick(first)} ${random.pick(second)}` }];
  },
  boards: {
    today: {
      title: "Today's creatures",
      period: 'day',
      when: (_, f) => f.daily,
      prompt: ({ content }) => {
        const d = readDay(content);
        return { title: d.habitat, text: d.problem };
      },
      entry: (s) => s.beast && entryOf(s.beast, s.day),
      examples: ({ content }) => {
        const d = readDay(content);
        return d.examples.map((e) => entryOf(e, d));
      },
      votes: { style: 'pick', ask: 'Which creature do you like best?' },
    },
  },
});

const TABS: Record<Kind, string> = { body: 'Body', legs: 'Legs', eyes: 'Eyes', extra: 'Extras' };

interface Draft {
  build: Build;
  past: Build[];
  naming: boolean;
  words: [number, number];
  /** The kind of part last changed by voice. */
  tab?: Kind;
}

function Needs({ build, needs }: { build: Build; needs: Trait[] }) {
  return (
    <ul className="m-needs" aria-label="What it needs">
      {needs.map((t) => {
        const on = has(build, t);
        return (
          <li key={t}>
            <span key={String(on)} className={on ? 'z-bump' : undefined} data-on={on || undefined}>
              <Badge tone={on ? 'good' : 'soft'} figure={MARKS[t]}>
                {TRAITS[t]}
                <Figure name="check" />
                <span className="z-hidden">{on ? ', covered' : ', missing'}</span>
              </Badge>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Points spent so far and points left. Filled dots are spent, like the dots on each part. */
function Budget({ cost }: { cost: number }) {
  const left = BUDGET - cost;
  const rest = left < 0 ? `${-left} over` : `${left} left`;
  return (
    <div
      className="m-budget"
      role="img"
      aria-label={`${cost} of ${BUDGET} points spent, ${rest}`}
      data-over={left < 0 || undefined}
    >
      <span className="m-spent">
        <b>{cost}</b> <span>{cost === 1 ? 'point' : 'points'} </span>spent
      </span>
      <span aria-hidden="true">
        <Meter
          label="Points spent"
          hideLabel
          value={Math.min(cost, BUDGET)}
          max={BUDGET}
          tone={left < 0 ? 'bad' : undefined}
        />
      </span>
      <span className="m-rest">
        <b>{Math.abs(left)}</b> {left < 0 ? 'over' : 'left'}
      </span>
    </div>
  );
}

function PartTile({
  kind,
  id,
  needs,
  on,
  disabled,
  onPick,
}: {
  kind: Kind;
  id: string;
  needs: Trait[];
  on: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const p = part[id];
  const scene = useMemo(() => thumb(kind, id), [kind, id]);
  const helps = needs.filter((t) => p.traits.includes(t));
  const label = [p.name, countOf(p.cost), ...helps.map((t) => TRAITS[t])].join(', ');
  return (
    <Tile
      className="m-part"
      label={label}
      selected={on}
      disabled={disabled}
      onClick={onPick}
      caption={
        <span className="m-cost">
          {Array.from({ length: p.cost }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      }
    >
      <span className="m-thumb">
        <span>
          <SceneView scene={scene} bare />
        </span>
      </span>
      {helps.length > 0 && (
        <span className="m-helps">
          {helps.map((t) => (
            <Figure key={t} name={MARKS[t]} />
          ))}
        </span>
      )}
      <span className="m-name">{p.name}</span>
    </Tile>
  );
}

function Words({
  label,
  words,
  value,
  onPick,
}: {
  label: string;
  words: string[];
  value: number;
  onPick: (i: number) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div className="m-words" role="group" aria-label={label}>
      {words.map((w, i) => (
        <button key={w} type="button" aria-pressed={i === value} onClick={() => onPick(i)}>
          {w}
        </button>
      ))}
    </div>
  );
}

function Card({ beast, day, small }: { beast: Beast; day: Day; small?: boolean }) {
  const scene = useMemo(() => portrait(beast, day.place, day.needs, beast.name), [beast, day]);
  const tags = met(beast, day.needs);
  return (
    <figure className="m-card" data-small={small || undefined}>
      <SceneView scene={scene} />
      {small ? (
        <Text look="title">{beast.name}</Text>
      ) : (
        <Column gap="tight" align="start">
          <Text look="title" align="start">
            {beast.name}
          </Text>
          <Text look="quiet" align="start">
            {noteOf(beast, day.needs)}
          </Text>
          {tags.length > 0 && (
            <Row className="m-tags">
              {tags.map((t) => (
                <Badge key={t} figure={MARKS[t]}>
                  {TRAITS[t]}
                </Badge>
              ))}
            </Row>
          )}
        </Column>
      )}
    </figure>
  );
}

function Done({ beast, day }: { beast: Beast; day: Day }) {
  const [peek, setPeek] = useState(false);
  return (
    <Board accent={ACCENT} width={480} fill={false} steady={false} className="muddle m-done">
      <Heading detail={day.problem}>{day.habitat}</Heading>
      <Card beast={beast} day={day} />
      {day.examples.length > 0 && (
        <>
          <Button aria-expanded={peek} onClick={() => setPeek(!peek)}>
            {peek ? 'Hide examples' : 'See examples'}
          </Button>
          {peek && (
            <Row columns={2}>
              {day.examples.map((e, i) => (
                <Card key={i} beast={e} day={day} small />
              ))}
            </Row>
          )}
        </>
      )}
    </Board>
  );
}

function Maker({ state, move, myTurn, daily }: ViewProps<typeof game>) {
  const { day, start } = state;
  const [draft, setDraft] = useDraft<Draft>(
    { build: start, past: [], naming: false, words: state.words },
    `${day.habitat}|${day.tray.extra.join()}`,
    'beast',
  );
  const [tab, setTab] = useState<Kind>('body');
  const [said, setSaid] = useState<{ text: string; tone?: 'good' | 'bad' | 'hold' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = useSend((o) => setError(o.ok ? null : o.reason));
  const room = useRoom();

  const { build, past, naming, words } = draft;
  // A part changed by voice brings its tab forward.
  const shownFor = useRef(draft);
  useEffect(() => {
    if (shownFor.current === draft) return;
    shownFor.current = draft;
    if (draft.tab && KINDS.includes(draft.tab)) {
      setTab(draft.tab);
      setSaid(null);
    }
  }, [draft]);
  // Keyboard players keep their place when the tray and the names trade places.
  const side = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    side.current
      ?.querySelector<HTMLElement>(
        naming ? '.m-words [aria-pressed="true"]' : '.z-choice [aria-pressed="true"]',
      )
      ?.focus({ preventScroll: true });
  }, [naming]);
  const scene = useMemo(() => portrait(build, day.place, day.needs, undefined, true), [build, day]);
  const cost = costOf(build);
  const over = cost - BUDGET;
  const missing = day.needs.filter((t) => !has(build, t));
  const name = `${day.first[words[0]]} ${day.second[words[1]]}`;

  const change = (next: Build) => {
    setError(null);
    setDraft({ ...draft, build: next, past: [...past.slice(-19), build], tab: undefined });
  };

  const pick = (id: string) => {
    const p = part[id];
    const next = wear(build, tab, id);
    if (sameBuild(next, build)) return setSaid({ text: `It ${p.does}.` });
    if (next.extras.length > MAX_EXTRAS)
      return setSaid({ text: 'Three extras at most. Tap one to take it off.', tone: 'hold' });
    change(next);
    if (tab === 'extra' && !next.extras.includes(id))
      return setSaid({ text: `${p.name} taken off.` });
    const swapped =
      tab === 'extra' ? build.extras.find((x) => extra[x].spot === extra[id].spot) : undefined;
    const gained = day.needs.some((t) => has(next, t) && !has(build, t));
    setSaid({
      text: `${swapped ? `${p.name} replaces ${part[swapped].name.toLowerCase()}. ` : ''}It ${p.does}.`,
      tone: gained ? 'good' : undefined,
    });
  };

  const mix = () => {
    let b = invent(day.tray, day.needs, Math.random);
    for (let i = 0; i < 4 && sameBuild(b, build); i++) b = invent(day.tray, day.needs, Math.random);
    change(b);
    setSaid({ text: 'A fresh mix. Change whatever you like.' });
  };
  const undo = () => {
    setError(null);
    setSaid(null);
    setDraft({ ...draft, build: past[past.length - 1], past: past.slice(0, -1), tab: undefined });
  };
  const go = (to: boolean) => {
    setError(null);
    setSaid(null);
    moved.current = true;
    setDraft({ ...draft, naming: to, tab: undefined });
  };
  const other = (n: number, i: number) => (i + 1 + Math.floor(Math.random() * (n - 1))) % n;

  const status =
    over > 0
      ? `${countOf(over)} over. Swap in something cheaper.`
      : naming
        ? daily
          ? 'You get one creature a day.'
          : noteOf(build, day.needs)
        : (said?.text ??
          (tab === 'extra'
            ? `Add up to ${MAX_EXTRAS} extras, one for each spot.`
            : missing.length
              ? `Parts with a symbol help it ${missing.map((t) => TRAITS[t].toLowerCase()).join(' and ')}.`
              : 'It has all it needs. Name it when you like it.'));

  // A short tab spreads its parts over the same space as a full one.
  const few = day.tray[tab].length <= 4 && day.tray.extra.length > 4;
  // The whole maker fits the screen, and the tray keeps room for its fullest tab.
  const rows = Math.min(2, Math.ceil(Math.max(...KINDS.map((k) => day.tray[k].length)) / 4));
  const fit = { '--m-room': `${room.height}px`, '--m-rows': rows } as CSSProperties;

  return (
    <Board
      accent={ACCENT}
      width={900}
      fill={false}
      steady={false}
      className="muddle m-maker"
      style={fit}
    >
      <Heading kicker={daily ? undefined : 'Practice'} detail={day.problem}>
        {day.habitat}
      </Heading>
      <div
        className="m-work"
        data-fit={room.height < 500 ? 'tiny' : room.height < 680 ? 'short' : 'tall'}
        data-naming={naming || undefined}
      >
        <div className="m-left">
          <div className="m-stage">
            <div>
              <SceneView scene={scene} label="Your creature" />
            </div>
          </div>
          <div className="m-facts">
            <Needs build={build} needs={day.needs} />
            <Budget cost={cost} />
          </div>
        </div>
        <div className="m-right" ref={side}>
          <div className="m-panel">
            {naming ? (
              <div className="m-naming">
                <p className="m-called" aria-live="polite">
                  {name}
                </p>
                <Words
                  label="First word"
                  words={day.first}
                  value={words[0]}
                  onPick={(i) => setDraft({ ...draft, words: [i, words[1]] })}
                />
                <Words
                  label="Second word"
                  words={day.second}
                  value={words[1]}
                  onPick={(i) => setDraft({ ...draft, words: [words[0], i] })}
                />
              </div>
            ) : (
              <>
                <Choice
                  label="Parts"
                  options={KINDS.map((k) => ({ value: k, label: TABS[k] }))}
                  value={tab}
                  onChange={(k) => {
                    setTab(k);
                    setSaid(null);
                  }}
                />
                <Row key={tab} columns={few ? 2 : 4} className={few ? 'm-tray m-few' : 'm-tray'}>
                  {day.tray[tab].map((id) => (
                    <PartTile
                      key={id}
                      kind={tab}
                      id={id}
                      needs={day.needs}
                      on={tab === 'extra' ? build.extras.includes(id) : build[tab] === id}
                      disabled={!myTurn}
                      onPick={() => pick(id)}
                    />
                  ))}
                </Row>
              </>
            )}
          </div>
          <Controls
            status={status}
            tone={over > 0 ? 'bad' : naming ? undefined : said?.tone}
            error={error}
          >
            {naming ? (
              <>
                <ToolButton tool="undo" onClick={() => go(false)}>
                  Back
                </ToolButton>
                <ToolButton
                  onClick={() =>
                    setDraft({
                      ...draft,
                      words: [
                        other(day.first.length, words[0]),
                        other(day.second.length, words[1]),
                      ],
                    })
                  }
                >
                  Shuffle
                </ToolButton>
                <Button
                  primary
                  disabled={!myTurn}
                  onClick={() => send(() => move('submit', { ...build, name }))}
                >
                  {daily ? 'Release it' : 'Finish'}
                </Button>
              </>
            ) : (
              <>
                <ToolButton tool="undo" disabled={!past.length} onClick={undo} />
                <ToolButton disabled={!myTurn} onClick={mix}>
                  Mix up
                </ToolButton>
                <Button primary disabled={over > 0 || !myTurn} onClick={() => go(true)}>
                  Name it
                </Button>
              </>
            )}
          </Controls>
        </div>
      </div>
    </Board>
  );
}

export default function View(props: ViewProps<typeof game>) {
  const { beast, day } = props.state;
  return beast ? <Done beast={beast} day={day} /> : <Maker {...props} />;
}
