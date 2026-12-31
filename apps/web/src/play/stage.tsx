// The center of a game page: the frame, refused moves, and the result.
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Ending, endingFor, type LogLine, type MatchHost } from 'zolvery/runtime';
import { GameFrame, useObservation } from '../app/GameFrame';
import { Button, Notice, Spinner } from '../app/ui';
import { verdict } from './model';
import './play.css';

/** The height of one row of controls, as in `play.css`. */
const ROW = 58;

/**
 * Controls under the game. Their space only grows during a match, so a game
 * that fills the screen keeps its size as they come and go.
 * A part that appears at times can keep room ahead with `data-keep`,
 * the height in pixels it adds.
 */
function Below({ host, hold, children }: { host: MatchHost; hold?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState({ host, most: 0 });
  const most = held.host === host ? held.most : 0;
  useLayoutEffect(() => {
    const el = box.current!;
    const grow = () => {
      let kept = hold ? ROW : 0;
      for (const c of el.querySelectorAll<HTMLElement>('[data-keep]'))
        kept += Number(c.dataset.keep) || 0;
      const now = Math.max(el.offsetHeight, kept);
      setHeld((h) => (h.host === host && h.most >= now ? h : { host, most: now }));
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
  host: MatchHost;
  ending: Ending;
  below?: ReactNode;
  hold?: boolean;
  children: (h: MatchHost) => ReactNode;
}) {
  const [last, setRefusal] = useState<{ reason: string; host: MatchHost } | null>(null);
  const refusal = last?.host === host ? last : null;
  const watched = useMemo<MatchHost>(
    () => ({
      get: () => host.get(),
      subscribe: (l) => host.subscribe(l),
      close: () => host.close(),
      run: host.run,
      async move(m) {
        const out = await host.move(m);
        setRefusal(out.ok ? null : { reason: out.reason, host });
        return out;
      },
    }),
    [host],
  );
  useEffect(() => {
    if (!refusal) return;
    const t = setTimeout(() => setRefusal(null), 3500);
    return () => clearTimeout(t);
  }, [refusal]);
  const seen = useObservation(ending.host);
  return (
    <>
      {children(watched)}
      {!seen.result && (
        <div className="play-status" role="status">
          {refusal && <span className="play-refusal">{refusal.reason}</span>}
        </div>
      )}
      {!seen.result && below !== undefined && (
        <Below host={host} hold={hold}>
          {below}
        </Below>
      )}
    </>
  );
}

function Outcome({
  host,
  onRestart,
  restartLabel,
  action,
  extra,
}: {
  host: MatchHost;
  onRestart?: () => void;
  restartLabel: string;
  action?: ReactNode;
  extra?: ReactNode;
}) {
  const seen = useObservation(host);
  if (!seen.result) return null;
  return (
    <div className="play-result">
      <div className="play-status" role="status">
        <strong>{verdict(seen)}</strong>
        {onRestart && (
          <Button kind="primary" onClick={onRestart}>
            {restartLabel}
          </Button>
        )}
        {action}
      </div>
      {extra && <div className="play-extra">{extra}</div>}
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
  below,
  hold,
  onLog,
  offline,
}: {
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
  /** Shown beside the result. */
  action?: ReactNode;
  /** Shown under the result. */
  extra?: ReactNode;
  /** Shown under the game while it is played. */
  below?: ReactNode;
  /** Keeps a row free for `below` before it first appears. */
  hold?: boolean;
  /** Receives console output from an editor preview frame. */
  onLog?: (lines: LogLine[]) => void;
  /** Shows the copy of the game saved on this device. */
  offline?: boolean;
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
      style={{ '--stage': height ? `${height}px` : undefined } as CSSProperties}
    >
      {host && ending ? (
        <>
          <Refusal host={host} ending={ending} below={below} hold={hold}>
            {(h) => (
              <GameFrame
                src={src}
                title={title}
                host={h}
                onFail={onFail}
                onLog={onLog}
                offline={offline}
                ending={ending}
              />
            )}
          </Refusal>
          <Outcome
            host={ending.host}
            onRestart={onRestart}
            restartLabel={restartLabel}
            action={action}
            extra={extra}
          />
        </>
      ) : (
        <div className="play-wait">
          <Spinner />
        </div>
      )}
    </div>
  );
}
