// Website analytics through PostHog. See apps/server/src/analytics/README.md.
import { useEffect } from 'react';
import { isPublic } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { followPlay, noise } from '../app/progress';
import { usePath } from '../app/router';
import { OPEN_WEB } from '../app/shell';
import { Section, SwitchRow } from '../app/ui';
import { ASKS, Prompt, QUIET } from './prompt';
import { begin, decide, learn, listen, tell, useStanding } from './state';
import './analytics.css';

// Automated browsers, such as tests and those that render previews, stay out.
const offered = OPEN_WEB && !navigator.webdriver;
if (offered) listen();

function Overlay() {
  const { analytics, actor, offline } = useSession();
  const path = usePath();
  const now = useStanding();
  useEffect(() => {
    if (analytics && !offline) begin(analytics, actor);
  }, [analytics, offline, actor]);
  if (!now?.prompt) return null;
  const ask = now.prompt === 'ask';
  if (ask ? !ASKS.test(path) : QUIET.test(path)) return null;
  return <Prompt ask={ask} />;
}

function Choice() {
  const now = useStanding();
  if (!now) return null;
  return (
    <div className="options analytics-choice">
      <SwitchRow
        label="Help improve Zolvery"
        hint="We use anonymous usage data to make Zolvery better. Applies to this browser only."
        on={now.on}
        onChange={(on) => decide(on ? 'on' : 'off')}
      />
    </div>
  );
}

function AccountSection() {
  if (!useStanding()) return null;
  return (
    <Section title="Privacy">
      <Choice />
    </Section>
  );
}

function Privacy({ analytics, webTelemetry }: Slots['privacy.section']) {
  useEffect(() => {
    if (analytics && location.hash === '#analytics')
      document.getElementById('analytics')?.scrollIntoView();
  }, [analytics]);
  if (!analytics) return null;
  return (
    <>
      <h3 id="analytics">Website analytics</h3>
      <p>
        On the website we use a service called PostHog to learn which pages and games people use and
        to find problems.{' '}
        {analytics === 'ask'
          ? 'It stays off until you allow it.'
          : 'In the United States it starts on and we tell you so on your first visit. Elsewhere it stays off until you allow it. Your browser works out which applies from its time zone.'}{' '}
        If your browser is set to tell websites not to track you (Global Privacy Control or Do Not
        Track), it stays off unless you turn it on yourself. The Zolvery app and games embedded in
        other sites never use it.
      </p>
      {offered && <Choice />}
      <p>While it's on, your browser sends PostHog:</p>
      <ul>
        <li>
          The pages you open, when, how long you stay, and how far you scroll. Pages for games in
          the public catalog say which game it is. Other pages are named only by their kind, such as
          a table or a profile, without the part of the address that identifies a person, table,
          invitation, or private game. We also keep the name of the site that sent you and any label
          in the link that says which post or ad brought you here, such as utm_source.
        </li>
        <li>
          When a visit begins and ends, how many visits this browser has made, how many days passed
          since the last one, and how many pages and games you opened.
        </li>
        <li>
          Which public games you start, finish, or leave early, how you played, such as on your own
          or the daily game, and whether a game failed. This includes the kind of game, such as its
          category and whether it has a leaderboard, who you played against in general terms, such
          as computer players or other people, whether an online game was live or turn-based, how
          long you played, how many moves you made, how quickly the game responded, and whether you
          won, lost, or drew. Your moves, scores, and the names of other players aren't included.
        </li>
        <li>
          When we ask whether you liked a game, whether you answered or skipped, and whether you
          liked or disliked a game you rated.
        </li>
        <li>
          Some things you do, such as opening or joining a table, looking for players, sending a
          friend request, sharing or copying a link, starting to make a game, or opening checkout.
          We also note which categories and filters you browse and whether you searched, but never
          what you typed, and when a request to our server failed.
        </li>
        <li>
          Where you click on public pages, such as the home page and game pages, including whether
          it was a button or a link and where a link led, without the text of what you clicked.
        </li>
        <li>
          Problems on the website and how quickly pages load. Before a message about a problem
          leaves your browser, we remove web addresses, email addresses, quoted text, and long
          numbers and identifiers from it.
        </li>
        {webTelemetry && (
          <li>
            On some visits, totals of how often you open each kind of page and use each part of
            Zolvery, how many games you play each way, how long pages, games, moves, and requests to
            our server take, and how many problems happen. These totals don't name a game and don't
            carry the random code described below.
          </li>
        )}
        <li>
          Your browser, operating system, type of device, screen size, language, time zone, and
          rough connection speed, whether Zolvery is installed as an app from your browser, whether
          you're signed in or playing as a guest, and which plan you have, such as Free or Pro.
        </li>
      </ul>
      <p>
        We may also record some visits to public pages, such as the home page and the pages around
        public games, so we can see where people get stuck. Recordings show the layout, scrolling,
        mouse movement, and clicks. Everything you type is hidden, and so is text on the page apart
        from shared parts such as menus, buttons, settings for a game, and the names and
        descriptions of public games. Profile pictures, your favorites, your recent games and
        results, search results, and the inside of games are left out or hidden. We don't record
        your account, sign-in, profiles, tables, invitations, or the pages where you make games.
      </p>
      <p>
        Your browser keeps a random code for this, so visits from the same browser go together,
        along with when it first and last visited and how often. We don't give PostHog your name,
        email, or account identifier, and PostHog builds no profile of you. Signing out replaces the
        code. PostHog receives your IP address when your browser connects to it and may store it
        with what it receives. We ask PostHog not to work out your location from it. We use all of
        this only to understand and improve Zolvery.
      </p>
      <p>
        PostHog keeps recordings for up to 30 days and the rest for up to a year. Because none of it
        is tied to your account, deleting your account doesn't remove it sooner. You can turn this
        off at any time with the switch on this page or on your account page. That stops your
        browser from sending more and deletes what it kept for this. Your browser remembers your
        choice.
      </p>
    </>
  );
}

export default defineFeature({
  ...(offered
    ? {
        watch(game, mode, actor, seated) {
          const table = seated?.table;
          learn(`/games/${game.slug}`, game);
          if (!(actor || table) || !isPublic(game)) return null;
          const about = { game: game.slug, mode };
          let failed = false;
          let since: number | undefined;
          return {
            begin() {
              since = performance.now();
            },
            open(host) {
              tell((c) => c.play({ kind: 'open', game, mode, host, since, table }));
              const off = followPlay(host, (kind) => {
                const seen = host.get();
                tell((c) => c.play({ kind, host, seen }));
              });
              return () => {
                off?.();
                tell((c) => c.play({ kind: 'closed', host }));
              };
            },
            fail(source, error) {
              if (failed || noise(error)) return;
              failed = true;
              tell((c) => c.fail(error, { ...about, source, game_version: game.version }));
            },
          };
        },
      }
    : {}),
  slots: {
    ...(offered
      ? {
          'app.overlay': [{ component: Overlay }],
          'account.section': [{ order: -15, component: AccountSection }],
        }
      : {}),
    'privacy.section': [{ order: 8, component: Privacy }],
  },
});
