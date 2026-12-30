// The game page's frame: top bar, centered game, and a side panel that can close.
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type GameDetail, profilePath } from 'zolvery/platform';
import { msLeftInDay } from 'zolvery/runtime';
import { Link } from '../app/router';
import { BarButton, Button, Detail, Icon, Page, Section } from '../app/ui';
import { Markdown } from './markdown';
import { periodName, players, timeLeft } from './model';
import { ShareDialog } from './share';
import './play.css';

export const BACK = { to: '/', label: 'Games' };
const WIDE = '(min-width: 900px)';
const watchWidth = (l: () => void) => {
  const q = matchMedia(WIDE);
  q.addEventListener('change', l);
  return () => q.removeEventListener('change', l);
};
const useWide = () => useSyncExternalStore(watchWidth, () => matchMedia(WIDE).matches);

/** Time until the next platform day, such as "6h 12m". */
export function DayLeft() {
  const [left, setLeft] = useState(() => msLeftInDay());
  useEffect(() => {
    const t = setInterval(() => setLeft(msLeftInDay()), 20_000);
    return () => clearInterval(t);
  }, []);
  return <>{timeLeft(left)}</>;
}

/** The boards a game declares, until a feature fills `game.boards`. */
export function BoardNames({ game, local }: { game: GameDetail; local: boolean }) {
  const { boards } = game.manifest;
  if (!boards.length) return null;
  return (
    <Section title="Leaderboards">
      {boards.map((b) => (
        <Detail key={b.id} label={b.title}>
          {periodName(b.period)}
        </Detail>
      ))}
      {local && <p className="panel-note">Scores from games on this device aren't ranked.</p>}
    </Section>
  );
}

export function About({ game }: { game: GameDetail }) {
  const { manifest: m } = game;
  return (
    <Section title="About">
      {m.description && <p className="panel-lead">{m.description}</p>}
      <Detail label="Made by">
        {game.ownerId ? (
          <Link className="panel-author" to={profilePath(game.ownerId)}>
            {game.author}
          </Link>
        ) : (
          game.author
        )}
      </Detail>
      <Detail label="Players">{players(m)}</Detail>
      {m.daily && (
        <Detail label="New game in">
          <DayLeft />
        </Detail>
      )}
      {game.hidden && <Detail label="Visibility">Hidden</Detail>}
    </Section>
  );
}

type View = 'details' | 'rules' | null;

/** Wraps a game in the standard page. Reuse it for tables. */
export function GameLayout({
  game,
  primary,
  actions,
  panel,
  scores,
  children,
}: {
  game: GameDetail;
  /** One `BarButton` that stays in the top bar on every screen. */
  primary?: ReactNode;
  /** More `BarButton`s. On narrow screens they move into the panel. */
  actions?: ReactNode;
  /** Sections of the side panel. */
  panel: ReactNode;
  /** True when the panel leads with leaderboards. */
  scores?: boolean;
  children: ReactNode;
}) {
  const wide = useWide();
  const [view, setView] = useState<View>(() => (wide ? 'details' : null));
  const [sharing, setSharing] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const toggle = (v: Exclude<View, null>) => setView(view === v ? null : v);

  useEffect(() => {
    if (!view) return;
    if (inner.current) inner.current.scrollTop = 0;
    if (!wide) aside.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [view]);

  const tools = (
    <>
      {game.guide && (
        <BarButton
          icon="rules"
          label="Rules"
          aria-expanded={view === 'rules'}
          onClick={() => toggle('rules')}
        />
      )}
      {actions}
      <BarButton icon="share" label="Share" onClick={() => setSharing(true)} />
    </>
  );

  return (
    <Page
      title={game.manifest.name}
      icon={game.icon}
      back={BACK}
      actions={
        <>
          {primary}
          {wide && tools}
          <BarButton
            icon={scores ? 'trophy' : 'panel'}
            label={scores ? 'Scores' : 'Details'}
            aria-expanded={wide ? view === 'details' : view !== null}
            aria-controls="game-panel"
            onClick={() => (wide ? toggle('details') : setView(view ? null : 'details'))}
          />
        </>
      }
    >
      <div className="play" data-open={view ? true : undefined}>
        <main className="play-main">{children}</main>
        <aside
          ref={aside}
          id="game-panel"
          className="play-panel"
          aria-label="Game details"
          hidden={!view}
        >
          <div ref={inner} className="panel-inner">
            {!wide && <div className="panel-tools">{tools}</div>}
            {view === 'rules' && game.guide && (
              <Section
                title="Rules"
                aside={
                  wide && (
                    <Button kind="quiet" className="panel-link" onClick={() => setView('details')}>
                      <Icon name="back" size={14} />
                      Back
                    </Button>
                  )
                }
              >
                <Markdown source={game.guide} />
              </Section>
            )}
            <div className="panel-body" hidden={view === 'rules'}>
              {panel}
            </div>
          </div>
        </aside>
      </div>
      {sharing && <ShareDialog game={game} onClose={() => setSharing(false)} />}
    </Page>
  );
}
