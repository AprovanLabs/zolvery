// Website analytics through PostHog. See apps/server/src/analytics/README.md.
import { useEffect } from 'react';
import { hasAccount, isPublic } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { followPlay, noise } from '../app/progress';
import { Link, usePath } from '../app/router';
import { OPEN_WEB } from '../app/shell';
import { Button, Section, SwitchRow } from '../app/ui';
import { begin, decide, learn, listen, tell, useStanding } from './state';
import './analytics.css';

// Automated browsers, such as tests and those that render previews, stay out.
const offered = OPEN_WEB && !navigator.webdriver;
if (offered) listen();

/** Pages where a question would get in the way, or where the switch is already shown. */
const QUIET = /^\/(privacy|signin|welcome|widget|chat|embed|table|invite|join)(\/|$)/;

function Overlay() {
  const { analytics, actor, offline } = useSession();
  const path = usePath();
  const now = useStanding();
  const signedIn = hasAccount(actor);
  useEffect(() => {
    if (analytics && !offline) begin(analytics, actor.id, signedIn);
  }, [analytics, offline, actor.id, signedIn]);
  if (!now?.prompt || QUIET.test(path)) return null;
  const ask = now.prompt === 'ask';
  const what = analytics?.replay
    ? 'which games people play, record visits with personal details hidden, and find errors'
    : 'which games people play and find errors';
  return (
    <aside
      className="analytics-ask"
      aria-label="Website analytics"
      data-replay="show"
      data-waits={ask || undefined}
    >
      <div>
        <h2>{ask ? 'Help us improve Zolvery?' : 'We measure visits to improve Zolvery'}</h2>
        <p>
          {ask ? 'Allow us to see ' : 'We look at '}
          {what}. Nothing is tied to your name or account.{' '}
          <Link to="/privacy#analytics">Learn more</Link>
        </p>
      </div>
      <div className="actions-even">
        <Button onClick={() => decide('off')}>{ask ? 'No thanks' : 'Turn off'}</Button>
        <Button onClick={() => decide('on')}>{ask ? 'Allow' : 'OK'}</Button>
      </div>
    </aside>
  );
}

function Choice() {
  const now = useStanding();
  if (!now) return null;
  return (
    <div className="options analytics-choice">
      <SwitchRow
        label="Share website analytics"
        hint="Applies to this browser. Turning it off stops it right away."
        on={now.on}
        onChange={(on) => decide(on ? 'on' : 'off')}
      />
    </div>
  );
}

function AccountSection() {
  if (!useStanding()) return null;
  return (
    <Section title="Analytics">
      <Choice />
    </Section>
  );
}

function Privacy({ analytics }: Slots['privacy.section']) {
  useEffect(() => {
    if (analytics && location.hash === '#analytics')
      document.getElementById('analytics')?.scrollIntoView();
  }, [analytics]);
  if (!analytics) return null;
  return (
    <>
      <h3 id="analytics">Website analytics</h3>
      <p>
        On the website we use PostHog, an analytics service, to learn which pages and games people
        use and to find problems.{' '}
        {analytics === 'ask'
          ? 'It stays off until you allow it.'
          : 'In the United States it starts on and we tell you so on your first visit. Elsewhere it stays off until you allow it. Your browser works out which applies from its time zone.'}{' '}
        If your browser sends a Global Privacy Control or Do Not Track signal, it stays off unless
        you turn it on yourself. The Zolvery app and games embedded in other sites never use it.
      </p>
      {offered && <Choice />}
      <p>While it's on, your browser sends PostHog:</p>
      <ul>
        <li>
          The pages you open, when, how long you stay, and how far you scroll. Pages for games in
          the public catalog say which game it is. Other pages are named only by their kind, such as
          a table or a profile, without the part of the address that identifies a person, table,
          invitation, or private game. We also keep campaign labels in a link, such as utm_source,
          and the name of the site that sent you.
        </li>
        <li>
          Which public games you start and finish, how you played, such as on your own or the daily
          game, and whether a game failed. Your moves and scores aren't included.
        </li>
        <li>
          Where you click on public pages, such as the home page and game pages, including which
          kind of control it was and where a link led, without the text of what you clicked.
        </li>
        <li>
          Errors in the website and how quickly pages load. Before an error message leaves your
          browser, we remove addresses, email addresses, quoted text, and long numbers and
          identifiers from it.
        </li>
        <li>
          Your browser, operating system, type of device, screen size, language, and time zone, and
          whether you're signed in.
        </li>
      </ul>
      <p>
        We may also record some visits to public pages, such as the home page and the pages around
        public games, so we can see where people get stuck. Recordings show the layout, scrolling,
        pointer movement, and clicks. Everything you type is hidden, and so is text on the page
        apart from shared parts such as menus, buttons, settings for a game, and the names and
        descriptions of public games. Profile pictures, your favorites, your recent games and
        results, search results, and the inside of games are left out or hidden. We don't record
        your account, sign-in, profiles, tables, invitations, or the editor.
      </p>
      <p>
        Your browser keeps a random identifier for this, so visits from the same browser go
        together. We don't give PostHog your name, email, or account identifier, and PostHog builds
        no profile of you. Signing out replaces the identifier. PostHog receives your IP address
        when your browser connects to it and may store it with what it receives. We ask PostHog not
        to work out your location from it. We use all of this only to understand and improve
        Zolvery.
      </p>
      <p>
        PostHog keeps recordings for up to 30 days and the rest for up to a year. Because none of it
        is tied to your account, deleting your account doesn't remove it sooner. You can turn
        analytics off at any time with the switch on this page or on your account page. That stops
        your browser from sending more and deletes the identifier it kept. Your browser remembers
        your choice.
      </p>
    </>
  );
}

export default defineFeature({
  ...(offered
    ? {
        watch(game, mode, actor) {
          learn(`/games/${game.slug}`, game);
          if (!actor || !isPublic(game)) return null;
          const about = { game: game.slug, mode };
          let failed = false;
          return {
            open: (host) =>
              followPlay(host, (kind) =>
                tell((c) =>
                  c.track(
                    { start: 'game started', resume: 'game resumed', finish: 'game finished' }[
                      kind
                    ],
                    about,
                  ),
                ),
              ),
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
