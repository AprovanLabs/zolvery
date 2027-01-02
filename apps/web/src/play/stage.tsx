// The center of a game page: the frame, refused moves, and the result.
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type Ending,
  endingFor,
  type LogLine,
  type MatchHost,
  shareDrafts,
  type Whose,
} from 'zolvery/runtime';
import { GameFrame, useObservation } from '../app/GameFrame';
import { still } from '../app/motion';
import { untilTouched } from '../app/scroll';
import { Button, Icon, Notice, Spinner } from '../app/ui';
import { verdict } from './model';
import './play.css';

/** The height of one row of controls and the gap between rows, as in `play.css`. */
const ROW = 58;
const GAP = 8;

/**
 * Controls under the game. Their space only grows during a match, so a game
 * that fills the screen keeps its size as they come and go. Only the end of
 * `hold` gives that space back.
 * A part marked `data-keep` stands under that row, which stays free above it.
 */
function Below({ host, hold, children }: { host: MatchHost; hold?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState({ host, hold, most: 0 });
  const most = held.host === host && held.hold === hold ? held.most : 0;
  useLayoutEffect(() => {
    const el = box.current!;
    const grow = () => {
      let kept = hold ? ROW : 0;
      if (hold)
        for (const c of el.querySelectorAll<HTMLElement>(':scope > [data-keep]'))
          kept += c.offsetHeight + GAP;
      const now = Math.max(el.offsetHeight, kept);
      setHeld((h) =>
        h.host === host && h.hold === hold && h.most >= now ? h : { host, hold, most: now },
      );
    };
    grow();
    const watch = new ResizeObserver(grow);
    watch.observe(el);
    const parts = new MutationObserver(grow);
    parts.observe(el, { childList: true });
    return () => {
      watch.disconnect();
      parts.disconnect();
    };
  }, [host, hold]);
  return (
    <div
      ref={box}
      className="play-below"
      data-room-beside
      data-held={hold || most > 0 || undefined}
      style={most ? { minHeight: most } : undefined}
    >
      {children}
    </div>
  );
}

function Refusal({
  host,
  ending,
  below,
  hold,
  children,
}: {
  host: MatchHost | null;
  ending: Ending | null;
  below?: ReactNode;
  hold?: boolean;
  children: (h: MatchHost | null) => ReactNode;
}) {
  const [last, setRefusal] = useState<{ reason: string; host: MatchHost } | null>(null);
  const refusal = last?.host === host ? last : null;
  const watched = useMemo<MatchHost | null>(
    () =>
      host &&
      shareDrafts(
        {
          id: host.id,
          get: () => host.get(),
          subscribe: (l) => host.subscribe(l),
          close: () => host.close(),
          run: host.run,
          async move(m) {
            const out = await host.move(m);
            setRefusal(out.ok ? null : { reason: out.reason, host });
            return out;
          },
        },
        host,
      ),
    [host],
  );
  useEffect(() => {
    if (!refusal) return;
    const t = setTimeout(() => setRefusal(null), 3500);
    return () => clearTimeout(t);
  }, [refusal]);
  return (
    <>
      {children(watched)}
      {host && ending && (
        <Under host={host} ending={ending} refusal={refusal?.reason} below={below} hold={hold} />
      )}
    </>
  );
}

function Under({
  host,
  ending,
  refusal,
  below,
  hold,
}: {
  host: MatchHost;
  ending: Ending;
  refusal?: string;
  below?: ReactNode;
  hold?: boolean;
}) {
  const seen = useObservation(ending.host);
  if (seen.result) return null;
  return (
    <>
      <div className="play-status" role="status">
        {refusal && <span className="play-refusal">{refusal}</span>}
      </div>
      {below !== undefined && (
        <Below host={host} hold={hold}>
          {below}
        </Below>
      )}
    </>
  );
}

/** Time to take in the last move before the page moves on to the result. */
const SETTLE = 900;

/**
 * Brings the result into view when a match ends in front of the player and
 * the board fills the screen. A player who scrolls meanwhile is left alone.
 */
function useReveal(over: boolean, box: RefObject<HTMLDivElement | null>) {
  const watched = useRef(false);
  useEffect(() => {
    if (!over) {
      watched.current = true;
      return;
    }
    const el = box.current;
    // Embeds and previews keep their place.
    if (!watched.current || !el?.closest('.play')) return;
    watched.current = false;
    const from = window.scrollY;
    const timer = setTimeout(() => {
      quit();
      if (window.scrollY > from + 8 || document.querySelector('dialog[open]')) return;
      const all = el.getBoundingClientRect();
      const lead = el.firstElementChild!.getBoundingClientRect().bottom;
      // Most of the screen stays with the board, even above a long ballot.
      const end = Math.min(all.bottom + 8, Math.max(lead + 24, all.top + innerHeight * 0.5));
      const by = end - innerHeight;
      if (by <= 0) return;
      window.scrollBy({ top: by, behavior: still() ? 'instant' : 'smooth' });
    }, SETTLE);
    const quit = untilTouched(() => clearTimeout(timer));
    return quit;
  }, [over, box]);
}

function Outcome({
  host,
  onRestart,
  restartLabel,
  action,
  extra,
  next,
  teams,
}: {
  teams?: string[];
  host: MatchHost;
  onRestart?: () => void;
  restartLabel: string;
  action?: ReactNode;
  extra?: ReactNode;
  next?: ReactNode;
}) {
  const seen = useObservation(host);
  const box = useRef<HTMLDivElement>(null);
  useReveal(!!seen.result, box);
  if (!seen.result) return null;
  return (
    <div className="play-result" ref={box}>
      <div className="play-outcome" role="status">
        <strong>{verdict(seen, teams)}</strong>
        {(onRestart || action) && (
          <div className="actions-even" data-replay="show">
            {onRestart && (
              <Button kind="primary" onClick={onRestart}>
                <Icon name="restart" />
                {restartLabel}
              </Button>
            )}
            {action}
          </div>
        )}
      </div>
      {extra && <div className="play-extra">{extra}</div>}
      {next && <div className="play-next">{next}</div>}
    </div>
  );
}

/** Shows one match. Tables and previews can reuse it with their own host. */
export function Stage({
  src,
  title,
  host,
  failed,
  onFail,
  onRestart,
  onRetry = onRestart,
  restartLabel = 'Play again',
  retryLabel = 'Start over',
  action,
  extra,
  next,
  below,
  hold,
  whose,
  onLog,
  offline,
  teams,
  ahead,
}: {
  /** The game's teams, whose shared win is no tie. */
  teams?: string[];
  src: string;
  title: string;
  /** Null while the match starts. */
  host: MatchHost | null;
  /** A message for the player, shown in place of the game. */
  failed?: string | null;
  onFail: (reason: string) => void;
  onRestart?: () => void;
  onRetry?: () => void;
  restartLabel?: string;
  retryLabel?: string;
  /** Buttons under the result, beside the one that restarts. */
  action?: ReactNode;
  /** Shown under the result and its buttons. */
  extra?: ReactNode;
  /** Where to go from here, set apart at the end. */
  next?: ReactNode;
  /** Shown under the game while it is played. */
  below?: ReactNode;
  /** Keeps a row free for `below` before it first appears, and gives it back once false. */
  hold?: boolean;
  /** Leaves saying whose turn it is to the game's own status line. */
  whose?: Whose | null;
  /** Receives console output from an editor preview frame. */
  onLog?: (lines: LogLine[]) => void;
  /** Shows the copy of the game saved on this device. */
  offline?: boolean;
  /**
   * Loads the frame before `host` exists. `quiet` shows nothing meanwhile,
   * as while a newcomer reads the rules.
   */
  ahead?: 'wait' | 'quiet';
}) {
  const ending = useMemo(() => host && endingFor(host), [host]);
  // Hold the last height while the next match loads, so the page doesn't jump.
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      const frame = el.querySelector<HTMLElement>('.game-frame[data-ready]');
      if (frame) setHeight(frame.offsetHeight);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [failed]);

  if (failed)
    return (
      <Notice
        title="This game stopped"
        action={onRetry && <Button onClick={onRetry}>{retryLabel}</Button>}
      >
        {failed}
      </Notice>
    );
  return (
    <div
      ref={box}
      className="play-stage"
      data-ahead={(!host && ahead === 'quiet') || undefined}
      style={{ '--stage': height ? `${height}px` : undefined } as CSSProperties}
    >
      <Refusal host={host} ending={ending} below={below} hold={hold}>
        {(h) =>
          (h || ahead) && (
            <GameFrame
              src={src}
              title={title}
              host={h}
              onFail={onFail}
              onLog={onLog}
              offline={offline}
              ending={ending ?? undefined}
              whose={whose}
            />
          )
        }
      </Refusal>
      {ending ? (
        <Outcome
          host={ending.host}
          onRestart={onRestart}
          restartLabel={restartLabel}
          action={action}
          extra={extra}
          next={next}
          teams={teams}
        />
      ) : (
        ahead !== 'quiet' && (
          <div className="play-wait">
            <Spinner />
          </div>
        )
      )}
    </div>
  );
}
