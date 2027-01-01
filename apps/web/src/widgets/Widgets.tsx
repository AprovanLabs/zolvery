// The home screen widget in a browser, drawn from the same picture and taps.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  type WidgetCatalog,
  type WidgetListing,
  type WidgetPicture,
  type WidgetState,
  type WidgetTap,
  widgetPickPath,
} from 'zolvery/platform';
import { botWait } from 'zolvery/runtime';
import { api, explain, useApi } from '../app/api';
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

const MARKS: Record<keyof typeof TROUBLE, IconName> = {
  offline: 'offline',
  unreachable: 'alert',
  busy: 'clock',
  stopped: 'alert',
};
const DISCS = ['#7aa2ff', '#ff9a62', '#5fcf95', '#c3a6ff'];

interface Failed {
  kind: keyof typeof TROUBLE;
  said: string;
}
const failure = (e: unknown): Failed => ({ kind: troubleOf(e), said: explain(e) });

export function Widgets({ params }: { params: Params }) {
  const all = useApi<WidgetCatalog>('/widgets');
  const games = all.status === 'ready' ? all.data.games : [];
  const game = params.slug ? games.find((g) => g.slug === params.slug) : games[0];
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
                <Widget key={game.slug} game={game} others={games.length > 1} />
              ) : params.slug ? (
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

/** `others` offers the way to another game. */
function Widget({ game, others }: { game: WidgetListing; others: boolean }) {
  const key = `widget.${game.slug}`;
  const [state, setState] = useState<WidgetState | null>(null);
  const [shown, setShown] = useState<WidgetPicture | null>(null);
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const live = useRef(true);
  const working = useRef(false);

  const send = useCallback(
    async (tap: WidgetTap) => {
      if (working.current) return;
      working.current = true;
      setBusy(tap.cell ?? 'all');
      setFailed(null);
      try {
        const next = await api<WidgetState>(`/widgets/${encodeURIComponent(game.slug)}`, tap);
        remember(key, next.token);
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
        if (live.current) setFailed(failure(e));
      } finally {
        working.current = false;
        if (live.current) setBusy(null);
      }
    },
    [game.slug, key],
  );

  const resume = useCallback(() => {
    const token = recall<string>(key);
    void send(typeof token === 'string' ? { token } : {});
  }, [key, send]);

  useEffect(() => {
    live.current = true;
    resume();
    return () => {
      live.current = false;
    };
  }, [resume]);

  if (!shown || !state)
    return failed ? (
      <>
        {/* A kept game that stopped won't load again, so that one starts over. */}
        <Empty failed={failed} retry={failed.kind === 'stopped' ? () => send({}) : resume} />
        {others && <ButtonLink to={widgetPickPath(game.slug)}>Choose another game</ButtonLink>}
      </>
    ) : (
      <Spinner />
    );

  const open = new Set(shown.taps);
  const bar = barOf(state, shown, game.name);
  const again = shown.over ? 'Play again' : 'New game';
  const said = failed ? failed.said : shown.status;
  const words = failed ? TROUBLE[failed.kind].short : bar.words;
  return (
    <section className="widget" aria-label={`${game.name} widget`} aria-busy={busy !== null}>
      <div className="widget-board" style={{ aspectRatio: `${shown.cols} / ${shown.rows}` }}>
        <img src={png(shown.image)} alt="" draggable={false} />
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
                onClick={() => (can || shown.holding) && send({ token: state.token, cell: i })}
              />
            );
          })}
        </div>
      </div>
      <div className="widget-bar">
        {others && (
          <Link
            to={widgetPickPath(game.slug)}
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
        <button
          type="button"
          className="widget-tool"
          aria-label={again}
          title={again}
          data-filled={shown.over || failed?.kind === 'stopped' || undefined}
          onClick={() => send({})}
        >
          <Icon name="restart" size={15} />
        </button>
      </div>
    </section>
  );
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
