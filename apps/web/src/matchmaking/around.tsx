// Finding players as the rest of the app shows it: ways in, and news while waiting.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  MATCHMAKING_LIMITS as L,
  MATCHMAKING_PATH,
  type MatchOffer,
  type MatchSearch,
  matchmakingPath,
  playerCount,
  tablePath,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import type { Slots } from '../app/features';
import { names } from '../app/format';
import { host } from '../app/host';
import { leaves } from '../app/motion';
import { Link, navigate, usePath } from '../app/router';
import { cue } from '../app/sound';
import { Button, ButtonLink, Dialog, GameIcon, Icon, Meter, Problem, Stir, Toast } from '../app/ui';
import { ResumeList, ResumeRow } from '../play/resume';
import { myTables } from '../table/parts';
import { clock, ENDS, looking } from './model';
import {
  agreed,
  answer,
  atOnce,
  leave,
  markSeen,
  seen,
  useFollow,
  useSearchHeld,
  useSeeker,
} from './store';
import './matchmaking.css';

type State<K extends MatchSearch['state']['kind']> = Extract<MatchSearch['state'], { kind: K }>;

/** The time now, renewed every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** A way in from the home page and the list of tables. */
export function Entry() {
  const { search } = useSearchHeld(useSeeker());
  const s = search?.state;
  const [title, about] =
    s?.kind === 'waiting'
      ? ['Looking for players', s.others ? looking(s.others) : 'Nobody else is looking yet']
      : s?.kind === 'offer'
        ? [`Players found for ${s.offer.game.title}`, 'Accept to start playing']
        : ['Find players', 'No one to play with? Get matched with other players.'];
  return (
    <ResumeList label="Find players" replay="show">
      <ResumeRow
        to={MATCHMAKING_PATH}
        icon="people"
        title={title}
        about={[about]}
        primary={s?.kind === 'offer'}
      />
    </ResumeList>
  );
}

/** A way in from one game's setup. */
export function FromGame({ game, pace, ranked }: Slots['setup.lobby']) {
  const { search } = useSearchHeld(useSeeker());
  const kind = search?.state.kind;
  const busy = kind === 'waiting' || kind === 'offer';
  return (
    <ButtonLink
      kind="secondary"
      to={busy ? MATCHMAKING_PATH : matchmakingPath(game.slug, { pace, ranked })}
    >
      <Icon name="search" />
      {busy ? 'Back to finding players' : 'Find players'}
    </ButtonLink>
  );
}

/** Asks whether to play the match found. */
export function Offer({ offer, at }: { offer: MatchOffer; at: number }) {
  const now = useNow(250);
  const { busy, error, run } = useAction();
  const left = Math.max(0, offer.leftMs - Math.max(0, now - at));
  const secs = Math.ceil(left / 1000);
  const rest = offer.players - offer.ready;
  const say = (accept: boolean) => void run(() => answer(offer.id, accept));
  return (
    <div className="seek-offer">
      <header>
        <GameIcon src={offer.game.icon} name={offer.game.title} size={88} />
        <h2>{offer.game.title}</h2>
        <p>
          {offer.realtime
            ? `${playerCount(offer.players)}, real-time. Stay until the end.`
            : `${playerCount(offer.players)}, live${offer.ranked ? ', ranked' : ''}`}
        </p>
      </header>
      <ol className="seek-seats" aria-label={`${offer.ready} of ${offer.players} ready`}>
        {Array.from({ length: offer.players }, (_, i) => (
          <li key={i} data-ready={i < offer.ready || undefined}>
            <Icon name={i < offer.ready ? 'check' : 'person'} size={16} />
          </li>
        ))}
      </ol>
      <p className="seek-ready" role="status">
        {offer.accepted
          ? `Waiting for ${rest === 1 ? '1 more player' : `${rest} more players`}`
          : offer.ready
            ? `${offer.ready} of ${offer.players} ready`
            : 'Accept to start the game'}
      </p>
      <div className="seek-timer unselectable">
        <Meter value={left} max={L.acceptMs} />
        <span aria-hidden="true">{secs}s</span>
        <span className="sr-only">
          {offer.accepted ? '' : `You have ${Math.round(L.acceptMs / 1000)} seconds to accept.`}
        </span>
      </div>
      <Problem>{error}</Problem>
      <div className="seek-answer">
        <Button kind="primary" disabled={busy || offer.accepted || !left} onClick={() => say(true)}>
          {offer.accepted ? (
            <>
              <Icon name="check" />
              Accepted
            </>
          ) : (
            'Accept'
          )}
        </Button>
        <Button kind="quiet" disabled={busy} onClick={() => say(false)}>
          {offer.accepted ? 'Cancel' : 'Decline'}
        </Button>
      </div>
    </div>
  );
}

/** Opens a matched table. */
export function goPlay(table: string, replace = false) {
  markSeen(table);
  myTables.refresh();
  navigate(tablePath(table), replace);
}

function Waiting({ s, at }: { s: State<'waiting'>; at: number }) {
  const now = useNow();
  const { busy, error, run } = useAction();
  return (
    <aside ref={leaves} className="seek-pill unselectable" aria-label="Finding players">
      <Link to={MATCHMAKING_PATH}>
        <Stir />
        <span>{error ?? (s.again ? 'Still looking' : 'Finding players')}</span>
        <time>{clock(s.waitedMs + Math.max(0, now - at))}</time>
      </Link>
      <button
        type="button"
        aria-label="Stop looking"
        title="Stop looking"
        disabled={busy}
        onClick={() => void run(leave)}
      >
        <Icon name="close" size={14} />
      </button>
    </aside>
  );
}

function Found({ s }: { s: State<'matched'> }) {
  return (
    <aside ref={leaves} className="table-toast seek-found" aria-label="Players found">
      <GameIcon src={s.game.icon} name={s.game.title} size={36} />
      <p role="status">
        <b>{s.game.title}</b> is ready
        <small>With {names(s.others.map((p) => p.name))}</small>
      </p>
      <Button kind="primary" onClick={() => goPlay(s.table)}>
        Play
      </Button>
      <Button
        kind="quiet"
        className="bar-btn"
        aria-label="Dismiss"
        onClick={() => markSeen(s.table)}
      >
        <Icon name="close" />
      </Button>
    </aside>
  );
}

/** Names the news in a hidden tab's title. */
function useTitle(news: string | null) {
  useEffect(() => {
    if (!news) return;
    let was: string | null = null;
    const show = () => {
      if (document.hidden && was === null) {
        was = document.title;
        document.title = news;
      } else if (!document.hidden && was !== null) {
        if (document.title === news) document.title = was;
        was = null;
      }
    };
    show();
    document.addEventListener('visibilitychange', show);
    return () => {
      document.removeEventListener('visibilitychange', show);
      if (was !== null && document.title === news) document.title = was;
    };
  }, [news]);
}

/** Follows the search on every page and tells the player what came of it. */
export function Follow({ who }: { who: string }) {
  useFollow(who);
  const { search, at } = useSearchHeld(who);
  const path = usePath();
  const s = search?.state;
  const before = useRef<MatchSearch['state'] | null>(null);
  const [folded, setFolded] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const here = path === MATCHMAKING_PATH;

  useEffect(() => {
    if (!s) return;
    const was = before.current;
    before.current = s;
    const awaited =
      was?.kind === 'waiting' ||
      was?.kind === 'offer' ||
      (s.kind === 'matched' &&
        atOnce === s.table &&
        !(was?.kind === 'matched' && was.table === s.table));
    if (s.kind === 'offer' && (was?.kind !== 'offer' || was.offer.id !== s.offer.id)) {
      cue('turn');
      host.feel?.('success');
      setTold(null);
    } else if (s.kind === 'matched') {
      if (location.pathname === tablePath(s.table)) return markSeen(s.table);
      if (!awaited) return;
      myTables.refresh();
      const yes = was?.kind === 'offer' && (was.offer.accepted || agreed === was.offer.id);
      if (yes || (location.pathname === MATCHMAKING_PATH && !host.root)) {
        if (!yes) cue('turn');
        goPlay(s.table, location.pathname === MATCHMAKING_PATH);
      } else cue('turn');
    } else if (was?.kind === 'matched' && s.kind === 'waiting' && s.again) {
      myTables.refresh();
      if (location.pathname === tablePath(was.table)) navigate(MATCHMAKING_PATH, true);
      else setTold("That match didn't happen. You kept your place in line.");
    } else if (s.kind === 'idle' && s.ended && (awaited || was?.kind === 'matched'))
      setTold(ENDS[s.ended]);
    else if (s.kind === 'waiting' && s.again && was?.kind === 'offer')
      setTold("That match didn't happen. You kept your place in line.");
  }, [s]);
  useEffect(() => {
    if (s?.kind === 'matched' && path === tablePath(s.table)) markSeen(s.table);
  }, [s, path]);

  useTitle(
    s?.kind === 'offer' && !s.offer.accepted
      ? `Players found for ${s.offer.game.title}`
      : s?.kind === 'matched' && !seen(s.table)
        ? `${s.game.title} is ready`
        : null,
  );

  const live =
    (s?.kind === 'waiting' || s?.kind === 'offer') && search?.wishes?.pace !== 'unhurried';
  const reminds = live && !here && path !== '/';
  // Holds room under a game while the reminder, or the offer after it, is up.
  useLayoutEffect(() => {
    if (!reminds) return;
    const root = document.documentElement;
    root.setAttribute('data-seeking', '');
    dispatchEvent(new Event('resize'));
    return () => {
      root.removeAttribute('data-seeking');
      dispatchEvent(new Event('resize'));
    };
  }, [reminds]);

  if (!s || here) return null;
  if (s.kind === 'offer') {
    const { offer } = s;
    if (folded === offer.id)
      return (
        <aside ref={leaves} className="seek-pill" data-strong aria-label="Players found">
          <button type="button" onClick={() => setFolded(null)}>
            <span>{offer.game.title} is waiting</span>
          </button>
        </aside>
      );
    return (
      <Dialog title="Players found" onClose={() => setFolded(offer.id)}>
        <Offer offer={offer} at={at} />
      </Dialog>
    );
  }
  if (s.kind === 'matched')
    return seen(s.table) || path === tablePath(s.table) ? null : <Found s={s} />;
  const toast = told && (
    <Toast
      lasts={6000}
      onClose={() => setTold(null)}
      action={
        s.kind === 'idle' ? (
          <Button
            small
            onClick={() => {
              setTold(null);
              navigate(MATCHMAKING_PATH);
            }}
          >
            View
          </Button>
        ) : undefined
      }
    >
      {told}
    </Toast>
  );
  if (s.kind === 'waiting')
    return (
      <>
        {toast}
        {/* The home page says so itself, and turns over days need no reminder. */}
        {!toast && reminds && <Waiting s={s} at={at} />}
      </>
    );
  return toast || null;
}
