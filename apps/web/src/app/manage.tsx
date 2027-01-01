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

/** How far something is switched on. */
export type Level = 'off' | 'part' | 'on';

/**
 * A word or two about the state of something. `strong` draws attention to it.
 * `level` adds a mark that is empty, half full, or full, for things that switch on.
 */
export const Tag = ({
  strong,
  level,
  children,
}: {
  strong?: boolean;
  level?: Level;
  children: ReactNode;
}) => (
  <span className="tag" data-strong={strong || level === 'on' || undefined} data-level={level}>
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

/** A list of `Item`s, divided by hairlines. `framed` holds them in one bordered panel. */
export const Items = ({
  children,
  label,
  framed,
}: {
  children: ReactNode;
  label?: string;
  framed?: boolean;
}) => (
  <ul className="items" aria-label={label} data-framed={framed || undefined}>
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
  about,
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
  /** A sentence or two on what it is or does. */
  about?: ReactNode;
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
      {about && <p className="item-about">{about}</p>}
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

/** Something wrong that stays until it is fixed, with what it means now. */
export const Warning = ({
  title,
  icon = 'info',
  note,
  children,
}: {
  title: string;
  icon?: IconName;
  note?: ReactNode;
  children: ReactNode;
}) => (
  <div className="problem warning">
    <Icon name={icon} />
    <div>
      <b>{title}</b>
      <p>{children}</p>
      {note && <p className="warning-note">{note}</p>}
    </div>
  </div>
);

/**
 * A few people, groups, or things named side by side after `label`. Past
 * `most`, the rest wait behind a button.
 */
export function Pills({
  label,
  most = 8,
  children,
}: {
  label: string;
  most?: number;
  children: ReactNode[];
}) {
  const [all, setAll] = useState(false);
  // One more than `most` takes no more room than the button would.
  const cut = !all && children.length > most + 1;
  return (
    <div className="pill-row">
      <span aria-hidden="true">{label}</span>
      <ul className="pill-set" aria-label={label}>
        {cut ? children.slice(0, most) : children}
        {cut && (
          <li>
            <button type="button" className="pill" onClick={() => setAll(true)}>
              Show {children.length - most} more
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** One entry of `Pills`, leading somewhere when given `to`. */
export function Pill({
  icon,
  to,
  hint,
  children,
}: {
  icon?: ReactNode;
  to?: string;
  hint?: string;
  children: ReactNode;
}) {
  const inner = (
    <>
      {icon}
      <span>{children}</span>
    </>
  );
  return (
    <li>
      {to ? (
        <Link to={to} className="pill" title={hint}>
          {inner}
        </Link>
      ) : (
        <span className="pill" title={hint}>
          {inner}
        </span>
      )}
    </li>
  );
}

/** Labelled values side by side at the foot of an `Item`. */
export const Specs = ({ of }: { of: readonly { label: string; value: ReactNode }[] }) => (
  <dl className="specs">
    {of.map((s) => (
      <div key={s.label}>
        <dt>{s.label}</dt>
        <dd>{s.value}</dd>
      </div>
    ))}
  </dl>
);

/** What an action found, shown beneath its form. */
export const Found = ({ children }: { children: ReactNode }) => (
  <div className="card found">{children}</div>
);

/** One task within a section, under a heading of its own. */
export const Task = ({
  title,
  about,
  children,
}: {
  title: string;
  about?: ReactNode;
  children: ReactNode;
}) => (
  <div className="task">
    <div>
      <h3>{title}</h3>
      {about && <p>{about}</p>}
    </div>
    {children}
  </div>
);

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

/** Words at the start of a `Toolbar`, with a quieter line under them. */
export const ToolbarText = ({
  icon,
  note,
  children,
}: {
  icon?: IconName;
  note?: ReactNode;
  children: ReactNode;
}) => (
  <div className="toolbar-text">
    {icon && <Icon name={icon} />}
    <div>
      <p>{children}</p>
      {note && (
        <p className="hint" aria-live="polite">
          {note}
        </p>
      )}
    </div>
  </div>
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
  bare,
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
  /** Shows the label inside the field, where a heading above already says what it is for. */
  bare?: boolean;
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
        <label htmlFor={id} className={bare ? 'sr-only' : undefined}>
          {label}
        </label>
        <div>
          <input
            id={id}
            aria-describedby={hint ? `${id}h` : undefined}
            placeholder={bare ? label : undefined}
            {...input}
          />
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
