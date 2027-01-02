// Help for players and the list of games in the phone apps. Bundled with the app,
// so help opens offline too.
import { useState } from 'react';
import {
  APP_PAGES,
  type AppCatalog,
  GUEST_ACTIVE_DAYS,
  GUEST_DAYS,
  GUEST_MAX_DAYS,
  UNHURRIED_DAYS,
} from 'zolvery/platform';
import { useApi } from '../app/api';
import { defineFeature } from '../app/features';
import { plural } from '../app/format';
import { Link, wayBack } from '../app/router';
import { GameIcon, Load, Notice, Page, Row, RowLink, Rows, SearchField, Section } from '../app/ui';
import { BACK } from '../play/layout';
import { Questions } from '../privacy/policy';
import { groups } from './groups';
import './support.css';

const back = () =>
  wayBack(BACK, (path) =>
    path === APP_PAGES.support
      ? 'Support'
      : path === APP_PAGES.account || path === APP_PAGES.terms || path === APP_PAGES.privacy
        ? 'Back'
        : null,
  );

function Support() {
  return (
    <Page narrow title="Support" back={back()}>
      <main className="column privacy support prose" data-replay="show">
        <h2>Help with Zolvery</h2>
        <p>Answers to common questions about playing in your browser or the app.</p>

        <div className="support-contact">
          <Questions
            title="Contact us"
            lead="For help with Zolvery or your account, or to report a problem,"
            otherwise="For help with Zolvery,"
          />
        </div>

        <nav className="support-links" aria-label="More about Zolvery">
          <RowLink to={APP_PAGES.index}>Game index</RowLink>
          <RowLink to={APP_PAGES.terms}>Terms of use</RowLink>
          <RowLink to={APP_PAGES.privacy}>Privacy</RowLink>
        </nav>

        <h3>Playing with friends</h3>
        <p>
          Open a game and choose Multiplayer. Open a table or invite a friend, then send them the
          link. In most games you can play Live, all at the same time, or Turn-based, with up to{' '}
          {UNHURRIED_DAYS} days for each turn.
        </p>
        <p>
          Without an account you can open a casual turn-based table or join a friend's casual table
          as a guest, with just a name. Hosting a live or ranked table needs an account. To share
          one device, choose Pass and play in games that offer it.
        </p>

        <h3>Reporting or blocking a player</h3>
        <p>
          Choose the ⋯ button beside a player at a table, on a leaderboard, or on their profile,
          then choose Report or Block. When you play inside a chat, look in the game's menu. You
          need an account or a guest name to do either.
        </p>
        <p>
          Moderators review reports, and the player you report doesn't learn it was you. Blocking
          hides that player's picture, results, and entries and keeps you apart at tables and in
          invitations. We don't notify them. To undo a block, find them under Blocked players on{' '}
          <Link to={APP_PAGES.account}>your account page</Link>.
        </p>

        <h3>Notifications</h3>
        <p>
          Notifications are off until you turn them on. They tell you about invitations and when
          it's your turn in turn-based games. Turn them on or off on{' '}
          <Link to={APP_PAGES.account}>your account page</Link> or in a turn-based table's settings.
          The app may also have its own switch. You need an account or a guest name first. If you
          sign out and back in on the same device, they come back on.
        </p>
        <p>
          If notifications are blocked, allow them for Zolvery in your phone's settings or your
          browser's settings.
        </p>

        <h3>Deleting your account or guest data</h3>
        <p>
          Open <Link to={APP_PAGES.delete}>account deletion</Link> and sign in if asked. Choose
          Delete account or Delete guest data if you see it, then confirm with Delete permanently.
          This can't be undone. Guests should open that link in the same browser or app they play
          in.
        </p>
        <p>
          We also delete guest data on its own after {GUEST_DAYS} days. Each move at a table moves
          that to {GUEST_ACTIVE_DAYS} days later, up to {GUEST_MAX_DAYS} days after you started.
        </p>

        <h3>A problem with a game</h3>
        <p>
          In games we make, choose Feedback at the top of the game or in its More menu. Tell us what
          went wrong. You can include a screenshot of the page or leave it out.
        </p>
      </main>
    </Page>
  );
}

/** Every game in the catalog, each with the link that opens it in the app or the browser. */
function Index({ catalog }: { catalog: AppCatalog }) {
  const [query, setQuery] = useState('');
  const shown = groups(catalog, query);
  return (
    <>
      <p className="muted">The Zolvery app has {plural(catalog.games.length, 'game')}.</p>
      <SearchField label="Find a game" value={query} onChange={setQuery} />
      {shown.map((group) => (
        <Section key={group.id} title={group.name} aside={group.games.length}>
          <Rows>
            {group.games.map((g) => (
              <Row
                key={g.slug}
                to={g.path}
                icon={<GameIcon src={g.icon} name={g.name} lazy />}
                title={g.name}
                about={g.description}
                detail={location.host + g.path}
              />
            ))}
          </Rows>
        </Section>
      ))}
      {!shown.length && <Notice title="No games found">Try another name.</Notice>}
    </>
  );
}

/** Always the phone apps' catalog, also on the open web, so anyone sees what the apps hold. */
function GameIndex() {
  const catalog = useApi<AppCatalog>('/app/catalog');
  return (
    <Page narrow title="Game index" back={back()}>
      <main className="column privacy support" data-replay="show">
        <h2>All games</h2>
        <Load of={catalog}>
          {(c) =>
            c.games.length ? (
              <Index catalog={c} />
            ) : (
              <Notice title="No games yet">The Zolvery app has no games right now.</Notice>
            )
          }
        </Load>
      </main>
    </Page>
  );
}

const Footer = () => <Link to={APP_PAGES.support}>Support</Link>;
const AccountLink = () => <RowLink to={APP_PAGES.support}>Support</RowLink>;

export default defineFeature({
  routes: [
    { path: APP_PAGES.support, component: Support },
    { path: APP_PAGES.index, component: GameIndex },
  ],
  slots: {
    'home.footer': [{ order: 99, component: Footer }],
    'account.links': [{ order: 99, component: AccountLink }],
  },
});
