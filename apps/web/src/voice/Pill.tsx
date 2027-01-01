// The one pill that shows what was heard and what will happen.
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from 'react';
import { still } from '../app/motion';
import { type Control, type Face, question } from './control';
import { Glyph, type IconKey } from './icons';

const words = (t: string) => t.replace(/[.]+$/, '');
const quote = (t?: string) => (t ? `“${words(t)}”` : undefined);

const Badge = ({ icon, look }: { icon: IconKey; look?: 'dim' | 'ok' }) => (
  <span className="voice-badge" data-look={look}>
    <Glyph name={icon} />
  </span>
);

const Text = ({ title, sub, why }: { title: string; sub?: string; why?: boolean }) => (
  <span className="voice-text">
    <b>{title}</b>
    {sub && <span data-why={why || undefined}>{sub}</span>}
  </span>
);

const Act = ({
  onClick,
  strong,
  children,
}: {
  onClick: () => void;
  strong?: boolean;
  children: ReactNode;
}) => (
  <button type="button" className="voice-act" data-strong={strong || undefined} onClick={onClick}>
    {children}
  </button>
);

const Wave = ({ busy }: { busy?: boolean }) => (
  <span className="voice-wave" data-busy={busy || undefined} aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
    <i />
  </span>
);

/** What a screen reader hears. Words still arriving are left out. */
export function announce(f: Face): string {
  switch (f.kind) {
    case 'idle':
      return f.note ?? 'Listening';
    case 'paused':
      return f.why ?? 'Voice paused';
    case 'hear':
      return '';
    case 'go':
      return f.ms ? `${f.label}. Say cancel to stop.` : question(f.label, f.caution);
    case 'ask':
      if (f.chosen !== undefined) return f.options[f.chosen];
      return `${f.title} ${f.options.map((o, i) => `${i + 1}: ${o}.`).join(' ')}`;
    case 'done':
      return f.label;
    case 'note':
      return f.list ? `${f.label}: ${f.list.join('. ')}` : f.label;
  }
}

function Body({ f, c, typed }: { f: Face; c: Control; typed: boolean }) {
  switch (f.kind) {
    case 'idle':
      if (typed) return <span className="voice-quiet">{f.note ?? 'Type a move'}</span>;
      return (
        <button
          type="button"
          className="voice-row voice-tap"
          title="Pause listening"
          onClick={c.pause}
        >
          <span className="voice-mic">
            <Glyph name="mic" />
          </span>
          <span>{f.note ?? 'Listening'}</span>
        </button>
      );
    case 'paused':
      return (
        <button type="button" className="voice-row voice-tap" onClick={c.start}>
          <span className="voice-mic">
            <Glyph name={f.why ? 'micoff' : 'mic'} />
          </span>
          {f.why ? <Text title={f.why} sub="Tap to try again" /> : <span>Tap to talk</span>}
        </button>
      );
    case 'hear':
      return (
        <div className="voice-row">
          <Wave busy={f.busy} />
          <b className="voice-said">
            {words(f.heard)
              .split(/\s+/)
              .map((w, i) => (
                <span key={i}>{w} </span>
              ))}
          </b>
        </div>
      );
    case 'go':
      return (
        <div className="voice-row">
          <span className="voice-ring" data-held={f.held || undefined}>
            <svg className="voice-arc" viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="18" />
              <circle
                cx="20"
                cy="20"
                r="18"
                pathLength={1}
                data-run={f.ms && !f.held ? true : undefined}
                style={{ '--run': `${f.ms}ms` } as CSSProperties}
              />
            </svg>
            <Glyph name={f.icon} />
          </span>
          <Text title={f.label} sub={f.caution ?? quote(f.heard)} why={!!f.caution} />
          {!f.ms && (
            <Act strong onClick={c.confirm}>
              Play
            </Act>
          )}
          <Act onClick={c.cancel}>Cancel</Act>
        </div>
      );
    case 'ask':
      return (
        <div className="voice-col">
          <div className="voice-row">
            <Badge icon="q" />
            <Text title={f.title} sub={quote(f.heard)} />
            <Act onClick={c.cancel}>Cancel</Act>
          </div>
          <div className="voice-opts" data-chosen={f.chosen !== undefined || undefined}>
            {f.options.map((o, i) => (
              <button
                key={o}
                type="button"
                className="voice-opt"
                data-on={f.chosen === i || undefined}
                style={{ '--i': i } as CSSProperties}
                onClick={() => c.choose(i)}
              >
                <em>{i + 1}</em>
                <span>{o}</span>
              </button>
            ))}
          </div>
        </div>
      );
    case 'done':
      return (
        <div className="voice-row">
          <Badge icon="yes" look="ok" />
          <Text title={f.label} />
        </div>
      );
    case 'note': {
      const top = (
        <div className="voice-row">
          <Badge icon={f.icon} look={f.icon === 'x' ? 'dim' : undefined} />
          <Text title={f.label} sub={quote(f.heard)} />
        </div>
      );
      if (!f.list) return top;
      return (
        <div className="voice-col">
          {top}
          <ul className="voice-list" data-many={f.list.length > 7 || undefined}>
            {f.list.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      );
    }
  }
}

export function Pill({ face, control, typed }: { face: Face; control: Control; typed: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const was = useRef<{ w: number; h: number } | null>(null);
  const key =
    face.kind === 'go' || face.kind === 'done' || face.kind === 'note'
      ? face.kind + face.label
      : face.kind;

  // The pill grows or shrinks from its last size.
  useLayoutEffect(() => {
    const el = box.current!;
    const inner = el.firstElementChild as HTMLElement;
    for (const a of el.getAnimations()) a.cancel();
    const now = { w: inner.offsetWidth, h: inner.offsetHeight };
    const from = was.current;
    was.current = now;
    if (!from || still() || (from.w === now.w && from.h === now.h)) return;
    el.animate(
      [
        { width: `${from.w}px`, height: `${from.h}px` },
        { width: `${now.w}px`, height: `${now.h}px` },
      ],
      { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  }, [face]);

  return (
    <div
      ref={box}
      className="voice-pill"
      data-kind={face.kind}
      data-shake={(face.kind === 'note' && face.shake) || undefined}
    >
      <div key={key} className="voice-face">
        <Body f={face} c={control} typed={typed} />
      </div>
    </div>
  );
}
