// Seeding judged entries for tests.
import { defineGame } from 'zolvery/guest';
import { lastRound, roundBefore } from 'zolvery/platform';
import { type Game, type Json, periodKey, platformDay, type VoteManifest } from 'zolvery/runtime';
import { BOARDS } from '../boards/service';
import { isJudgedRanking } from '../core/ranking';
import type { arena } from '../matches/testing';

/** A daily game whose one move enters a line on the board `today`. */
export const creative = (board: object): Game =>
  defineGame({
    name: 'Creative',
    daily: { content: ({ day }: any) => `Content of ${day}` },
    setup: ({ dealt, content, challenge }) => ({
      dealt,
      challenge,
      content: content ?? null,
      line: null as string | null,
      done: false,
    }),
    moves: {
      enter(s: any, line: string | null) {
        s.line = line;
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
    boards: {
      today: {
        title: 'Today',
        period: 'day',
        prompt: () => 'A prompt',
        entry: (s: any) => s.line,
        ...(board as any),
      },
    },
  });
export function seeding(arenaOf: () => Awaited<ReturnType<typeof arena>>) {
  const boards = () => arenaOf().app.services.get(BOARDS);
  const def = async (g: string) =>
    (await arenaOf().app.catalog.get(g))!.manifest.boards[0] as VoteManifest;
  const ranking = () => {
    const rk = arenaOf().app.rankings.get('votes');
    if (!isJudgedRanking(rk)) throw new Error('No judged ranking');
    return rk;
  };
  const id = (who: string) => arenaOf().ids[who] ?? who;
  const put = async (g: string, who: string, entry: Json, day = platformDay(), more = {}) => {
    const board = await def(g);
    await ranking().apply({
      game: g,
      board,
      period: periodKey(board.period, day)!,
      match: 'seed',
      durationMs: 0,
      entries: [{ board: 'today', seat: 0, kind: 'votes', entry, player: id(who), ...more }],
    });
    return (await boards().sharing.idOf(g, board, id(who), day))!;
  };
  /** Gives an entry these votes from strangers. */
  const judge = async (g: string, entry: string, day: string, values: number[]) => {
    const board = await def(g);
    const period = periodKey(board.period, day)!;
    for (const [i, value] of values.entries())
      await ranking().apply({
        game: g,
        board,
        period,
        match: `${entry}-${i}`,
        durationMs: 0,
        dealtFrom: period,
        entries: [
          {
            board: 'today',
            seat: 0,
            kind: 'votes',
            entry: null,
            player: `j${i}`,
            dealing: [entry],
            judged: [value],
          },
        ],
      });
    await ranking().settle();
  };
  const past = async (g: string, back = 0) => {
    const d = await def(g);
    let r = lastRound(d, Date.now())!;
    for (let i = 0; i < back; i++) r = roundBefore(d, r)!;
    return r.day;
  };
  const linkOf = async (g: string, who: string): Promise<string> =>
    (await arenaOf().as(who)(`/games/${g}/boards/today/entries`)).body.ownLink;
  const rows = (table: string) => arenaOf().app.store.all<any>(`SELECT * FROM ${table}`);

  return { boards, def, ranking, put, judge, past, linkOf, rows };
}
