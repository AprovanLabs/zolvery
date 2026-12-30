import { expect, test } from '@playwright/test';
import { boardsServer } from './boards-server';

const SOURCE = `
import { useState } from 'react';
import { anonymousVotes, awaitingVotes, Board, castVote, Controls, Council, defineGame, discussionSetting, hasMajority, hiddenRoles, Private, recordSetting, Reference, Reveal, RoleHeader, Roster, seatOrder, SIDE_WINS, Talk, useCover, useDraft, useStanceWords, VoteButtons, VoteHistory, votesBySeat } from 'zolvery';
const cast = hiddenRoles({ sides: { spy: 'bad', crew: 'good' } });
export const game = defineGame({
  name: 'Council',
  seats: 5,
  serverHosted: true,
  settings: { talk: discussionSetting(), record: recordSetting() },
  setup: ({ random }) => ({ roles: cast.deal(5, ['spy'], 'crew', random), ballots: [], stances: [null, null, null, null, null], spoke: false, rounds: [] }),
  turn: (s) => (s.spoke ? awaitingVotes(s.ballots, seatOrder(5)) : [0]),
  moves: {
    speak(s, said) { s.stances[0] = said.stance ?? null; s.spoke = true; },
    vote(s, yes, { seat, random }) {
      castVote(s.ballots, seat, yes);
      if (s.ballots.length < 5) return;
      const votes = votesBySeat(s.ballots, 5);
      s.rounds.push({ votes, passed: hasMajority(votes), cards: anonymousVotes(s.ballots, random) });
      s.ballots = [];
      s.spoke = false;
    },
  },
  view: (s, seat) => ({ ...s, roles: cast.see(s.roles, seat, s.rounds.length > 1), ballots: s.ballots.length }),
  end: (s) => (s.rounds.length > 1 ? cast.win(s.roles, 'good', 'The crew wins') : null),
  bot: (v) => (v.spoke ? ['vote', true] : ['speak', {}]),
  boards: { wins: SIDE_WINS },
});
export default function View({ state, me, move, myTurn }) {
  const cover = useCover();
  const words = useStanceWords();
  const [d, set] = useDraft({ about: null, stance: null }, state.rounds.length);
  const last = state.rounds[state.rounds.length - 1];
  const talking = myTurn && !state.spoke;
  return <Board accent="sea" width={1040}>
    <Council head={<RoleHeader title={'Round ' + (state.rounds.length + 1)} prompt={talking ? 'Speak.' : 'Vote.'} step={state.spoke ? 'Vote' : 'Talk'} news="One spy hides here." secret="Only you know." goal="Find the spy." role={state.roles[me] === 'spy' ? 'Spy' : 'Crew'} art="eye" tone="accent" cover={cover} />} side={<VoteHistory most={1} rounds={state.rounds.map((r, i) => ({ title: i + 1, by: 0, team: [0, 1], votes: r.votes, passed: r.passed, label: 'Round ' + (i + 1), outcome: i ? { tone: 'good', text: 'Done', art: 'check' } : undefined }))} />}>
      <Reveal id={state.rounds.length} sealed={last ? 0 : state.ballots} waiting={last ? 0 : 5 - state.ballots}
        cards={last ? last.cards.map((c) => ({ art: c ? 'check' : 'cross', label: c ? 'yes' : 'no', tone: c ? 'good' : 'bad' })) : []} />
      <Roster onPick={talking ? (i) => set({ ...d, about: i }) : undefined} canPick={(i) => i !== me} picked={d.about}
        seat={(i) => ({ note: state.stances[i] ? words(state.stances[i]) : '', secret: i === me && cover.open ? 'Mine' : '', value: i, team: i < 2, mark: i === 0 ? 'Lead' : undefined, vote: last ? last.votes[i] : null, art: state.roles[i] && cover.open ? 'eye' : undefined })} />
      <Controls>
        {talking && <Talk about={d.about} stance={d.stance} onStance={(stance) => set({ about: null, stance })} said={d.stance ? 'I suspect someone.' : ''} onSay={() => move('speak', { stance: d.stance })} onClear={() => set({ about: null, stance: null })} />}
        {myTurn && state.spoke && <VoteButtons onVote={(yes) => move('vote', yes)} />}
      </Controls>
      <Private label="Your notes">Notes</Private><Reference title="Roles">One spy.</Reference>
    </Council>
  </Board>;
}`;

test('hidden-role pieces work together @phone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const s = await boardsServer();
  try {
    await page.goto(`${s.url}/play/${await s.custom(SOURCE)}?mode=local`);
    const game = page.frameLocator('iframe');
    await expect(game.getByText('Only you know.')).toBeVisible();
    await expect(game.getByRole('status')).toHaveText('Speak.');
    await expect(game.getByText('Only you see this')).toBeVisible();
    await expect(game.getByRole('region', { name: 'Votes so far' })).toHaveCount(0);
    await game.getByText('Roles').click();
    await expect(game.getByText('One spy.')).toBeVisible();
    await game.getByRole('button', { name: /Hide your role/ }).click();
    await expect(game.getByText('Only you know.')).toHaveCount(0);
    await game.getByRole('button', { name: 'Show your role' }).click();

    await game.getByRole('list', { name: 'Players' }).getByRole('button').first().click();
    await game.getByRole('button', { name: 'Suspect' }).click();
    await game.getByRole('button', { name: 'Say it' }).click();
    await expect(game.getByText('Suspects Bot 1')).toBeVisible();
    await game.getByRole('button', { name: 'Reject' }).click();
    await expect(game.getByRole('img', { name: 'voted no' })).toBeVisible({ timeout: 10_000 });
    await expect(game.getByRole('img', { name: /^Revealed: .*no/ })).toBeVisible();

    await game.getByRole('button', { name: 'Stay quiet' }).click();
    await game.getByRole('button', { name: 'Approve' }).click();
    await expect(game.getByRole('img', { name: 'Done' })).toBeVisible({ timeout: 10_000 });
    await game.getByRole('button', { name: 'Show all 2' }).click();
    await expect(game.getByRole('columnheader')).toHaveCount(2);
    await expect(game.getByRole('cell', { name: '4–1' })).toBeVisible();
    expect(
      await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally {
    await s.close();
  }
});
