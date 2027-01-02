// The one pill that shows what was heard and what will happen.
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from 'react';
import type { CardLook } from 'zolvery/locate';
import { still } from '../app/motion';
import { brief, type Chip, fanned } from './chips';
import { type Control, type Face, type Form, listed, question, wondered } from './control';
import { Glyph, type IconKey } from './icons';
import { type Off, usePress } from './press';

const words = (t: string) => t.replace(/[.]+$/, '');
const quote = (t?: string) => (t ? `“${words(t)}”` : undefined);

const Badge = ({ icon, look }: { icon: IconKey; look?: 'dim' | 'ok' }) => (
  <span className="voice-badge" data-look={look}>
    <Glyph name={icon} />
  </span>
);

const Suit = ({ card }: { card: CardLook }) => (
  <svg className="voice-suit" viewBox="0 0 24 24" aria-hidden="true">
    <path d={card.suit} fill="currentColor" />
  </svg>
);

/** A label with its playing cards drawn. */
const Brief = ({ text }: { text: string }) => (
  <>
    {brief(text).map((p, i) =>
      typeof p === 'string' ? (
        p
      ) : (
        <span key={i} className="voice-pip" data-red={p.red || undefined}>
          {p.rank}
          <Suit card={p} />
        </span>
      ),
    )}
  </>
);

/**
 * Title and a line under it, fitted to the pill's height. The steps tried in
 * turn are styled in `voice.css` by `data-fit`.
 */
function Text({ title, sub, why }: { title: string; sub?: string; why?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const room = Number.parseFloat(getComputedStyle(el).getPropertyValue('--voice-lines')) || 44;
    const b = el.firstElementChild as HTMLElement;
    const steps = why ? ['0', '2', '3'] : sub ? ['0', '1', '2', '3'] : ['1', '2', '3'];
    for (const step of steps) {
      el.dataset.fit = step;
      el.dataset.try = '';
      const under = el.lastElementChild as HTMLElement;
      const fits =
        el.offsetHeight <= room &&
        (step !== '0' ||
          (b.offsetHeight < 24 && (!why || under.scrollWidth <= under.clientWidth + 1)));
      delete el.dataset.try;
      if (fits) break;
    }
  }, [title, sub, why]);
  return (
    <span ref={box} className="voice-text" data-why={why || undefined}>
      <b>{title}</b>
      {sub && <span>{sub}</span>}
    </span>
  );
}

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

const Cancel = ({ c }: { c: Control }) => (
  <button
    type="button"
    className="voice-act voice-x"
    aria-label="Cancel"
    title="Cancel"
    onClick={c.cancel}
  >
    <Glyph name="x" />
  </button>
);

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function One({ chip, i }: { chip: Chip; i: number }) {
  const pips = chip.look === 'die' ? PIPS[+chip.text] : undefined;
  return (
    <li
      className="voice-chip"
      data-look={chip.look}
      data-red={chip.card?.red || undefined}
      aria-label={chip.label}
      title={chip.label}
      style={{ '--i': i } as CSSProperties}
    >
      {chip.card ? (
        <>
          {chip.card.rank}
          <Suit card={chip.card} />
        </>
      ) : pips ? (
        <svg className="voice-pips" viewBox="0 0 24 24" aria-hidden="true">
          {pips.map((n) => (
            <circle key={n} cx={6 + (n % 3) * 6} cy={6 + Math.floor(n / 3) * 6} r={2.4} />
          ))}
        </svg>
      ) : chip.look ? (
        chip.text
      ) : (
        <span>
          <Brief text={chip.text} />
        </span>
      )}
    </li>
  );
}

const More = ({ n }: { n: number }) =>
  n > 0 ? (
    <li className="voice-more" aria-label={`and ${n} more`}>
      +{n}
    </li>
  ) : null;

/** How long one page of examples stays. */
const PAGE = 2600;

/** Examples that fit in the pill's height, a page at a time when they don't all fit. */
function Some({ title, list, more }: { title: string; list: Chip[]; more: number }) {
  const box = useRef<HTMLUListElement>(null);
  const rest = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const left = rest.current!;
    const all = [...el.children] as HTMLElement[];
    const room = Number.parseFloat(getComputedStyle(el).maxHeight) || 44;
    const count = (k: number) => {
      left.hidden = !k;
      left.textContent = k ? `+${k} more` : '';
    };
    const only = (from: number, to: number) => {
      for (const [i, c] of all.entries()) c.hidden = i < from || i >= to;
    };
    // Measured at the full width, then held there so nothing wraps again.
    el.style.width = '';
    el.dataset.try = '';
    count(more + list.length);
    const wide = Math.ceil(el.getBoundingClientRect().width);
    const pages: [number, number][] = [];
    for (let from = 0; from < all.length; ) {
      let to = from + 1;
      only(from, to);
      while (to < all.length) {
        all[to].hidden = false;
        if (all[to].offsetTop + all[to].offsetHeight > room + 1) break;
        to++;
      }
      pages.push([from, to]);
      from = to;
    }
    only(0, pages[0][1]);
    delete el.dataset.try;
    const wrapped = all.slice(0, pages[0][1]).some((c) => c.offsetTop > all[0].offsetTop + 4);
    if (wrapped || pages.length > 1) el.style.width = `${wide}px`;
    const turn = (i: number) => {
      const [from, to] = pages[i % pages.length];
      only(from, to);
      count(more + list.length - (to - from));
    };
    turn(0);
    if (pages.length < 2) return;
    let i = 0;
    const timer = setInterval(() => turn(++i), PAGE);
    return () => clearInterval(timer);
  }, [list, more]);
  return (
    <>
      <span className="voice-lead">
        <b>{title}</b>
        <span ref={rest} />
      </span>
      <ul ref={box} className="voice-list" data-form="some">
        {list.map((c, i) => (
          <One key={c.label} chip={c} i={i} />
        ))}
      </ul>
    </>
  );
}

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
      return f.why ?? (f.tip ? `Voice paused. ${f.tip}` : 'Voice paused');
    case 'hear':
      return '';
    case 'go':
      if (f.guess) return `${wondered(f.label)} Say cancel to stop.`;
      return f.ms ? `${f.label}. Say cancel to stop.` : question(f.label, f.caution);
    case 'ask':
      if (f.chosen !== undefined) return f.options[f.chosen];
      return `${f.title} ${f.options.map((o, i) => `${i + 1}: ${o}.`).join(' ')}`;
    case 'done':
      return f.label;
    case 'note':
      if (f.tip) return `${f.label}. ${f.tip}.`;
      return f.list ? `${f.label}: ${listed(f)}` : f.label;
  }
}

/** Draws the options of a row smaller when one needs a third line. */
function Options({ form, chosen, children }: { form: Form; chosen: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (form !== 'row') return;
    const all = [...box.current!.children] as HTMLElement[];
    for (const o of all) delete o.dataset.tight;
    const long = all.some((o) => {
      const t = o.lastElementChild as HTMLElement;
      return t.offsetHeight > 34 || t.scrollWidth > t.clientWidth + 1;
    });
    if (long) for (const o of all) o.dataset.tight = '';
  });
  return (
    <div ref={box} className="voice-opts" data-form={form} data-chosen={chosen || undefined}>
      {children}
    </div>
  );
}

const orList = (n: number) =>
  `${Array.from({ length: n - 1 }, (_, i) => i + 1).join(', ')} or ${n}`;

type What = 'move' | 'command';

function Body({ f, c, typed, what }: { f: Face; c: Control; typed: boolean; what: What }) {
  switch (f.kind) {
    case 'idle':
      if (typed) return <span className="voice-quiet">{f.note ?? `Type a ${what}`}</span>;
      return (
        <button
          type="button"
          className="voice-row voice-tap"
          title="Pause listening. Hold for more"
          onClick={c.pause}
        >
          <span className="voice-mic">
            <Glyph name="mic" />
          </span>
          <span className="voice-idle">{f.note ?? 'Listening'}</span>
        </button>
      );
    case 'paused':
      return (
        <button type="button" className="voice-row voice-tap" onClick={c.start}>
          <span className="voice-mic">
            <Glyph name={f.why ? 'micoff' : 'mic'} />
          </span>
          {f.why ? (
            <Text title={f.why} sub="Tap to try again" />
          ) : f.tip ? (
            <Text title="Tap to talk" sub={f.tip} />
          ) : (
            <span className="voice-idle">Tap to talk</span>
          )}
        </button>
      );
    case 'hear':
      return (
        <div className="voice-row">
          <Wave busy={f.busy} />
          <b className="voice-said">
            <span>
              {words(f.heard)
                .split(/\s+/)
                .map((w, i) => (
                  <span key={i}>{w} </span>
                ))}
            </span>
          </b>
        </div>
      );
    case 'go':
      return (
        <div className="voice-row" data-why={f.caution ? true : undefined}>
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
          <Text
            title={f.guess ? wondered(f.label) : f.label}
            sub={f.caution ?? quote(f.heard)}
            why={!!f.caution}
          />
          {(!f.ms || f.guess) && (
            <Act strong onClick={c.confirm}>
              {what === 'move' ? 'Play' : 'Go'}
            </Act>
          )}
          <Cancel c={c} />
        </div>
      );
    case 'ask': {
      const form = f.form ?? 'open';
      const one = f.options.length === 1;
      const opts = (
        <Options form={form} chosen={f.chosen !== undefined}>
          {f.options.map((o, i) => (
            <button
              key={o}
              type="button"
              className="voice-opt"
              aria-label={`${i + 1} ${o}`}
              title={form === 'board' ? o : undefined}
              data-on={f.chosen === i || undefined}
              style={{ '--i': i } as CSSProperties}
              onClick={() => c.choose(i)}
            >
              <em>{i + 1}</em>
              {form !== 'board' && (
                <span>
                  <Brief text={f.parts?.[i] ?? o} />
                </span>
              )}
            </button>
          ))}
        </Options>
      );
      if (form === 'open')
        return (
          <div className="voice-row" data-ask="open">
            <div className="voice-col">
              {one ? <Text title={f.title} /> : <span className="sr-only">{f.title}</span>}
              {opts}
            </div>
            <Cancel c={c} />
          </div>
        );
      return (
        <div className="voice-row" data-ask={form}>
          {form === 'board' ? (
            <Text title={f.title} sub={`${typed ? 'Type' : 'Say'} ${orList(f.options.length)}`} />
          ) : one ? (
            <>
              <span className="sr-only">{f.title}</span>
              <b className="voice-lead" aria-hidden="true">
                Did you mean
              </b>
            </>
          ) : f.lead ? (
            <>
              <span className="sr-only">{f.title}</span>
              <b className="voice-lead">{f.lead}</b>
            </>
          ) : (
            <span className="sr-only">{f.title}</span>
          )}
          {opts}
          <Cancel c={c} />
        </div>
      );
    }
    case 'done':
      return (
        <div className="voice-row">
          <Badge icon="yes" look="ok" />
          <Text title={f.label} />
        </div>
      );
    case 'note': {
      const list = f.list;
      if (list && f.form === 'board')
        return (
          <div className="voice-row">
            <Badge icon={f.icon} />
            <Text title={f.label} sub={`${typed ? 'Type' : 'Say'} the ones you want`} />
          </div>
        );
      if (list && f.form === 'open')
        return (
          <div className="voice-col">
            <div className="voice-row">
              <Badge icon={f.icon} />
              <Text title={f.label} />
            </div>
            <ul className="voice-list" data-form="open">
              {list.map((x, i) => (
                <One key={x.label} chip={x} i={i} />
              ))}
              <More n={f.more ?? 0} />
            </ul>
          </div>
        );
      if (list)
        return (
          <div className="voice-row" data-list={f.form}>
            {f.form === 'some' ? (
              <Some title={f.label} list={list} more={f.more ?? 0} />
            ) : (
              <>
                <b className="voice-lead">{f.label}</b>
                <ul className="voice-list" data-form="row" data-fan={fanned(list) || undefined}>
                  {list.map((x, i) => (
                    <One key={x.label} chip={x} i={i} />
                  ))}
                </ul>
              </>
            )}
          </div>
        );
      return (
        <div className="voice-row">
          <Badge icon={f.icon} look={f.icon === 'x' ? 'dim' : undefined} />
          <Text title={f.label} sub={f.tip ?? quote(f.heard)} why={!!f.tip} />
        </div>
      );
    }
  }
}

/** What holding the pill offers. */
function Leaving({
  off,
  leave,
  close,
}: {
  off: Off[];
  leave: (run: Off['run']) => void;
  close: (keys: boolean) => void;
}) {
  const x = (
    <button
      type="button"
      className="voice-act voice-x"
      aria-label="Close"
      title="Close"
      onClick={(e) => close(e.detail === 0)}
    >
      <Glyph name="x" />
    </button>
  );
  if (off.length === 1)
    return (
      <div className="voice-row">
        <button
          type="button"
          className="voice-act voice-off"
          data-strong
          onClick={() => leave(off[0].run)}
        >
          <Glyph name="micoff" />
          Turn off {off[0].name}
        </button>
        {x}
      </div>
    );
  return (
    <div className="voice-col">
      <div className="voice-row">
        <Badge icon="micoff" />
        <Text title="Turn off voice for" />
        {x}
      </div>
      <div className="voice-opts" data-form="open">
        {[
          ...off,
          {
            name: 'both',
            short: 'Both',
            run: (resume: boolean) => {
              for (const o of off) o.run(resume);
            },
          },
        ].map((o, i) => (
          <button
            key={o.name}
            type="button"
            className="voice-opt"
            aria-label={o.name === 'both' ? 'Turn off both' : `Turn off ${o.name}`}
            style={{ '--i': i } as CSSProperties}
            onClick={() => leave(o.run)}
          >
            <span>{o.short}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Pill({
  face,
  control,
  typed,
  what = 'move',
  off,
}: {
  face: Face;
  control: Control;
  typed: boolean;
  what?: What;
  off: Off[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const was = useRef<{ w: number; h: number } | null>(null);
  const { menu, close, leave, on } = usePress(box, control, typed);
  const key = menu
    ? 'menu'
    : face.kind === 'go' || face.kind === 'done' || face.kind === 'note'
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
  }, [face, menu]);

  return (
    <div
      ref={box}
      className="voice-pill unselectable"
      data-kind={menu ? 'menu' : face.kind}
      data-open={
        (menu
          ? off.length > 1
          : (face.kind === 'ask' || face.kind === 'note') && face.form === 'open') || undefined
      }
      data-shake={(face.kind === 'note' && face.shake) || undefined}
      {...on}
    >
      <div key={key} className="voice-face">
        {menu ? (
          <Leaving off={off} leave={leave} close={close} />
        ) : (
          <Body f={face} c={control} typed={typed} what={what} />
        )}
      </div>
    </div>
  );
}
