// Today's game on the setup screen.
import { useEffect } from 'react';
import { hasAccount, isJudged, signInPath, type Today } from 'zolvery/platform';
import { cadenceOf, entersVote, type Manifest } from 'zolvery/runtime';
import { api, useLoad, useSession } from '../app/api';
import { CADENCE, plural } from '../app/format';
import type { EntryProps } from '../app/sources';
import { Button, ButtonLink, Section } from '../app/ui';
import { DayLeft } from '../play/layout';
import { playPath } from '../play/model';
import { dailyOutcome } from './format';

function describe(m: Manifest, member: boolean) {
  const n = m.daily?.attempts ?? 1;
  const tries = n === 1 ? 'One attempt.' : `${plural(n, 'attempt')}.`;
  const judged = m.boards.find(isJudged);
  if (judged && entersVote(m)) {
    const { style, judging } = judged.votes;
    const cadence = cadenceOf(m);
    const span = CADENCE[cadence].now;
    if (style === 'play' && (judged.period === 'week' || judged.period === 'month'))
      return `${member ? 'Try what others made' : 'Try a few examples'} each day, and enter one of your own a ${judged.period}.`;
    if (style === 'play')
      return member
        ? 'Try what others made, then make your own.'
        : 'Try a few examples and make your own.';
    if (!member)
      return `The same prompt for everyone ${span}. Your entry stays private until you join.`;
    if (style === 'split') return 'Write your own, then answer what others wrote.';
    if (judging?.after) return 'Make your entry. Judging starts once entries close.';
    return cadence !== 'day'
      ? `One entry a ${cadence}. Make yours, then judge what others made.`
      : 'Make your entry, then judge what others made.';
  }
  if (entersVote(m))
    return member
      ? 'Make your entry, then vote on what others made.'
      : 'The same prompt for everyone today. Your entry stays private.';
  return `The same game for everyone today. ${tries}`;
}

export function TodayCard({ game, offered, primary, lead, open }: EntryProps) {
  const { actor, signIn, day } = useSession();
  const { manifest, slug } = game;
  const loaded = useLoad(`${slug}:${actor.id}:${day}`, () =>
    api<Today>(`/games/${encodeURIComponent(slug)}/today`),
  );
  const today = loaded.status === 'ready' ? loaded.data : null;
  const match = today?.match ?? null;
  const left = today ? Math.max(0, today.attempts - today.used) : 0;
  const going = match?.status === 'open';
  const over = !!match && !going;
  const spent = over && !left;
  const missing = !!today && !today.available && !match;
  const can = offered && !spent && !missing;
  useEffect(() => lead(can), [can]);

  // Whoever isn't hidden and may not play needs an account.
  if (!offered && (actor.hidden || !signIn)) return null;
  const kind = primary ? 'primary' : 'secondary';
  const cadence = cadenceOf(manifest);
  const w = CADENCE[cadence];
  return (
    <Section
      title={`${w.Own} game`}
      aside={
        <>
          <DayLeft cadence={cadence} /> left
        </>
      }
    >
      <div className="card today">
        {missing ? (
          <p className="muted">
            Nothing to play {w.now}. Come back {w.next} for a new one.
          </p>
        ) : !offered ? (
          <>
            <p className="muted">{describe(manifest, true)}</p>
            <ButtonLink kind={kind} to={signInPath(playPath(slug, 'daily'))}>
              {manifest.boards.length ? 'Sign in to compete' : 'Sign in to play'}
            </ButtonLink>
          </>
        ) : (
          <>
            {over ? (
              <div className="today-done">
                <b>
                  {match.status === 'closed' ? 'Ended early' : dailyOutcome(match.result, manifest)}
                </b>
                <span className="muted">
                  {left ? `${plural(left, 'attempt')} left` : `Done for ${w.now}`}
                </span>
              </div>
            ) : (
              <p className="muted">
                {going ? 'You have a game in progress.' : describe(manifest, hasAccount(actor))}
              </p>
            )}
            {over && left > 0 && (
              <Button kind={kind} onClick={() => open(true)}>
                Try again
              </Button>
            )}
            <Button kind={over ? 'secondary' : kind} onClick={() => open()}>
              {going ? `Continue ${w.own} game` : over ? 'See your result' : `Play ${w.own} game`}
            </Button>
          </>
        )}
      </div>
    </Section>
  );
}
