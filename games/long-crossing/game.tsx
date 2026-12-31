import {
  Board,
  CardChip,
  CardTable,
  Controls,
  defineGame,
  Figure,
  HintButton,
  Meter,
  Pile,
  Piles,
  type PlayingCard,
  SuitMark,
  suitName,
  suitOf,
  ToolButton,
  useDraft,
  useKeepFocus,
  useKeys,
  useSend,
  type ViewProps,
} from 'zolvery';
import {
  apply,
  CASK,
  canPour,
  cost,
  crossed,
  DUNES,
  inStride,
  type Kind,
  kindOf,
  LENGTH,
  legal,
  outcome,
  type View as Road,
  reached,
  type Step,
  see,
  start,
  suggest,
  take,
  undo,
  value,
  WATER,
  WELL,
} from './rules';
import './style.css';

const LEVELS: Record<string, number> = { gentle: 25, standard: WATER, harsh: 16 };

export const game = defineGame({
  name: 'Long Crossing',
  description: 'Lead a caravan over the dunes and arrive with water to spare.',
  settings: {
    level: {
      type: 'choice',
      label: 'Crossing',
      description: 'How much water your caravan starts with. Less water is harder.',
      options: [
        { value: 'gentle', label: 'Gentle (25 water)' },
        { value: 'standard', label: 'Standard (20 water)' },
        { value: 'harsh', label: 'Harsh (16 water)' },
      ],
      default: 'standard',
    },
  },
  daily: { optional: true, attempts: 1, distinct: 365 },
  setup: ({ settings, daily, random }) =>
    start(daily ? WATER : (LEVELS[String(settings.level)] ?? WATER), !daily, random),
  moves: {
    take(s, lane: number) {
      apply(s, { lane });
    },
    pour(s, lane: number) {
      apply(s, { lane, cask: true });
    },
    undo: (s) => undo(s),
  },
  view: see,
  end: outcome,
  bot: (v) => {
    const m = suggest(v, 3);
    return m && [m.cask ? 'pour' : 'take', m.lane];
  },
  boards: {
    today: {
      title: "Today's crossing",
      period: 'day',
      keep: 'first',
      when: (_, f) => f.daily,
      score: (s) => s.water,
      tiebreak: reached,
    },
  },
});

const GLYPHS: Record<'well' | 'cask', string> = {
  well: 'M12 3c4 5 7 8.5 7 12a7 7 0 0 1-14 0c0-3.5 3-7 7-12z',
  cask: 'M7 3h10c2.5 5 2.5 13 0 18H7c-2.5-5-2.5-13 0-18zM5.6 8.5h12.8M5.6 15.5h12.8',
};
const NAMES: Record<Kind, string> = { dune: 'Dune', well: 'Well', cask: 'Cask' };

function Glyph({ kind }: { kind: Kind }) {
  const k = kind === 'cask' ? 'cask' : 'well';
  return (
    <svg className="lc-glyph" data-kind={k} viewBox="0 0 24 24" aria-hidden="true">
      <path d={GLYPHS[k]} />
    </svg>
  );
}

/** What taking `card` would do. */
function effect(r: Road, card: PlayingCard, pour: boolean) {
  const kind = kindOf(card);
  const next = take(r, card, pour);
  const change = next.water - r.water;
  if (kind === 'well')
    return {
      kind,
      mark: `+${change}`,
      word: change ? 'Well' : 'Already full',
      said: change ? `well, restores ${change} water` : 'well, but you are full',
      tone: change ? 'gain' : 'none',
    };
  if (kind === 'cask') {
    const kept = next.cask === card;
    return {
      kind,
      mark: String(value(kept ? card : r.cask!)),
      word: kept ? 'Cask' : 'Keep yours',
      said: kept ? `cask holding ${value(card)}` : `cask, smaller than your ${value(r.cask!)}`,
      tone: kept ? 'cask' : 'none',
    };
  }
  const full = cost(r, card);
  const paid = pour && r.cask ? Math.max(0, full - value(r.cask)) : full;
  const stride = inStride(r, card);
  const dry = next.water <= 0;
  return {
    kind,
    mark: paid ? `−${paid}` : '0',
    word: dry ? 'Runs dry' : pour ? 'With cask' : stride ? 'In stride' : 'Dune',
    said: `dune${stride ? ' in stride' : ''}, costs ${paid} water${dry ? ', runs you dry' : ''}`,
    tone: dry ? 'dry' : pour ? 'pour' : stride ? 'stride' : 'cost',
  };
}

export default function View({ state, move, myTurn, result, daily, seq }: ViewProps<typeof game>) {
  const send = useSend();
  const [pouring, setPouring] = useDraft(false);
  const [sure, setSure] = useDraft(-1);
  const [hint, setHint] = useDraft<Step | null>(null);
  const [error, setError] = useDraft<string | null>(null);
  const live = myTurn && !result;
  useKeepFocus(live && seq);

  const { water, most, cask, last, lanes } = state;
  const moves = live ? legal(state) : [];
  const pourable = moves.some((m) => m.cask);
  const doomed = live && moves.every((m) => take(state, lanes[m.lane][0], m.cask).water <= 0);

  const reset = () => {
    setSure(-1);
    setError(null);
  };
  const arm = (on: boolean) => {
    reset();
    setPouring(on);
  };
  const hold = (on: boolean) => {
    setHint(null);
    arm(on);
  };
  const toggle = () => {
    if (!live) return;
    if (!cask) return setError('You have no cask yet.');
    if (!pourable) return setError('No dune ahead needs your cask.');
    hold(!pouring);
  };
  const pick = (lane: number) => {
    const card = lanes[lane]?.[0];
    if (!live || !card) return;
    if (pouring && !canPour(state, card)) return setError('Your cask only helps on a dune.');
    const pour = pouring;
    if (!doomed && sure !== lane && take(state, card, pour).water <= 0) {
      setError(null);
      return setSure(lane);
    }
    send(() => move(pour ? 'pour' : 'take', lane));
  };
  const back = () => {
    if (live && state.undo) send(() => move('undo'));
  };
  const advise = () => {
    const m = suggest(state, 4);
    if (!m) return;
    arm(!!m.cask);
    setHint(m);
  };
  useKeys((k, e) => {
    if (!live || e.repeat) return;
    if (/^[1-3]$/.test(k)) pick(Number(k) - 1);
    else if (k === 'c') toggle();
    else if (k === 'Escape' && (pouring || sure >= 0)) hold(false);
    else if ((k === 'u' || k === 'z' || k === 'Backspace') && state.undo) back();
    else return;
    return true;
  });

  const striding = !!last && kindOf(last) === 'dune';
  const follows = lanes.some(([c]) => c && inStride(state, c));
  let status = '';
  let tone: 'hold' | 'bad' | undefined;
  if (result)
    status = crossed(state)
      ? 'Here is the route your caravan took.'
      : 'The water ran out before the far side.';
  else if (!live) status = '';
  else if (sure >= 0) {
    tone = 'bad';
    status =
      canPour(state, lanes[sure][0]) && !pouring && take(state, lanes[sure][0], true).water > 0
        ? 'That runs you dry. Use your cask or tap again.'
        : 'That runs you dry. Tap again to go anyway.';
  } else if (hint) {
    const name = NAMES[kindOf(lanes[hint.lane][0])].toLowerCase();
    status = hint.cask
      ? `Try emptying your cask on the marked ${name}.`
      : `Try the marked ${name}.`;
  } else if (pouring) {
    tone = 'hold';
    status = `Pick a dune. Your cask covers ${value(cask!)} water.`;
  } else if (doomed) {
    tone = 'bad';
    status = 'Every way ahead costs more than you have.';
  } else if (last && follows)
    status = `In stride. Another ${suitName(suitOf(last)).slice(0, -1)} costs only the difference.`;
  else if (last && last === cask) status = 'Tap your cask when a dune needs it.';
  else status = 'Take the front card of any lane.';

  const done = reached(state);
  const won = !!result && crossed(state);
  const shown = last && last !== cask && !won ? [last] : [];

  return (
    <Board accent="sky" width={480} className="long-crossing">
      <CardTable className="lc-table" label="Desert">
        <div className="lc-progress">
          <Meter label="Crossed" value={done} max={LENGTH} bar />
        </div>
        <ul className="lc-key" aria-label="What the suits are">
          <li>
            {DUNES.map((s) => (
              <SuitMark key={s} suit={s} />
            ))}
            Dunes
          </li>
          <li>
            <SuitMark suit={WELL} />
            Wells
          </li>
          <li>
            <SuitMark suit={CASK} />
            Casks
          </li>
        </ul>
        <Piles columns={3} label="Lanes and caravan" className="lc-piles">
          {won && (
            <ol className="lc-trail" aria-label="Your route">
              {state.trail.map((c) => (
                <li key={c}>
                  <CardChip card={c} />
                </li>
              ))}
            </ol>
          )}
          {!won &&
            lanes.map((cards, i) => {
              const card = cards[0];
              const can = canPour(state, card);
              const e = card && effect(state, card, pouring && can);
              const cls = [
                'lc-lane',
                hint?.lane === i && 'lc-hint',
                sure === i && 'lc-sure',
                pouring && !can && 'lc-off',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <Pile
                  key={i}
                  className={cls}
                  cards={cards.slice().reverse()}
                  spread="down"
                  movable={false}
                  target={pouring && can}
                  label={e ? `Lane ${i + 1}, ${e.said}` : `Lane ${i + 1}`}
                  onPick={live && card ? () => pick(i) : undefined}
                  note={
                    e && !result ? (
                      <span className="lc-effect" data-tone={e.tone}>
                        <b>
                          <Glyph kind={e.kind} />
                          {e.mark}
                        </b>
                        <span>{e.word}</span>
                      </span>
                    ) : result ? undefined : (
                      <span className="lc-effect" />
                    )
                  }
                />
              );
            })}
          <div className="lc-camp">
            <Pile
              className="lc-last"
              cards={shown}
              label={won ? 'Finish' : striding ? 'Your stride' : 'Last card'}
              note={
                won
                  ? 'Arrived'
                  : result
                    ? 'Last card'
                    : striding
                      ? 'Your stride'
                      : last
                        ? 'No stride'
                        : 'Start'
              }
            >
              <Figure name="flag" color="var(--z-paper)" />
            </Pile>
            <div
              className="lc-water"
              role="img"
              aria-label={`Water: ${water} of ${most}`}
              data-low={(!result && water <= 6) || undefined}
            >
              <span className="lc-jar">
                <i style={{ height: `${(water / most) * 100}%` }} />
                <b key={water} className="z-bump">
                  {water}
                </b>
              </span>
              <small>Water</small>
            </div>
            <Pile
              className="lc-cask"
              cards={cask ? [cask] : []}
              label={cask ? `Your cask, covers ${value(cask)} water` : 'Your cask'}
              selected={pouring || undefined}
              movable={live && pourable}
              onPick={live && cask ? toggle : undefined}
              onGrab={(i) => hold(i !== null)}
              note={cask ? (pouring ? 'Put back' : live ? 'Use cask' : 'Cask') : 'No cask'}
            >
              <Glyph kind="cask" />
            </Pile>
          </div>
        </Piles>
      </CardTable>
      <Controls status={status} tone={tone} error={error}>
        {live && !daily && (
          <>
            <ToolButton tool="undo" disabled={!state.undo} onClick={back} />
            <HintButton disabled={doomed} onClick={advise}>
              Hint
            </HintButton>
          </>
        )}
      </Controls>
    </Board>
  );
}
