import { useEffect, useRef, useState } from 'react';
import { onUnreachable, useSession } from '../src/app/api';
import { defineFeature, type GameSlot, type Slots } from '../src/app/features';
import { Link, usePath } from '../src/app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Dialog,
  GameIcon,
  Icon,
  Notice,
  Page,
  Section,
  Spinner,
} from '../src/app/ui';
import { BACK } from '../src/play/layout';
import { recall, remember } from '../src/play/memory';
import { canPractice, localBlock, playPath } from '../src/play/model';
import {
  applyUpdate,
  install,
  installed,
  keepRecent,
  library,
  onReach,
  start,
  syncLibrary,
  usePwa,
} from './client';
import { LIMITS, type SavedGame } from './shared';
import './pwa.css';

const LIBRARY_PATH = '/offline';
const POLL_MS = 10_000;

const size = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
const count = (n: number) => (n === 1 ? '1 game' : `${n} games`);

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
      <div className="pwa-toast" role="status">
        <span>A new version is ready.</span>
        <Button kind="primary" onClick={applyUpdate}>
          Update
        </Button>
        <Button kind="quiet" aria-label="Later" onClick={() => setLater(true)}>
          <Icon name="close" />
        </Button>
      </div>
    );
  if (offline && !hidden)
    return (
      <div className="pwa-toast" role="status">
        <Icon name="offline" />
        <span>{games.length ? "You're offline. Saved games still work." : "You're offline."}</span>
        <Button kind="quiet" aria-label="Dismiss" onClick={() => setHidden(true)}>
          <Icon name="close" />
        </Button>
      </div>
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
          <ol className="pwa-steps">
            <li>Tap the Share button in your browser.</li>
            <li>Choose Add to Home Screen.</li>
            <li>Tap Add.</li>
          </ol>
        </Dialog>
      )}
    </>
  );
}

function Footer({ games: catalog }: Slots['home.footer']) {
  const { ready, games, install: how } = usePwa();
  const { offline } = useSession();
  const [dismissed, setDismissed] = useState(() => recall<boolean>('install.dismissed') === true);

  // An installed app should have something to play offline from the start.
  useEffect(() => {
    if (!ready || offline || !installed() || recall('offline.seeded')) return;
    const first = catalog.find((g) => !g.hidden && canPractice(g));
    if (!first) return;
    remember('offline.seeded', true);
    if (!games.length) keepRecent(first.slug);
  }, [ready, offline]);

  if ((!ready && !how) || (offline && !games.length)) return null;
  return (
    <footer className="pwa-foot">
      {how && !dismissed && !offline && (
        <div className="pwa-install">
          <img src="/logo.png" width={36} height={36} alt="" />
          <p>
            <b>Install Zolvery</b>
            <span>Open it like an app and play offline.</span>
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
      {ready && (
        <Link to={LIBRARY_PATH} className="pwa-link">
          <Icon name="download" size={14} />
          {offline
            ? 'Manage offline games'
            : games.length
              ? `${count(games.length)} saved for offline`
              : 'Offline games'}
        </Link>
      )}
    </footer>
  );
}

function Keep({ game }: GameSlot) {
  const { ready, games } = usePwa();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!ready || game.hidden || localBlock(game) || !game.frame.startsWith('/f/')) return null;
  const kept = games.some((g) => g.kept && g.game.slug === game.slug);
  const toggle = async () => {
    setBusy(true);
    try {
      await library({ type: 'save', slug: game.slug, keep: !kept });
      if (!kept) void navigator.storage?.persist?.().catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
      <BarButton
        icon={kept ? 'check' : 'download'}
        label={busy ? 'Saving' : kept ? 'Saved' : 'Save offline'}
        aria-pressed={kept}
        disabled={busy}
        onClick={toggle}
      />
      {error && (
        <Dialog title="Couldn't save this game" onClose={() => setError('')}>
          <p className="pwa-note">{error}</p>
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
      <ul className="pwa-list">
        {games.map(({ game, bytes }) => (
          <li key={game.slug}>
            <Link to={playPath(game.slug)}>
              <GameIcon src={game.icon} />
              <span>
                {game.manifest.name}
                <small>{size(bytes)}</small>
              </span>
            </Link>
            <Button
              kind="quiet"
              aria-label={`Remove ${game.manifest.name}`}
              onClick={() => library({ type: 'remove', slug: game.slug }).catch(() => {})}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Library() {
  const { ready, games, install: how } = usePwa();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 4000);
    return () => clearTimeout(t);
  }, []);
  const kept = games.filter((g) => g.kept);
  const recent = games.filter((g) => !g.kept);
  const total = games.reduce((n, g) => n + g.bytes, 0);

  return (
    <Page title="Offline games" back={BACK}>
      {!ready ? (
        waited ? (
          <Notice title="Offline play isn't available">
            This browser can't store games. Try another browser, or leave private browsing.
          </Notice>
        ) : (
          <Spinner />
        )
      ) : !games.length ? (
        <Notice title="No games saved yet" action={<ButtonLink to="/">See all games</ButtonLink>}>
          Games you play are kept on this device. Choose Save offline on a game to keep it for good.
        </Notice>
      ) : (
        <main className="pwa-page">
          <p className="pwa-note">
            These games work without a connection and use {size(total)} on this device. Scores from
            offline games aren't ranked.
          </p>
          <SavedList title="Saved" games={kept} aside={`${kept.length} of ${LIMITS.kept}`} />
          <SavedList
            title="Recently played"
            games={recent}
            aside={`The last ${LIMITS.recent} are kept`}
          />
          {how && (
            <div className="pwa-install">
              <img src="/logo.png" width={36} height={36} alt="" />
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
  slots: {
    'app.overlay': [{ component: Overlay }],
    'home.footer': [{ component: Footer }],
    'game.actions': [{ order: 100, component: Keep }],
  },
});
