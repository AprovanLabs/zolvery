import { useRef, useState } from 'react';
import {
  Board,
  CardTable,
  defineGame,
  Pile,
  Piles,
  puzzleBank,
  rankLabel,
  SheetControls,
  SheetHeader,
  SuitMark,
  stepPuzzle,
  suitOf,
  useSound,
  useSteps,
  type ViewProps,
} from 'zolvery';
import {
  after,
  answers,
  cardOf,
  type Deal,
  done,
  fromOf,
  help,
  joined,
  links,
  moves,
  nameOf,
  problem,
  type Step,
  short,
  takes,
  toOf,
  total,
  wants,
} from './maze';
import bank from './puzzles.txt';
import './style.css';

// `pnpm puzzles maze-solitaire` generates these.
const deals = puzzleBank(bank);
const { read, solve } = answers(bank);

export const game = defineGame(
  stepPuzzle<Deal, Step>({
    name: 'Maze Solitaire',
    description: 'Move cards into the gaps beside their neighbors until every suit runs in order.',
    make: (level, random, day) => deals.pick(level, random, day),
    read,
    distinct: 400,
    solve,
    problem,
    done,
    help,
  }),
);

const spoken = (d: Deal, c: number) => nameOf(d, c).toLowerCase();

/** What a gap takes, drawn faintly inside it. */
function Takes({ d, b, gap }: { d: Deal; b: number[]; gap: number }) {
  const { any, cards } = takes(d, b, gap);
  return (
    <span className="mz-takes" aria-hidden="true">
      {any && <span>A</span>}
      {cards.map((c) => {
        const card = cardOf(d, c);
        return (
          <span key={c}>
            {rankLabel(card)}
            <SuitMark suit={suitOf(card)} />
          </span>
        );
      })}
    </span>
  );
}

export default function View({ move, result }: ViewProps<typeof game>) {
  const play = useSteps<ViewProps<typeof game>['state']>(move);
  const { state: s, live } = play;
  const b = after(s, s.steps);
  const open = live ? moves(s, b) : [];
  const [held, setHeld] = useState({ at: -1, n: 0 });
  const now = useRef(held);
  const hold = (at: number) => {
    now.current = { at, n: play.now().length };
    setHeld(now.current);
  };
  const sel = live && held.n === s.steps.length ? held.at : -1;
  const score = links(s, b);
  useSound(score, (was, is) => is > was && is < total(s) - 1 && { sound: 'good', force: 0.35 });

  const between = (list: Step[], x: number, y: number) =>
    list.find((m) => (fromOf(m) === x && toOf(m) === y) || (fromOf(m) === y && toOf(m) === x));
  const touching = (list: Step[], x: number) =>
    list.filter((m) => fromOf(m) === x || toOf(m) === x);

  const press = (i: number) => {
    if (!live) return;
    const steps = play.now();
    const here = after(s, steps);
    const list = moves(s, here);
    const a = now.current.n === steps.length ? now.current.at : -1;
    play.say(null);
    if (a === i) return hold(-1);
    if (a >= 0) {
      const m = between(list, a, i);
      if (m !== undefined) {
        hold(-1);
        return play.add(m);
      }
      if (here[a] >= 0 !== here[i] >= 0) {
        play.say(`${wants(s, here, here[a] < 0 ? a : i)}.`);
        return hold(-1);
      }
    }
    if (touching(list, i).length) return hold(i);
    hold(-1);
    play.say(here[i] < 0 ? `${wants(s, here, i)}.` : `No gap takes the ${short(s, here[i])} now.`);
  };

  const grab = (i: number) => (card: number | null) => {
    play.say(null);
    hold(card === null ? -1 : i);
  };

  const aims = new Set(sel < 0 ? [] : touching(open, sel).map((m) => fromOf(m) + toOf(m) - sel));
  const runs = joined(s, b);
  const last = s.steps[s.steps.length - 1];
  const top = s.ranks;

  let status = `Order each suit from A to ${top}.`;
  if (live && !open.length) status = 'No moves left. Undo a few and try another way.';
  else if (sel >= 0 && b[sel] < 0) status = `${wants(s, b, sel)}.`;
  else if (sel >= 0) status = `Now pick a marked gap for the ${short(s, b[sel])}.`;
  else if (s.steps.length) status = 'Each row carries on into the next.';

  return (
    <Board accent="sea" width={560} className="maze-solitaire">
      <SheetHeader sheet={play} label="In order" value={score} max={total(s) - 1} />
      <CardTable className="mz-table">
        <Piles columns={s.cols} label="Cards" className="mz-piles">
          {b.map((c, i) => {
            const col = i % s.cols;
            const where = `Row ${Math.floor(i / s.cols) + 1}, column ${col + 1}`;
            const ties = (k: number) => k >= 0 && runs[k] && b[k + 1] >= 0;
            const onward = col < s.cols - 1 && ties(i);
            const back = col > 0 && ties(i - 1);
            const cls = [
              (ties(i) || ties(i - 1)) && 'mz-run',
              onward && 'mz-on',
              back && 'mz-back',
              c < 0 && sel === i && 'mz-held',
              c >= 0 && last !== undefined && toOf(last) === i && !result && 'mz-last',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <Pile
                key={i}
                className={cls || undefined}
                cards={c < 0 ? [] : [cardOf(s, c)]}
                label={c < 0 && live ? `${where}, ${wants(s, b, i, spoken).toLowerCase()}` : where}
                selected={live && c >= 0 ? sel === i : undefined}
                target={aims.has(i)}
                onPick={live ? () => press(i) : undefined}
                onGrab={grab(i)}
              >
                {live && s.level !== 'hard' && <Takes d={s} b={b} gap={i} />}
              </Pile>
            );
          })}
        </Piles>
      </CardTable>
      <SheetControls sheet={play} status={status} reset />
    </Board>
  );
}
