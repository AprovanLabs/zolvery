import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react';
import { pagePath, type Spot, topicAbout, topicName } from 'zolvery/browse';
import { playerCount } from 'zolvery/platform';
import { plural } from '../app/format';
import { still } from '../app/motion';
import { keepPlace, Link, placeKept } from '../app/router';
import { GameIcon, Icon, RowButton, Section } from '../app/ui';

const PLACE = 'featured';
/** Cards either side of the one shown whose icons load ahead. */
const AHEAD = 2;

/**
 * The featured tags, `across` cards at a time. Swiping, the arrows, and the
 * arrow keys turn them.
 */
export function Spotlight({ spots, across = 1 }: { spots: Spot[]; across?: number }) {
  const track = useRef<HTMLDivElement>(null);
  const last = Math.max(0, spots.length - across);
  const [start] = useState(() => Math.min(placeKept(PLACE) ?? 0, last));
  const [at, setAt] = useState(start);
  const [turned, setTurned] = useState(false);
  // Where a turn under way is headed, so quick presses add up.
  const goal = useRef<number | null>(null);
  const shown = useRef(start);
  const settle = useRef(0);

  const step = () => {
    const el = track.current!;
    const [a, b] = [el.children[0], el.children[1]] as (HTMLElement | undefined)[];
    return a && b ? b.offsetLeft - a.offsetLeft || 1 : 1;
  };
  const mark = (i: number) => {
    if (i === shown.current) return;
    shown.current = i;
    setAt(i);
    setTurned(true);
    keepPlace(PLACE, i);
  };

  useLayoutEffect(() => {
    const el = track.current!;
    const place = () => {
      goal.current = null;
      if (shown.current > last) mark(last);
      el.scrollLeft = shown.current * step();
    };
    place();
    let width = el.clientWidth;
    const o = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      place();
    });
    o.observe(el);
    return () => {
      o.disconnect();
      clearTimeout(settle.current);
    };
  }, [last]);

  const turn = (by: number) => {
    const i = Math.max(0, Math.min(last, (goal.current ?? shown.current) + by));
    if (i === (goal.current ?? shown.current)) return null;
    const el = track.current!;
    goal.current = i;
    mark(i);
    el.scrollTo({ left: i * step(), behavior: still() ? 'instant' : 'smooth' });
    // A turn the browser cut short must not hold the count.
    clearTimeout(settle.current);
    settle.current = window.setTimeout(letGo, 1500);
    return el.children[i] as HTMLElement;
  };
  const follow = () => {
    const x = track.current!.scrollLeft / step();
    if (goal.current !== null) {
      if (Math.abs(x - goal.current) < 0.02) goal.current = null;
      return;
    }
    mark(Math.max(0, Math.min(last, Math.round(x))));
  };
  const letGo = () => {
    goal.current = null;
  };
  const keys = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    turn(by)?.focus({ preventScroll: true });
  };
  const arrow = (by: 1 | -1) => (
    <RowButton
      icon={by > 0 ? 'next' : 'prev'}
      label={by > 0 ? 'Next featured' : 'Previous featured'}
      hint={by > 0 ? 'Next' : 'Previous'}
      // Stays focusable at either end, so the keyboard keeps its place.
      aria-disabled={by > 0 ? at >= last : at <= 0}
      onClick={() => turn(by * across)}
    />
  );

  return (
    <Section
      replay="show"
      title="Featured"
      aside={
        last > 0 && (
          <span className="spot-turn">
            {arrow(-1)}
            {arrow(1)}
          </span>
        )
      }
    >
      <div
        ref={track}
        className="spots"
        onScroll={follow}
        onPointerDown={letGo}
        onWheel={letGo}
        onTouchStart={letGo}
      >
        {spots.map((spot, i) => {
          const topic = { tag: spot.tag };
          const left = spot.count - spot.games.length;
          const seen = i >= at && i < at + across;
          return (
            <Link
              key={spot.tag}
              className="spot"
              to={pagePath(topic)}
              tabIndex={seen ? 0 : -1}
              data-current={seen || undefined}
              draggable={false}
              onKeyDown={keys}
            >
              <div>
                <h3>{topicName(topic)}</h3>
                <p>{topicAbout(topic)}</p>
              </div>
              <span className="spot-icons" aria-hidden="true">
                {spot.games.map((g) => (
                  <GameIcon
                    key={g.slug}
                    src={g.icon}
                    name={g.manifest.name}
                    lazy={!turned || i < at - AHEAD || i >= at + across + AHEAD}
                  />
                ))}
                {left > 0 && <i>+{left}</i>}
              </span>
              <span className="spot-foot">
                <span>
                  {spot.trending && <em className="rising">Trending · </em>}
                  {plural(spot.count, 'game')} · {playerCount(spot.players.min, spot.players.max)}
                </span>
                <b>
                  Browse
                  <Icon name="next" size={14} />
                </b>
              </span>
            </Link>
          );
        })}
      </div>
      {last > 0 && (
        <span className="sr-only" aria-live="polite">
          {turned &&
            `${topicName({ tag: spots[Math.min(at, last)].tag })}, ${at + 1} of ${spots.length}`}
        </span>
      )}
    </Section>
  );
}
