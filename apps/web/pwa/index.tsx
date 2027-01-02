import { useEffect, useRef, useState } from 'react';
import { byline } from 'zolvery/browse';
import { useAction } from '../src/app/actions';
import { onUnreachable, useSession } from '../src/app/api';
import { noteRefusal, offersUpgrade, refusedFor, useGate } from '../src/app/entitlements';
import { defineFeature, type GameSlot, type Slots } from '../src/app/features';
import { plural } from '../src/app/format';
import { recall, remember } from '../src/app/memory';
import { Slot } from '../src/app/registry';
import { Link, usePath } from '../src/app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Dialog,
  GameIcon,
  Icon,
  Logo,
  Notice,
  Page,
  Row,
  Rows,
  Section,
  Spinner,
  Toast,
} from '../src/app/ui';
import { BACK } from '../src/play/layout';
import { canPractice, localBlock, playPath } from '../src/play/model';
import { lockedWords, mostKept } from './access';
import {
  applyUpdate,
  followAccess,
  install,
  installed,
  keepRecent,
  library,
  onReach,
  resyncLibrary,
  start,
  syncLibrary,
  usePwa,
} from './client';
import { isFrame, LIMITS, type SavedGame } from './shared';
import { InstallSteps } from './steps';
import './pwa.css';

const LIBRARY_PATH = '/offline';
const POLL_MS = 10_000;

const size = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;

function Overlay() {
  const { offline, refresh } = useSession();
  const { update, games, ready: stored } = usePwa();
  const path = usePath();
  const [later, setLater] = useState(false);
  const [hidden, setHidden] = useState(false);
  const was = useRef(!!offline);
  const from = useRef(path);
  const ready = useRef(stored);
  ready.current = stored;

  useEffect(() => {
    const check = () => void refresh();
    const off = onReach(check);
    let asked = 0;
    const probe = () => {
      if (!ready.current || was.current || Date.now() - asked < 3000) return;
      asked = Date.now();
      check();
    };
    // Most requests bypass the worker, so their failures are a reason to check.
    const unwatch = onUnreachable(probe);
    addEventListener('online', check);
    addEventListener('offline', check);
    return () => {
      off();
      unwatch();
      removeEventListener('online', check);
      removeEventListener('offline', check);
    };
  }, [refresh]);

  useEffect(() => {
    if (was.current && !offline) void syncLibrary();
    was.current = !!offline;
    setHidden(false);
    if (!offline) return;
    let wait = 2000;
    let t: ReturnType<typeof setTimeout>;
    const poll = () => {
      t = setTimeout(async () => {
        await refresh();
        wait = Math.min(wait * 2, POLL_MS);
        if (!stopped) poll();
      }, wait);
    };
    let stopped = false;
    poll();
    const fade = setTimeout(() => setHidden(true), 6000);
    return () => {
      stopped = true;
      clearTimeout(t);
      clearTimeout(fade);
    };
  }, [offline, refresh]);

  // Going home is a safe moment to update.
  useEffect(() => {
    if (update && path === '/' && from.current !== '/') applyUpdate();
    from.current = path;
  }, [path, update]);

  if (update && !later && !offline)
    return (
      <Toast
        close="Later"
        onClose={() => setLater(true)}
        action={
          <Button kind="primary" onClick={applyUpdate}>
            Update
          </Button>
        }
      >
        A new version is ready.
      </Toast>
    );
  if (offline && !hidden)
    return (
      <Toast icon="offline" onClose={() => setHidden(true)}>
        {games.length ? "You're offline. Saved games still work." : "You're offline."}
      </Toast>
    );
  return null;
}

function InstallAction() {
  const { install: how } = usePwa();
  const [help, setHelp] = useState(false);
  if (!how) return null;
  return (
    <>
      <Button onClick={() => (how === 'ios' ? setHelp(true) : void install())}>Install</Button>
      {help && (
        <Dialog title="Install Zolvery" onClose={() => setHelp(false)}>
          <InstallSteps />
        </Dialog>
      )}
    </>
  );
}

/** Whether to mention offline play to someone whose plan lacks it. */
function useOffers() {
  const { actor } = useSession();
  return offersUpgrade(actor, 'game.offline');
}

function Footer({ games: catalog }: Slots['home.footer']) {
  const { ready, games, install: how, locked } = usePwa();
  const { offline } = useSession();
  const offers = useOffers();
  const [dismissed, setDismissed] = useState(() => recall<boolean>('install.dismissed') === true);

  // An installed app should have something to play offline from the start.
  useEffect(() => {
    if (!ready || offline || locked || !installed() || recall('offline.seeded')) return;
    const first = catalog.find((g) => !g.hidden && canPractice(g));
    if (!first) return;
    remember('offline.seeded', true);
    if (!games.length) keepRecent(first.slug);
  }, [ready, offline, locked]);

  if ((!ready && !how) || (offline && !games.length)) return null;
  return (
    <>
      {how && !dismissed && !offline && (
        <div className="pwa-install">
          <Logo size={36} />
          <p>
            <b>Install Zolvery</b>
            <span>{locked ? 'Open it like an app.' : 'Open it like an app and play offline.'}</span>
          </p>
          <InstallAction />
          <Button
            kind="quiet"
            aria-label="Not now"
            onClick={() => {
              remember('install.dismissed', true);
              setDismissed(true);
            }}
          >
            <Icon name="close" />
          </Button>
        </div>
      )}
      {ready && (!locked || offers) && (
        <Link to={LIBRARY_PATH}>
          <Icon name="download" size={14} />
          {offline
            ? 'Manage offline games'
            : games.length
              ? `${plural(games.length, 'game')} saved for offline`
              : 'Offline games'}
        </Link>
      )}
    </>
  );
}

function Keep({ game }: GameSlot) {
  const { ready, games, locked } = usePwa();
  const gate = useGate('game.offline');
  const { busy, error, setError, run } = useAction();
  if (!ready || game.hidden || localBlock(game) || !isFrame(game.frame)) return null;
  if (locked)
    return gate.shown && gate.locked ? (
      <>
        <BarButton
          icon="download"
          label="Save offline"
          title="Keep this game on this device"
          aria-haspopup="dialog"
          onClick={gate.ask}
        />
        {gate.offer && <Slot name="upgrade" props={gate.offer} />}
      </>
    ) : null;
  const kept = games.some((g) => g.kept && g.game.slug === game.slug);
  const toggle = () =>
    run(async () => {
      const most = mostKept();
      const full = !kept && games.filter((g) => g.kept).length >= most;
      await library({ type: 'save', slug: game.slug, keep: !kept, most }).catch((e: Error) => {
        if (full) noteRefusal(e.message, 'game.saved');
        throw e;
      });
      if (!kept) void navigator.storage?.persist?.().catch(() => {});
    });
  return (
    <>
      <BarButton
        icon={kept ? 'check' : 'download'}
        label={busy ? 'Saving' : kept ? 'Saved' : 'Save offline'}
        title={kept ? 'Stop keeping this game offline' : 'Keep this game on this device'}
        aria-pressed={kept}
        disabled={busy}
        onClick={toggle}
      />
      {error && (
        <Dialog title="Couldn't save this game" onClose={() => setError(null)}>
          <p className="muted">
            {error}
            {refusedFor(error) && (
              <Slot name="upgrade" props={{ action: 'game.saved', as: 'after', optional: true }} />
            )}
          </p>
          <ButtonLink to={LIBRARY_PATH} kind="secondary">
            Manage offline games
          </ButtonLink>
        </Dialog>
      )}
    </>
  );
}

function SavedList({ title, games, aside }: { title: string; games: SavedGame[]; aside: string }) {
  if (!games.length) return null;
  return (
    <Section title={title} aside={aside}>
      <Rows>
        {games.map(({ game }) => (
          <Row
            key={game.slug}
            to={playPath(game.slug)}
            icon={<GameIcon src={game.icon} name={game.manifest.name} />}
            title={game.manifest.name}
            detail={byline(game)}
            actions={
              <Button
                kind="quiet"
                aria-label={`Remove ${game.manifest.name}`}
                onClick={() => library({ type: 'remove', slug: game.slug }).catch(() => {})}
              >
                Remove
              </Button>
            }
          />
        ))}
      </Rows>
    </Section>
  );
}

function Library() {
  const { ready, games, install: how, locked } = usePwa();
  const { offline } = useSession();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (ready && !offline) resyncLibrary();
  }, [ready, offline, locked]);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 4000);
    return () => clearTimeout(t);
  }, []);
  const kept = games.filter((g) => g.kept);
  const recent = games.filter((g) => !g.kept);
  const total = games.reduce((n, g) => n + g.bytes, 0);
  const shut = (
    <Notice
      title="Play offline"
      action={
        <ButtonLink kind="secondary" to="/">
          See all games
        </ButtonLink>
      }
    >
      {locked && lockedWords(locked)}
    </Notice>
  );

  return (
    <Page narrow title="Offline games" back={BACK}>
      {!ready ? (
        waited ? (
          <Notice title="Offline play isn't available">
            This browser can't store games. Try another browser, or leave private browsing.
          </Notice>
        ) : (
          <Spinner />
        )
      ) : locked ? (
        offline ? (
          shut
        ) : (
          <Slot name="upgrade" props={{ action: 'game.offline', as: 'page', otherwise: shut }} />
        )
      ) : !games.length ? (
        <Notice title="No games saved yet" action={<ButtonLink to="/">See all games</ButtonLink>}>
          Games you play are kept on this device. Choose Save offline on a game to keep it for good.
        </Notice>
      ) : (
        <main className="column">
          <p className="muted">
            These games work without a connection and use {size(total)} on this device. Scores from
            offline games aren't ranked.
          </p>
          <SavedList title="Saved" games={kept} aside={`${kept.length} of ${mostKept()}`} />
          {kept.length >= mostKept() && (
            <Slot name="upgrade" props={{ action: 'game.saved', as: 'card', optional: true }} />
          )}
          <SavedList
            title="Recently played"
            games={recent}
            aside={`The last ${LIMITS.recent} are kept`}
          />
          {how && (
            <div className="pwa-install">
              <Logo size={36} />
              <p>
                <b>Install Zolvery</b>
                <span>Open your saved games like an app.</span>
              </p>
              <InstallAction />
            </div>
          )}
        </main>
      )}
    </Page>
  );
}

start();

export default defineFeature({
  routes: [{ path: LIBRARY_PATH, component: Library }],
  session: (s) => {
    if (!s.offline) followAccess(s.actor);
  },
  slots: {
    'app.overlay': [{ component: Overlay }],
    'home.footer': [{ component: Footer }],
    'setup.actions': [{ component: Keep }],
  },
});
