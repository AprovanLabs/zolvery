import { useState } from 'react';
import {
  batchOf,
  examplesWanted,
  type GameDetail,
  isJudged,
  type VoteSheet,
} from 'zolvery/platform';
import { isDaily, type Json, type VoteManifest } from 'zolvery/runtime';
import { useLoad } from '../app/api';
import type { Slots } from '../app/features';
import { WithoutSlots } from '../app/registry';
import { Button, Problem, TextButton } from '../app/ui';
import { Entry } from './Entry';
import { Judging } from './Judging';
import { Rehearsed } from './shared';
import { type Made, rehearsal } from './trial';

type Props = Slots['preview.result'];

function Ballot({
  game,
  board,
  made,
  dealt,
  play,
}: {
  game: GameDetail;
  board: VoteManifest;
  made: Made;
  dealt: Json[];
  play?: Props['play'];
}) {
  const [run, setRun] = useState(() => ({ n: 0, ballot: rehearsal(board, made, dealt) }));
  const [sheet, setSheet] = useState<VoteSheet | undefined>(run.ballot?.sheet);
  const [self] = useState(() => ({}));
  const [open, setOpen] = useState(false);
  const { ballot } = run;
  if (!ballot || !sheet) return null;

  const again = () => {
    const next = rehearsal(board, made, dealt);
    setRun({ n: run.n + 1, ballot: next });
    setSheet(next?.sheet);
  };
  const plays = board.votes.style === 'play';
  const { least } = batchOf(board.votes);
  const have = made.examples?.length ?? 0;
  const few = !plays && have < least;
  const wanted = examplesWanted(board);

  return (
    <div className="board-outcome">
      <WithoutSlots>
        <Rehearsed.Provider value={ballot.cast}>
          <Judging
            key={run.n}
            path=""
            game={game}
            sheet={sheet}
            board={board}
            self={self}
            update={setSheet}
            reload={() => {}}
            inline
            done={
              plays ? (
                play &&
                made.entry !== null && (
                  <Button
                    onClick={() =>
                      play({
                        entry: made.entry,
                        secret: made.secret ?? null,
                        ...(made.group ? { group: made.group } : {}),
                      })
                    }
                  >
                    Play your entry
                  </Button>
                )
              ) : (
                <Button onClick={again}>Judge again</Button>
              )
            }
          />
        </Rehearsed.Provider>
      </WithoutSlots>
      <p className="muted judge-trial">
        {few
          ? `Add at least ${least === 1 ? 'one example' : `${least} examples`} to this board to try its ballot.`
          : plays
            ? 'This is a preview. Nothing here is saved.'
            : `This is a preview with your examples. Votes here aren't saved.${
                have < wanted
                  ? ` Give each prompt ${wanted} examples so the first player has enough to judge.`
                  : ''
              }`}
      </p>
      {made.entry !== null && (
        <div className="board-review judge-seen">
          <TextButton aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide your entry' : 'See your entry in results'}
          </TextButton>
          {open && (
            <article className="board-card">
              <Entry entry={made.entry} format={board.format} veiled />
            </article>
          )}
        </div>
      )}
    </div>
  );
}

/** The ballot a player would get after this match, filled with the board's examples. */
export function Rehearsal({ manifest, host, rules, dealt, play }: Props) {
  const loaded = useLoad(`${host.match.seq}`, () => rules.call('entries', { match: host.match }));
  if (loaded.status === 'loading') return null;
  if (loaded.status === 'error')
    return <Problem>This entry can't be shown: {loaded.error.message}</Problem>;
  for (const made of loaded.data) {
    const board = manifest.boards.find((b) => b.id === made.board);
    if (made.kind !== 'votes' || !isJudged(board)) continue;
    const game: GameDetail = {
      slug: '',
      version: '',
      author: '',
      ownerId: null,
      icon: null,
      manifest,
      frame: '',
      rules: '',
      guide: null,
    };
    return (
      <Ballot
        game={game}
        board={board}
        made={made}
        dealt={(dealt ?? []).map((d) => d.entry)}
        play={board.deal ? play : undefined}
      />
    );
  }
  const watched = host.match.seats.every((s) => s.bot);
  return (
    <p className="muted judge-trial">
      {watched
        ? 'Play a match yourself to try the ballot.'
        : !manifest.daily || isDaily(manifest, host.match)
          ? 'This match left no entry, so there is no ballot to preview.'
          : 'Only daily matches have a ballot.'}
    </p>
  );
}
