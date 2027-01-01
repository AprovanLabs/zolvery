// The home screen widget in a browser, drawn from the same picture and taps.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  isWidgetEntry,
  WIDGET_CONTRACT,
  type WidgetAction,
  type WidgetActionIcon,
  type WidgetCardIcon,
  type WidgetCatalog,
  type WidgetListing,
  type WidgetPicture,
  type WidgetSame,
  type WidgetSpot,
  type WidgetStage,
  type WidgetState,
  type WidgetTap,
  widgetPickPath,
} from 'zolvery/platform';
import { botWait } from 'zolvery/runtime';
import { ApiFailure, api, explain, useApi, useSession } from '../app/api';
import type { Slots } from '../app/features';
import type { IconName } from '../app/icons';
import { recall, remember } from '../app/memory';
import { botDelay, hurry } from '../app/prefer';
import { Link, type Params } from '../app/router';
import { ButtonLink, Icon, Load, Notice, Page, Spinner } from '../app/ui';
import { barOf, type Side, TROUBLE, troubleOf } from './bar';
import './widgets.css';

const png = (image: string) => `data:image/png;base64,${image}`;
const decoded = (image: string) => {
  const img = new Image();
  img.src = png(image);
  return img.decode().catch(() => {});
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The room a stage is laid out in. */
const ROOM: [number, number] = [320, 340];

const MARKS: Record<keyof typeof TROUBLE, IconName> = {
  offline: 'offline',
  unreachable: 'alert',
  busy: 'clock',
  stopped: 'alert',
};
const ACTS: Record<WidgetActionIcon, IconName> = {
  next: 'next',
  again: 'restart',
  refresh: 'refresh',
};
const SIGNS: Record<WidgetCardIcon, IconName> = {
  play: 'people',
  signin: 'person',
  wait: 'hourglass',
  info: 'info',
};
const known = <K extends string>(all: Record<K, IconName>, k: K, other: IconName) =>
  Object.hasOwn(all, k) ? all[k] : other;
const DISCS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff'];

interface Failed {
  kind: keyof typeof TROUBLE;
  said: string;
}
const failure = (e: unknown): Failed => ({ kind: troubleOf(e), said: explain(e) });

export function Widgets({ params }: { params: Params }) {
  const me = useSession().actor.id ?? '';
  const all = useApi<WidgetCatalog>('/widgets');
  const games = all.status === 'ready' ? all.data.games : [];
  const asked = params.slug ?? '';
  const [missing, setMissing] = useState('');
  // An entry keeps working after it leaves the list. Only asking tells whether it is offered.
  const kept =
    isWidgetEntry(asked) && missing !== `${me}:${asked}`
      ? { slug: asked, name: 'Zolvery', icon: null, path: '/tables' }
      : undefined;
  const game = asked ? (games.find((g) => g.slug === asked) ?? kept) : games[0];
  const none = (
    <Notice
      title="No widget for this game"
      action={
        games.length ? (
          <ButtonLink to={widgetPickPath()}>Choose a game</ButtonLink>
        ) : (
          <ButtonLink to="/">See games</ButtonLink>
        )
      }
    >
      Only some board games can be played as a widget.
    </Notice>
  );
  return (
    <Page
      narrow
      title={game ? `${game.name} widget` : 'Widgets'}
      back={game ? { to: game.path, label: game.name } : { to: '/', label: 'Games' }}
    >
      <main className="widgets">
        {all.status === 'error' ? (
          <Empty failed={failure(all.error)} retry={all.retry} />
        ) : (
          <Load of={all}>
            {() =>
              game ? (
                <Widget
                  key={`${me}:${game.slug}`}
                  game={game}
                  me={me}
                  others={games.length > 1 || !games.includes(game)}
                  onMissing={game === kept ? () => setMissing(`${me}:${asked}`) : undefined}
                />
              ) : params.slug ? (
                none
              ) : (
                <Link to="/" className="widget widget-empty">
                  <Icon name="grid" size={32} />
                  <strong>No games right now</strong>
                  <span>Tap to open Zolvery</span>
                </Link>
              )
            }
          </Load>
        )}
      </main>
    </Page>
  );
}

/** A widget with no board yet. All of it tries again. */
function Empty({ failed, retry }: { failed: Failed; retry: () => void }) {
  return (
    <button type="button" className="widget widget-empty" onClick={retry}>
      <Icon name={MARKS[failed.kind]} size={32} />
      <strong>{TROUBLE[failed.kind].title}</strong>
      <span>Tap to try again</span>
    </button>
  );
}

/** A draft's mini view in the editor. */
export function Trial({ path, name }: Slots['preview.mini']) {
  return (
    <div className="widgets widget-trial">
      <Widget
        key={path}
        game={{ slug: path, name, icon: null, path: '' }}
        me=""
        others={false}
        trial={path}
      />
      <p>Only you can play this here. Mini mode in widgets is for Zolvery's own games for now.</p>
    </div>
  );
}

/** `others` offers the way to another game. `trial` is where a draft's preview is played. */
function Widget({
  game: listed,
  me,
  others,
  onMissing,
  trial,
}: {
  game: WidgetListing;
  me: string;
  others: boolean;
  onMissing?: () => void;
  trial?: string;
}) {
  const miss = useRef(onMissing);
  miss.current = onMissing;
  const entry = isWidgetEntry(listed.slug);
  // What an entry showed belongs to one player.
  const key = entry ? `widget.${listed.slug}.${me}` : `widget.${listed.slug}`;
  const [state, setState] = useState<WidgetState | null>(null);
  const [shown, setShown] = useState<WidgetPicture | null>(null);
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const live = useRef(true);
  const working = useRef(false);
  const held = useRef<{ state: WidgetState; at: number } | null>(null);
  const [due, setDue] = useState<{ after: number; at: number } | null>(null);
  const picks = useRef(others);
  picks.current = others;

  const send = useCallback(
    async (tap: WidgetTap, quiet = false) => {
      if (working.current) return;
      working.current = true;
      if (!quiet) {
        setBusy(tap.cell ?? 'all');
        setFailed(null);
      }
      const path = trial ?? `/widgets/${encodeURIComponent(listed.slug)}`;
      const got = (state: WidgetState, after: number | undefined) => {
        const at = Date.now();
        held.current = { state, at };
        setDue(typeof after === 'number' ? { after, at } : null);
      };
      try {
        let next: WidgetState | WidgetSame;
        const screen: WidgetTap = { room: ROOM, ...(picks.current ? { picker: true } : {}) };
        try {
          next = await api<WidgetState | WidgetSame>(path, { ...screen, ...tap });
        } catch (e) {
          const gone = e instanceof ApiFailure && e.status >= 400 && e.status < 500;
          if (!entry || !tap.token || !gone || (e as ApiFailure).status === 429) throw e;
          next = await api<WidgetState>(path, screen);
        }
        if ('same' in next) {
          if (held.current) {
            got(held.current.state, next.refresh);
            if (live.current) setFailed(null);
            return;
          }
          next = await api<WidgetState>(path, screen);
        }
        if (!trial) remember(key, next.token);
        got(next, next.refresh);
        if (quiet && live.current) setFailed(null);
        const pieces = Array.isArray(next.pieces) ? next.pieces.slice(0, 4) : [];
        await Promise.all([next.image, next.before?.image, ...pieces].map((i) => i && decoded(i)));
        if (!live.current) return;
        setState(next);
        if (next.before) {
          setShown(next.before);
          setBusy(null);
          await pause(hurry() ? botWait(botDelay) : (next.wait ?? 0));
          if (!live.current) return;
        }
        setShown(next);
      } catch (e) {
        const f = failure(e);
        if (live.current && miss.current && e instanceof ApiFailure && e.status === 404) {
          miss.current();
          return;
        }
        if (quiet && f.kind !== 'stopped') {
          // A refresh nobody asked for fails silently and waits for the next.
          if (live.current) setDue({ after: WIDGET_CONTRACT.refreshMin, at: Date.now() });
        } else if (live.current) setFailed(f);
      } finally {
        working.current = false;
        if (live.current) setBusy(null);
      }
    },
    [listed.slug, key, entry, trial],
  );

  const resume = useCallback(() => {
    const token = trial ? null : recall<string>(key);
    void send(typeof token === 'string' ? { token } : {});
  }, [key, send, trial]);

  useEffect(() => {
    live.current = true;
    resume();
    return () => {
      live.current = false;
    };
  }, [resume]);

  useEffect(() => {
    if (!due) return;
    const refresh = () => {
      const h = held.current;
      if (!h || document.visibilityState !== 'visible') return;
      if (Date.now() - h.at < WIDGET_CONTRACT.reuse * 1000) return;
      void send({ token: h.state.token }, true);
    };
    const { refreshMin, refreshMax } = WIDGET_CONTRACT;
    const timer = setTimeout(refresh, Math.min(refreshMax, Math.max(refreshMin, due.after)) * 1000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [due, send]);

  if (!shown || !state)
    return failed ? (
      <>
        {/* A kept game that stopped won't load again, so that one starts over. */}
        <Empty failed={failed} retry={failed.kind === 'stopped' ? () => send({}) : resume} />
        {trial && <p role="alert">{failed.said}</p>}
        {others && <ButtonLink to={widgetPickPath(listed.slug)}>Choose another game</ButtonLink>}
      </>
    ) : (
      <Spinner />
    );

  const game = entry ? state.game : listed;
  if (state.card)
    return (
      <>
        <Link to={game.path} className="widget widget-empty">
          <Icon name={known(SIGNS, state.card.icon, 'info')} size={32} />
          <strong>{state.card.title}</strong>
          {state.card.text && <span>{state.card.text}</span>}
        </Link>
        {others && <ButtonLink to={widgetPickPath(listed.slug)}>Choose another game</ButtonLink>}
      </>
    );

  const open = new Set(shown.taps);
  const bar = barOf(state, shown, game.name);
  const act: WidgetAction | null | undefined = state.action;
  const again = act ? act.label : shown.over ? 'Play again' : 'New game';
  const filled = act ? act.strong : shown.over || failed?.kind === 'stopped';
  const said = failed ? failed.said : shown.status;
  const words = failed ? TROUBLE[failed.kind].short : bar.words;
  const idle = () => {
    const h = held.current;
    if (h && due && Date.now() - h.at >= WIDGET_CONTRACT.reuse * 1000)
      void send({ token: h.state.token });
  };
  if (shown.stage) {
    const stage = shown.stage;
    const live = shown === state;
    const stopped = failed?.kind === 'stopped';
    const staged = (
      <section
        className="widget widget-staged"
        aria-label={`${game.name} widget`}
        aria-busy={busy !== null}
      >
        <div className="widget-stage" style={{ aspectRatio: `${stage.w} / ${stage.h}` }}>
          <img src={png(shown.image)} alt="" draggable={false} />
          <button
            type="button"
            className="widget-opens"
            tabIndex={stopped ? 0 : -1}
            aria-hidden={!stopped || undefined}
            aria-label={stopped ? 'Start over' : undefined}
            onClick={() =>
              stopped
                ? send({})
                : live && stage.idle !== undefined
                  ? send({ token: state.token, cell: stage.idle })
                  : idle()
            }
          />
          {!stopped &&
            stage.spots.map((spot, i) => (
              <Spot
                key={i}
                spot={spot}
                stage={stage}
                live={live}
                busy={spot.cell !== undefined && busy === spot.cell}
                pick={widgetPickPath(listed.slug)}
                tap={(t) => send(t ? { token: state.token, ...t } : {})}
              />
            ))}
          {failed && (
            <span className="widget-trouble" aria-hidden="true">
              <Icon name={MARKS[failed.kind]} size={14} />
              {stopped ? `${TROUBLE.stopped.short}. Tap to start over` : TROUBLE[failed.kind].short}
            </span>
          )}
        </div>
        <span className="sr-only" role="status">
          {said}
        </span>
      </section>
    );
    if (!trial) return staged;
    return (
      <>
        {staged}
        {failed && <p role="alert">{failed.said}</p>}
      </>
    );
  }
  return (
    <section className="widget" aria-label={`${game.name} widget`} aria-busy={busy !== null}>
      <div className="widget-board" style={{ aspectRatio: `${shown.cols} / ${shown.rows}` }}>
        <img src={png(shown.image)} alt="" draggable={false} />
        {shown.opens ? (
          <Link to={game.path} className="widget-opens" aria-label={`Open ${game.name}`} />
        ) : (
          <div
            className="widget-cells"
            style={{
              gridTemplateColumns: `repeat(${shown.cols}, 1fr)`,
              gridTemplateRows: `repeat(${shown.rows}, 1fr)`,
            }}
          >
            {shown.labels.map((label, i) => {
              const can = open.has(i);
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={label}
                  aria-disabled={!can || undefined}
                  tabIndex={can ? 0 : -1}
                  data-busy={busy === i || undefined}
                  onClick={() =>
                    can || shown.holding ? send({ token: state.token, cell: i }) : idle()
                  }
                />
              );
            })}
          </div>
        )}
      </div>
      <div className="widget-bar">
        {others && (
          <Link
            to={widgetPickPath(listed.slug)}
            className="widget-tool"
            aria-label="Choose a game"
            title="Choose a game"
          >
            <Icon name="grid" size={15} />
          </Link>
        )}
        <span className="sr-only" role="status">
          {said}
        </span>
        <Link
          to={game.path}
          className="widget-open"
          title={`Open ${game.name}`}
          aria-label={`${game.name}. ${said}. Opens ${game.name} in Zolvery`}
        >
          <span className="widget-sides" aria-hidden="true" data-scored={bar.scored || undefined}>
            <Seat side={bar.me} />
            <Middle
              key={words ?? ''}
              strong={!!failed || bar.strong}
              mark={failed && MARKS[failed.kind]}
            >
              {words}
            </Middle>
            <Seat side={bar.them} far />
          </span>
        </Link>
        {act === null ? (
          <span className="widget-tool" aria-hidden="true" />
        ) : (
          <button
            type="button"
            className="widget-tool"
            aria-label={again}
            title={again}
            data-filled={filled || undefined}
            onClick={() =>
              !act ? send({}) : shown === state && send({ token: state.token, action: act.id })
            }
          >
            <Icon name={act ? known(ACTS, act.icon, 'next') : 'restart'} size={15} />
          </button>
        )}
      </div>
    </section>
  );
}

/** One area of a stage. `tap(null)` starts over. */
function Spot({
  spot,
  stage,
  live,
  busy,
  pick,
  tap,
}: {
  spot: WidgetSpot;
  stage: WidgetStage;
  live: boolean;
  busy: boolean;
  pick: string;
  tap: (t: WidgetTap | null) => void;
}) {
  const [x, y, w, h] = spot.r;
  const part = (v: number, of: number) => `${(v / of) * 100}%`;
  const look = {
    className: 'widget-spot',
    'aria-label': spot.label,
    'data-round': spot.round || undefined,
    style: {
      left: part(x, stage.w),
      top: part(y, stage.h),
      width: part(w, stage.w),
      height: part(h, stage.h),
    },
  };
  const { cell, action, open } = spot;
  if (cell !== undefined || action || spot.again)
    return (
      <button
        type="button"
        {...look}
        data-busy={busy || undefined}
        disabled={!live}
        onClick={() => tap(cell !== undefined ? { cell } : action ? { action } : null)}
      />
    );
  const to = spot.pick ? pick : open;
  if (to) return <Link to={to} {...look} />;
  return <span role="img" {...look} data-still />;
}

function Seat({ side, far }: { side: Side | null; far?: boolean }) {
  if (!side) return <span className="widget-side" />;
  return (
    <span className="widget-side" data-look={side.look} data-far={far || undefined}>
      <span className="widget-ring">
        {side.piece ? (
          <img src={png(side.piece)} alt="" draggable={false} />
        ) : (
          <i style={{ background: DISCS[side.seat] }} />
        )}
        {side.crown && (
          <span className="widget-crown">
            <Icon name="crown" size={10} filled />
          </span>
        )}
      </span>
      {side.score !== undefined && <b>{side.score}</b>}
    </span>
  );
}

/** One line that shrinks to 80% before it is cut off, or three dots. */
function Middle({
  children,
  strong,
  mark,
}: {
  children: string | null;
  strong: boolean;
  mark: IconName | null;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const b = box.current;
    const l = line.current;
    if (!b || !l) return;
    const fit = () => {
      l.style.fontSize = '';
      const icon = b.querySelector('svg')?.getBoundingClientRect().width;
      const room = b.clientWidth - (icon ? icon + 5 : 0);
      const wide = l.scrollWidth;
      if (wide > room) l.style.fontSize = `${Math.max(0.8, (room - 1) / wide)}em`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(b);
    void document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, []);
  return (
    <span className="widget-middle" ref={box} data-strong={strong || undefined}>
      {children === null ? (
        <span className="widget-dots">
          <i />
          <i />
          <i />
        </span>
      ) : (
        <>
          {mark && <Icon name={mark} size={14} />}
          <span ref={line}>{children}</span>
        </>
      )}
    </span>
  );
}
