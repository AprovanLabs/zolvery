// The home screen widget in a browser, drawn from the same picture and taps.
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  WidgetCatalog,
  WidgetListing,
  WidgetPicture,
  WidgetState,
  WidgetTap,
} from 'zolvery/platform';
import { botWait } from 'zolvery/runtime';
import { api, explain, useApi } from '../app/api';
import { recall, remember } from '../app/memory';
import { botDelay, hurry } from '../app/prefer';
import { Link, navigate, type Params } from '../app/router';
import { Button, ButtonLink, Chips, GameIcon, Icon, Load, Notice, Page, Spinner } from '../app/ui';
import './widgets.css';

const src = (p: WidgetPicture) => `data:image/png;base64,${p.image}`;
const decoded = (p: WidgetPicture) => {
  const img = new Image();
  img.src = src(p);
  return img.decode().catch(() => {});
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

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
        <Load of={all}>
          {() =>
            game ? (
              <>
                <Widget key={game.slug} game={game} />
                {games.length > 1 && (
                  <Chips
                    label="Game"
                    options={games.map((g) => ({ value: g.slug, label: g.name }))}
                    on={(v) => v === game.slug}
                    onToggle={(v) => navigate(`/widget/${v}`, true)}
                  />
                )}
              </>
            ) : (
              <Notice
                title="No widget for this game"
                action={<ButtonLink to="/">See games</ButtonLink>}
              >
                Only some board games can be played as a widget.
              </Notice>
            )
          }
        </Load>
      </main>
    </Page>
  );
}

function Widget({ game }: { game: WidgetListing }) {
  const key = `widget.${game.slug}`;
  const [state, setState] = useState<WidgetState | null>(null);
  const [shown, setShown] = useState<WidgetPicture | null>(null);
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const working = useRef(false);

  const send = useCallback(
    async (tap: WidgetTap) => {
      if (working.current) return;
      working.current = true;
      setBusy(tap.cell ?? 'all');
      setError(null);
      try {
        const next = await api<WidgetState>(`/widgets/${encodeURIComponent(game.slug)}`, tap);
        remember(key, next.token);
        await Promise.all([decoded(next), next.before && decoded(next.before)]);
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
        if (live.current) setError(explain(e));
      } finally {
        working.current = false;
        if (live.current) setBusy(null);
      }
    },
    [game.slug, key],
  );

  useEffect(() => {
    live.current = true;
    const token = recall<string>(key);
    void send(typeof token === 'string' ? { token } : {});
    return () => {
      live.current = false;
    };
  }, [key, send]);

  if (!shown || !state)
    return error ? (
      <Notice title="That didn't load" action={<Button onClick={() => send({})}>Try again</Button>}>
        {error}
      </Notice>
    ) : (
      <Spinner />
    );

  const open = new Set(shown.taps);
  return (
    <section className="widget" aria-label={`${game.name} widget`} aria-busy={busy !== null}>
      <div className="widget-board" style={{ aspectRatio: `${shown.cols} / ${shown.rows}` }}>
        <img src={src(shown)} alt="" draggable={false} />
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
      <div className="widget-foot">
        <Link to={game.path} className="widget-status" title={`Open ${game.name}`}>
          <GameIcon src={game.icon} name={game.name} size={26} />
          <span role="status" data-won={shown.won || undefined}>
            {error ?? shown.status}
          </span>
        </Link>
        {shown.over ? (
          <Button kind="primary" small onClick={() => send({})}>
            Play again
          </Button>
        ) : (
          <button
            type="button"
            className="widget-again"
            aria-label="New game"
            title="New game"
            onClick={() => send({})}
          >
            <Icon name="restart" size={18} />
          </button>
        )}
      </div>
    </section>
  );
}
