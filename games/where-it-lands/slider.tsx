import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import { useKeys } from 'zolvery';

/** A stretch of the line, drawn behind the marker. Later bands lie on top. */
export interface Band {
  from: number;
  to: number;
  /** A short mark beside the band, such as its points. */
  label?: string;
  strong?: boolean;
}

const vars = (v: Record<string, number>) => v as CSSProperties;

/**
 * A straight line between two labeled ends. Drag or tap to place the marker,
 * or use the arrow keys. Without `onChange` it only shows.
 */
export function Slider({
  ends,
  max = 100,
  value,
  onChange,
  onEnter,
  bands = [],
  ghost,
  upright,
  label,
}: {
  ends: readonly [string, string];
  max?: number;
  /** Where the marker is, or null before it is placed. */
  value: number | null;
  onChange?: (value: number) => void;
  onEnter?: () => void;
  bands?: Band[];
  /** An earlier place, shown faintly. */
  ghost?: { at: number; label: string };
  upright: boolean;
  label: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const held = useRef<{ id: number; grip: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const live = !!onChange;
  const now = value ?? max / 2;
  const clamp = (v: number) => Math.max(0, Math.min(max, Math.round(v)));
  const share = (v: number) => Math.max(0, Math.min(max, v)) / max;

  const along = (e: PointerEvent) => {
    const r = rail.current!.getBoundingClientRect();
    return upright ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
  };
  const drop = (e: PointerEvent) => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    setDragging(false);
  };

  const key = (k: string, e: { shiftKey: boolean }) => {
    if (!live) return false;
    const by = (e.shiftKey ? 10 : 2) * (max / 100);
    const ahead = upright ? 'ArrowDown' : 'ArrowRight';
    const back = upright ? 'ArrowUp' : 'ArrowLeft';
    let to: number;
    if (k === ahead || k === (upright ? 'ArrowRight' : 'ArrowUp')) to = now + by;
    else if (k === back || k === (upright ? 'ArrowLeft' : 'ArrowDown')) to = now - by;
    else if (k === 'PageDown') to = now + (upright ? 10 : -10) * (max / 100);
    else if (k === 'PageUp') to = now + (upright ? -10 : 10) * (max / 100);
    else if (k === 'Home') to = 0;
    else if (k === 'End') to = max;
    else return false;
    onChange(clamp(to));
    // Enter then locks in, even when the key came from elsewhere on the page.
    (rail.current?.parentElement as HTMLElement | null)?.focus({ preventScroll: true });
    return true;
  };
  useKeys(live ? (k, e) => key(k, e) : undefined);

  const said = (v: number) => {
    const p = Math.round(share(v) * 100);
    if (p === 50) return 'Halfway';
    return p < 50 ? `${100 - p * 2}% toward ${ends[0]}` : `${p * 2 - 100}% toward ${ends[1]}`;
  };

  const mid = bands.find((b) => b.strong);
  const target = mid ? (mid.from + mid.to) / 2 : null;
  const told =
    [value !== null && said(value), target !== null && `Target: ${said(target)}`]
      .filter(Boolean)
      .join('. ') || (live ? 'Not placed yet' : 'Hidden');

  return (
    <div className="w-slider" data-upright={upright || undefined}>
      <b className="w-end">{ends[0]}</b>
      <div
        className="w-track"
        data-live={live || undefined}
        data-dragging={dragging || undefined}
        role="slider"
        tabIndex={live ? 0 : -1}
        aria-label={label}
        aria-orientation={upright ? 'vertical' : 'horizontal'}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(value ?? target ?? max / 2)}
        aria-valuetext={told}
        aria-readonly={!live || undefined}
        onPointerDown={(e) => {
          if (!live || e.button !== 0 || held.current) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const at = along(e);
          // Taking hold of the marker keeps it from jumping under the finger.
          const on = (e.target as Element).closest('.w-marker');
          held.current = { id: e.pointerId, grip: on ? at - share(now) : 0 };
          setDragging(true);
          if (!on) onChange(clamp(at * max));
        }}
        onPointerMove={(e) => {
          const h = held.current;
          if (!live || h?.id !== e.pointerId) return;
          onChange(clamp((along(e) - h.grip) * max));
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
        onKeyDown={(e: KeyboardEvent) => {
          if (live && e.key === 'Enter' && !e.repeat && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      >
        <div className="w-rail" ref={rail}>
          <div className="w-line">
            {!bands.length &&
              !(live && value === null) &&
              [0.25, 0.5, 0.75].map((t) => (
                <i key={t} className="w-tick" style={vars({ '--at': t })} />
              ))}
            {bands.map((b) => (
              <i
                key={`${b.from}:${b.to}`}
                className="w-band"
                data-from={b.from <= 0 || undefined}
                data-to={b.to >= max || undefined}
                data-strong={b.strong || undefined}
                style={vars({ '--at': share(b.from), '--len': share(b.to) - share(b.from) })}
              />
            ))}
            {live && value === null && <span className="w-empty">Tap the line</span>}
          </div>
          {bands.map(
            (b) =>
              b.label &&
              (b.strong ? (
                <span
                  key="mid"
                  className="w-worth"
                  data-strong
                  style={vars({ '--at': share((b.from + b.to) / 2) })}
                >
                  {b.label}
                </span>
              ) : (
                sides(b, bands, max).map((at) => (
                  <span key={at} className="w-worth" style={vars({ '--at': share(at) })}>
                    {b.label}
                  </span>
                ))
              )),
          )}
          {ghost && (
            <span
              className="w-ghost"
              style={vars({ '--at': share(ghost.at), '--pull': share(ghost.at) })}
            >
              <i />
              <small>{ghost.label}</small>
            </span>
          )}
          {value !== null && (
            <span className="w-marker" style={vars({ '--at': share(value) })}>
              <i />
            </span>
          )}
        </div>
      </div>
      <b className="w-end">{ends[1]}</b>
    </div>
  );
}

/** The middles of what shows of a band on either side of the one above it. */
function sides(b: Band, all: Band[], max: number): number[] {
  const top = all[all.indexOf(b) + 1];
  const from = Math.max(0, b.from);
  const to = Math.min(max, b.to);
  if (!top) return [(from + to) / 2];
  const out: number[] = [];
  if (top.from - from >= max * 0.06) out.push((from + top.from) / 2);
  if (to - top.to >= max * 0.06) out.push((top.to + to) / 2);
  return out;
}
