// Building blocks for pages where people review and manage things. See DESIGN.md.
import {
  Fragment,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useAction } from './actions';
import { Link } from './router';
import { Button, Icon, type IconName, Problem, Toast } from './ui';
import './manage.css';

/** A word or two about the state of something. `strong` draws attention to it. */
export const Tag = ({ strong, children }: { strong?: boolean; children: ReactNode }) => (
  <span className="tag" data-strong={strong || undefined}>
    {children}
  </span>
);

/** An icon in the place a `GameIcon` or `Avatar` would take. */
export const Glyph = ({ name, size = 36 }: { name: IconName; size?: number }) => (
  <span className="glyph" style={{ width: size, height: size }}>
    <Icon name={name} size={Math.round(size / 2)} />
  </span>
);

/** Short facts on one line. Empty ones are left out. */
export function Facts({ of }: { of: readonly ReactNode[] }) {
  return of
    .filter((f) => f !== null && f !== undefined && f !== false && f !== '')
    .map((f, i) => (
      <Fragment key={i}>
        {i > 0 && ' · '}
        {f}
      </Fragment>
    ));
}

/** What a list shows while it holds nothing. */
export function Empty({
  icon = 'check',
  title,
  action,
  children,
}: {
  icon?: IconName;
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Glyph name={icon} size={40} />
      <p>
        <b>{title}</b>
        {children && <> {children}</>}
      </p>
      {action}
    </div>
  );
}

/** A list of `Item`s, divided by hairlines. */
export const Items = ({ children, label }: { children: ReactNode; label?: string }) => (
  <ul className="items" aria-label={label}>
    {children}
  </ul>
);

/** One thing to look over: a report, a message, or a setting with its actions. */
export function Item({
  label,
  article,
  icon,
  title,
  to,
  facts,
  end,
  actions,
  children,
}: {
  /** Names the item for assistive technology. */
  label?: string;
  /** Marks the item as a piece of content in its own right. */
  article?: boolean;
  icon?: ReactNode;
  title: ReactNode;
  to?: string | null;
  facts?: readonly ReactNode[];
  /** A value, tag, or single action at the end of the heading. */
  end?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const inner = (
    <>
      <div className="item-head">
        {icon}
        <div className="item-name">
          <h3>{to ? <Link to={to}>{title}</Link> : title}</h3>
          {facts && (
            <p>
              <Facts of={facts} />
            </p>
          )}
        </div>
        {end && <div className="item-end">{end}</div>}
      </div>
      {children}
      {actions}
    </>
  );
  return article ? (
    <li className="item">
      <article className="item-body" aria-label={label}>
        {inner}
      </article>
    </li>
  ) : (
    <li className="item item-body" aria-label={label}>
      {inner}
    </li>
  );
}

/** Words or content someone sent, set apart from what surrounds them. */
export const Quote = ({ children }: { children: ReactNode }) => (
  <div className="quote">{children}</div>
);

/** Content shown as it was written. */
export const Excerpt = ({ children }: { children: string }) => (
  <pre className="excerpt">{children}</pre>
);

/** Detail that unfolds under a quiet control. */
export const Fold = ({
  label,
  open,
  children,
}: {
  label: ReactNode;
  open?: boolean;
  children: ReactNode;
}) => (
  <details className="fold" open={open}>
    <summary>
      <Icon name="next" size={14} />
      {label}
    </summary>
    <div>{children}</div>
  </details>
);

/** A few figures side by side. */
export const Figures = ({ of }: { of: readonly { label: string; value: ReactNode }[] }) => (
  <dl className="figures">
    {of.map((f) => (
      <div key={f.label}>
        <dt>{f.label}</dt>
        <dd>{f.value}</dd>
      </div>
    ))}
  </dl>
);

/** Controls above a list. */
export const Toolbar = ({ children }: { children: ReactNode }) => (
  <div className="toolbar">{children}</div>
);

/** Actions that stay at the foot of the screen while a long list scrolls. */
export const Dock = ({
  above,
  children,
  end,
}: {
  /** An error or progress over the actions. */
  above?: ReactNode;
  children?: ReactNode;
  end: ReactNode;
}) => (
  <div className="dock">
    {above}
    <div className="dock-row">
      <div className="dock-start">{children}</div>
      <div className="actions">{end}</div>
    </div>
  </div>
);

/** A stack of related pieces with even spacing. */
export const Stack = ({ children }: { children: ReactNode }) => (
  <div className="stack">{children}</div>
);

/**
 * A row of actions with one that asks first. `children` are the other
 * actions, hidden while it asks, and `before` leads the row.
 */
export function Confirm({
  label,
  confirm,
  note,
  kind = 'secondary',
  icon,
  disabled,
  error,
  run,
  before,
  children,
}: {
  label: string;
  confirm: string;
  /** What will happen. */
  note?: ReactNode;
  kind?: 'secondary' | 'quiet';
  icon?: IconName;
  disabled?: boolean;
  /** An error from one of the other actions. */
  error?: string | null;
  run: () => Promise<unknown>;
  before?: ReactNode;
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const box = useRef<HTMLDivElement>(null);
  // The question grows downward, so keep its buttons on screen.
  useEffect(() => {
    if (asking) box.current?.scrollIntoView({ block: 'nearest' });
  }, [asking]);
  return (
    <div ref={box} className="confirm" data-asking={asking || undefined}>
      {asking && note && <p>{note}</p>}
      <Problem>{act.error ?? error}</Problem>
      <div className="actions">
        {asking ? (
          <>
            <Button
              small
              kind="primary"
              disabled={act.busy}
              onClick={async () => {
                if (await act.run(run)) setAsking(false);
              }}
            >
              {confirm}
            </Button>
            <Button
              small
              kind="quiet"
              disabled={act.busy}
              onClick={() => {
                act.setError(null);
                setAsking(false);
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            {before}
            <Button small kind={kind} disabled={disabled} onClick={() => setAsking(true)}>
              {icon && <Icon name={icon} />}
              {label}
            </Button>
            {children}
          </>
        )}
      </div>
    </div>
  );
}

/** One field with its button beside it. */
export function InlineForm({
  label,
  action,
  hint,
  error,
  said,
  disabled,
  primary,
  onSubmit,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'onSubmit'> & {
  label: string;
  action: string;
  hint?: ReactNode;
  error?: string | null;
  /** Confirms that it worked. */
  said?: string | false;
  disabled?: boolean;
  primary?: boolean;
  onSubmit: () => void;
}) {
  const id = useId();
  return (
    <form
      className="form inline-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <div>
          <input id={id} aria-describedby={hint ? `${id}h` : undefined} {...input} />
          <Button type="submit" kind={primary ? 'primary' : 'secondary'} disabled={disabled}>
            {action}
          </Button>
        </div>
      </div>
      {said && (
        <p className="said" role="status">
          <Icon name="check" size={14} />
          {said}
        </p>
      )}
      {hint && (
        <p className="hint" id={`${id}h`}>
          {hint}
        </p>
      )}
      <Problem>{error}</Problem>
    </form>
  );
}

/** Confirms an action in passing, with a way to take it back. */
export function useSaid() {
  const [said, setSaid] = useState<{ n: number; text: string; undo?: () => void } | null>(null);
  const say = (text: string, undo?: () => void) => setSaid({ n: Date.now(), text, undo });
  const toast = said && (
    <Toast
      key={said.n}
      icon="check"
      lasts={said.undo ? 8000 : 4000}
      close="Close"
      onClose={() => setSaid(null)}
      action={
        said.undo && (
          <Button
            onClick={() => {
              setSaid(null);
              said.undo!();
            }}
          >
            Undo
          </Button>
        )
      }
    >
      {said.text}
    </Toast>
  );
  return { say, toast };
}
