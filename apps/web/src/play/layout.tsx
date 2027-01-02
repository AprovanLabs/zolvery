// The game page's frame: top bar, centered game, and the dialogs the bar opens.
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type GameDetail, MATCHMAKING_PATH, playersOf, profilePath } from 'zolvery/platform';
import { type Cadence, cadenceOf, periodEnd, playsSideways } from 'zolvery/runtime';
import { useMedia } from '../app/actions';
import { spanLeft } from '../app/format';
import { host } from '../app/host';
import { Sideways, useSideways } from '../app/orientation';
import { filled, Slot } from '../app/registry';
import { type Back, Link, usePath, useSearch, wayBack } from '../app/router';
import { SoundButton } from '../app/SoundButton';
import { BarButton, BarIcons, Detail, Dialog, Page, Section, useFolded } from '../app/ui';
import { hasRules, learn } from './known';
import { type Intro, RulesDialog } from './rules';
import { ShareDialog } from './share';
import './play.css';

export const BACK = { to: '/', label: 'Games' };
/** Back to the list or game the player came from, or else to all games. */
export const backFromHere = (): Back =>
  wayBack(BACK, (path) =>
    path === '/' || path === '/browse' || path.startsWith('/browse/')
      ? 'Games'
      : path === '/tables'
        ? 'Your games'
        : path === MATCHMAKING_PATH
          ? 'Find players'
          : path === '/friends'
            ? 'Friends'
            : path.startsWith('/play/') || path.startsWith('/friends/')
              ? 'Back'
              : null,
  );
const leftIn = (c: Cadence) => {
  const now = Date.now();
  return periodEnd(c, now)! - now;
};
/** Time until the next platform day, or week for weekly games, such as "6h 12m". */
export function DayLeft({ cadence = 'day' }: { cadence?: Cadence }) {
  const [left, setLeft] = useState(() => leftIn(cadence));
  useEffect(() => {
    setLeft(leftIn(cadence));
    const t = setInterval(() => setLeft(leftIn(cadence)), 20_000);
    return () => clearInterval(t);
  }, [cadence]);
  return <>{spanLeft(left)}</>;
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
      {!brief && <Detail label="Players">{playersOf(m).label}</Detail>}
      {m.daily && !brief && (
        <Detail label="New game in">
          <DayLeft cadence={cadenceOf(m)} />
        </Detail>
      )}
      {game.hidden && <Detail label="Who can see it">Hidden from players</Detail>}
      {children}
      <div className="actions panel-actions">{actions}</div>
    </Section>
  );
}

/**
 * Wraps a game in the standard page. Reuse it for tables. The top bar shows
 * frequent actions with familiar icons as icons alone, and lists every other
 * action with its label under More.
 */
export function GameLayout({
  game,
  version = game.version,
  offline,
  back = BACK,
  setup,
  primary,
  secondary,
  extra,
  quit,
  details,
  scores,
  intro,
  children,
}: {
  game: GameDetail;
  /** The version of the match on screen. */
  version?: string;
  /** True while the page runs from this device alone. */
  offline?: boolean;
  back?: Back;
  /** True on the setup screen, which names the game itself. */
  setup?: boolean;
  /** `BarButton`s often used in the match on screen, with familiar icons. They stay in the top bar at every width. */
  primary?: ReactNode;
  /** Occasional `BarButton`s for the match on screen. They lead the More menu. */
  secondary?: ReactNode;
  /** Occasional `BarButton`s for the game, or ones whose icon needs words, in the More menu. */
  extra?: ReactNode;
  /** A `BarButton` that ends the match early, such as Forfeit. It comes last in the More menu. */
  quit?: ReactNode;
  /** Sections about the game and its match, shown in a dialog. */
  details: ReactNode;
  /** True when `details` holds leaderboards. */
  scores?: boolean;
  /** Shows the rules now, to someone about to play for the first time. */
  intro?: Intro | null;
  children: ReactNode;
}) {
  const here = usePath() + useSearch();
  // Remembering where it opened closes the dialog when a link inside moves on.
  const [open, setOpen] = useState<{ what: 'rules' | 'details' | 'share'; at: string } | null>(
    null,
  );
  const shown = open?.at === here ? open.what : null;
  if (open && !shown) setOpen(null);
  const show = (what: NonNullable<typeof open>['what']) => () => setOpen({ what, at: here });
  const close = () => setOpen(null);
  const rules = useMemo(() => hasRules(game), [game.guide]);
  const more = scores ? 'Scores' : 'Details';
  const turns = playsSideways(game.manifest);
  const sideways = useSideways(turns && !setup);
  const mayTurn = turns && !setup;
  useEffect(() => {
    if (!mayTurn) return;
    host.turns?.(true);
    return () => host.turns?.(false);
  }, [mayTurn]);
  // A chat keeps every action in one menu.
  const chat = !!host.talk;
  // A phone's bar keeps the game's name readable by folding less common actions away.
  // The rail of a phone held sideways shows no name.
  const narrow = (useMedia('(max-width: 600px)') && !setup && !sideways) || chat;
  const title = narrow ? 'More' : more;

  // Keys go back to the game. A dialog has returned focus by the next frame.
  const refocus = () => {
    if (window === window.top)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('.play-main .game-frame[data-ready] iframe')
          ?.focus({ preventScroll: true }),
      );
  };
  const done = () => {
    close();
    refocus();
  };
  const read = () => {
    learn(game);
    intro?.done();
    done();
  };

  const asked = <Slot name="game.bar" props={{ game, version }} off={offline} />;
  const marks = <Slot name="game.tools" props={{ game }} off={offline} />;
  const tools = (
    <>
      {marks}
      {game.private ? (
        <Slot name="game.share" props={{ game }} />
      ) : (
        <BarButton icon="share" label="Share" aria-haspopup="dialog" onClick={show('share')} />
      )}
    </>
  );
  const guide = rules && (
    <BarButton icon="rules" label="Rules" aria-haspopup="dialog" onClick={show('rules')} />
  );
  const folded = useFolded(
    chat ? (
      <>
        {guide}
        <SoundButton />
        {marks}
        {secondary}
        {extra}
        {primary}
        {quit}
      </>
    ) : (
      <>
        {secondary}
        {narrow && tools}
        {extra}
        {asked}
        {quit}
      </>
    ),
    close,
  );

  return (
    <Page
      replay="show"
      title={game.manifest.name}
      icon={game.icon}
      back={back}
      actions={
        <BarIcons>
          {!chat && guide}
          {!setup && !chat && <SoundButton then={refocus} />}
          {!chat && primary}
          {!narrow && tools}
          <BarButton
            icon={narrow ? 'more' : scores ? 'trophy' : 'info'}
            label={title}
            aria-haspopup="dialog"
            data-details
            data-more={narrow || undefined}
            onClick={show('details')}
          />
          {!narrow && folded.menu}
        </BarIcons>
      }
    >
      <div
        className="play"
        data-setup={setup || undefined}
        data-turns={turns || undefined}
        data-sideways={sideways || undefined}
      >
        <main className="play-main" data-room>
          {!chat && filled('game.notice') && (
            <div className="play-notice">
              <Slot name="game.notice" props={{ game }} />
            </div>
          )}
          <Sideways value={sideways}>{children}</Sideways>
        </main>
      </div>
      {folded.held}
      {folded.keep}
      {rules && (shown === 'rules' || intro) && (
        <RulesDialog game={game} intro={intro} onClose={read} />
      )}
      {shown === 'details' && (
        <Dialog title={title} onClose={done}>
          {narrow && folded.show}
          <div className="game-details">{details}</div>
        </Dialog>
      )}
      {shown === 'share' && <ShareDialog game={game} onClose={done} />}
    </Page>
  );
}
