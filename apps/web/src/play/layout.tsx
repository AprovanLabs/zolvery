// The game page's frame: top bar, centered game, and a side panel that can close.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { type GameDetail, profilePath } from 'zolvery/platform';
import { msLeftInDay } from 'zolvery/runtime';
import { useMedia } from '../app/actions';
import { timeLeft } from '../app/format';
import { filled, Slot } from '../app/registry';
import { Link } from '../app/router';
import { BarButton, Detail, Page, Section } from '../app/ui';
import { hasRules, learn } from './known';
import { players } from './model';
import { type Intro, RulesDialog } from './rules';
import { ShareDialog } from './share';
import './play.css';

export const BACK = { to: '/', label: 'Games' };
/** Time until the next platform day, such as "6h 12m". */
export function DayLeft() {
  const [left, setLeft] = useState(() => msLeftInDay());
  useEffect(() => {
    const t = setInterval(() => setLeft(msLeftInDay()), 20_000);
    return () => clearInterval(t);
  }, []);
  return <>{timeLeft(left)}</>;
}

export function About({
  game,
  brief,
  actions,
  children,
}: {
  game: GameDetail;
  /** Leaves out what the setup screen already says. */
  brief?: boolean;
  /** `BarButton`s for less common things to do with the game. */
  actions?: ReactNode;
  /** More `Detail`s. */
  children?: ReactNode;
}) {
  const { manifest: m } = game;
  return (
    <Section title="About">
      {m.description && !brief && <p className="muted panel-lead">{m.description}</p>}
      <Detail label="Made by">
        {game.ownerId ? (
          <Link className="text-link" to={profilePath(game.ownerId)}>
            {game.author}
          </Link>
        ) : (
          game.author
        )}
      </Detail>
      {!brief && <Detail label="Players">{players(m)}</Detail>}
      {m.daily && !brief && (
        <Detail label="New game in">
          <DayLeft />
        </Detail>
      )}
      {game.hidden && <Detail label="Who can see it">Hidden from players</Detail>}
      {children}
      <div className="actions panel-actions">{actions}</div>
    </Section>
  );
}

/** Wraps a game in the standard page. Reuse it for tables. */
export function GameLayout({
  game,
  version = game.version,
  offline,
  back = BACK,
  setup,
  primary,
  panel,
  scores,
  intro,
  children,
}: {
  game: GameDetail;
  /** The version of the match on screen. */
  version?: string;
  /** True while the page runs from this device alone. */
  offline?: boolean;
  back?: { to: string; label: string };
  /** True on the setup screen, which names the game itself. */
  setup?: boolean;
  /** One `BarButton` that stays in the top bar on every screen. */
  primary?: ReactNode;
  /** Sections of the side panel. */
  panel: ReactNode;
  /** True when the panel leads with leaderboards. */
  scores?: boolean;
  /** Shows the rules now, to someone about to play for the first time. */
  intro?: Intro | null;
  children: ReactNode;
}) {
  const wide = useMedia('(min-width: 900px)');
  const [open, setOpen] = useState(wide);
  const [reading, setReading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const rules = useMemo(() => hasRules(game), [game.guide]);

  useEffect(() => {
    if (!open) return;
    if (inner.current) inner.current.scrollTop = 0;
    if (!wide) aside.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [open]);

  const read = () => {
    learn(game);
    setReading(false);
    intro?.done();
    // Keys go back to the game. The dialog has returned focus by the next frame.
    if (window === window.top)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('.play-main .game-frame[data-ready] iframe')
          ?.focus({ preventScroll: true }),
      );
  };

  // A narrow top bar has room for one more control while nothing else claims it.
  const extra = <Slot name="game.tools" props={{ game }} off={offline} />;
  const spare = !wide && !primary;
  const tools = (
    <>
      {!spare && extra}
      {game.private ? (
        <Slot name="game.share" props={{ game }} />
      ) : (
        <BarButton icon="share" label="Share" onClick={() => setSharing(true)} />
      )}
    </>
  );

  return (
    <Page
      title={game.manifest.name}
      icon={game.icon}
      back={back}
      actions={
        <>
          {rules && (
            <BarButton
              prominent
              icon="rules"
              label="Rules"
              aria-haspopup="dialog"
              onClick={() => setReading(true)}
            />
          )}
          {spare && extra}
          <Slot name="game.bar" props={{ game, version }} off={offline} />
          {primary}
          {wide && tools}
          <BarButton
            icon={scores ? 'trophy' : 'panel'}
            label={scores ? 'Scores' : 'Details'}
            aria-expanded={open}
            aria-controls="game-panel"
            onClick={() => setOpen(!open)}
          />
        </>
      }
    >
      <div className="play" data-open={open || undefined} data-setup={setup || undefined}>
        <main className="play-main" data-room>
          {filled('game.notice') && (
            <div className="play-notice">
              <Slot name="game.notice" props={{ game }} />
            </div>
          )}
          {children}
        </main>
        <aside
          ref={aside}
          id="game-panel"
          className="play-panel"
          aria-label="Game details"
          hidden={!open}
        >
          <div ref={inner} className="panel-inner">
            {!wide && <div className="actions panel-tools">{tools}</div>}
            <div className="panel-body">{panel}</div>
          </div>
        </aside>
      </div>
      {rules && (reading || intro) && <RulesDialog game={game} intro={intro} onClose={read} />}
      {sharing && <ShareDialog game={game} onClose={() => setSharing(false)} />}
    </Page>
  );
}
