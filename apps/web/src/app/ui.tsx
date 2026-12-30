// Building blocks for app pages. See DESIGN.md.
import {
  type ButtonHTMLAttributes,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
} from 'react';
import { type Loaded, SessionContext } from './api';
import { Icon, type IconName } from './icons';
import { nav, Slot } from './registry';
import { Link, usePath } from './router';

export { Icon, type IconName };

type Kind = 'primary' | 'secondary' | 'quiet';

export function Button({
  kind = 'secondary',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind }) {
  return <button type="button" className={`btn btn-${kind} ${className ?? ''}`} {...rest} />;
}

export function ButtonLink({
  to,
  kind = 'primary',
  children,
}: {
  to: string;
  kind?: Kind;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={`btn btn-${kind}`}>
      {children}
    </Link>
  );
}

/** An action in the top bar. On phones, or when `compact`, only the icon shows. */
export function BarButton({
  icon,
  label,
  to,
  compact,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  to?: string;
  compact?: boolean;
}) {
  const className = `btn-quiet bar-btn${compact ? ' bar-compact' : ''}`;
  const inner = (
    <>
      <Icon name={icon} />
      <span className="bar-label">{label}</span>
    </>
  );
  return to ? (
    <Link to={to} className={`btn ${className}`} title={label}>
      {inner}
    </Link>
  ) : (
    <Button kind="quiet" className={className} title={label} {...rest}>
      {inner}
    </Button>
  );
}

export function GameIcon({ src, size = 44 }: { src: string | null; size?: number }) {
  return src ? (
    <img className="game-icon" src={src} width={size} height={size} alt="" />
  ) : (
    <span className="game-icon game-icon-blank" style={{ width: size, height: size }} />
  );
}

/** A player's initial. */
export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span className={large ? 'avatar avatar-large' : 'avatar'} aria-hidden="true">
      {[...name.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
}

function Nav() {
  const session = useContext(SessionContext);
  const path = usePath();
  const items = nav.filter((n) => !n.show || (session && n.show(session.actor)));
  if (items.length < 2) return null;
  return (
    <nav className="nav" aria-label="Main">
      {items.map((n) => {
        const here = n.to === '/' ? path === '/' : path === n.to || path.startsWith(`${n.to}/`);
        return (
          <Link key={n.to} to={n.to} aria-current={here ? 'page' : undefined}>
            <Icon name={n.icon} size={18} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A page with the standard top bar. Pages without `back` show the main navigation. */
export function Page({
  title,
  icon,
  back,
  actions,
  narrow,
  children,
}: {
  title?: string;
  icon?: string | null;
  back?: { to: string; label: string };
  actions?: ReactNode;
  /** Lines the top bar up with a single centered column. */
  narrow?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = title ? `${title} · Zolvery` : 'Zolvery';
  }, [title]);
  return (
    <div className="page" data-narrow={narrow || undefined}>
      <header className="topbar">
        {back ? (
          <Link to={back.to} className="btn btn-quiet bar-btn back">
            <Icon name="back" />
            <span className="bar-label">{back.label}</span>
          </Link>
        ) : (
          <Link to="/" className="brand">
            <img src="/logo.png" width={28} height={28} alt="" />
            Zolvery
          </Link>
        )}
        {!back && <Nav />}
        {title && (
          <h1 className="topbar-title">
            {icon !== undefined && <GameIcon src={icon} size={30} />}
            <span>{title}</span>
          </h1>
        )}
        <div className="topbar-end">
          {actions}
          <Slot name="header" props={{}} />
        </div>
      </header>
      {children}
    </div>
  );
}

export function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="notice" role="status">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Spinner() {
  return <div className="loading" aria-busy="true" aria-label="Loading" role="status" />;
}

/** Shows loading and error states for loaded data. */
export function Load<T>({
  of,
  loading = <Spinner />,
  children,
}: {
  of: Loaded<T> & { retry: () => void };
  loading?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (of.status === 'loading') return loading;
  if (of.status === 'error') {
    return (
      <Notice title="That didn't load" action={<Button onClick={of.retry}>Try again</Button>}>
        {of.error.message}
      </Notice>
    );
  }
  return children(of.data);
}

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <h2 className="section-title">
        {title}
        {aside && <span>{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

/** One labelled value in a list of details. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  );
}

/** A strip of status above a game or a leaderboard, with a detail or action at the end. */
export const Strip = ({ children, end }: { children: ReactNode; end: ReactNode }) => (
  <div className="strip">
    <span>{children}</span>
    <b>{end}</b>
  </div>
);

/** Switches between a few views, such as leaderboards. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <fieldset className="tabs" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === value}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </fieldset>
  );
}

/** A modal layer. Mount it to open it. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively.
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <Button kind="quiet" className="bar-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Loads a component on first use, so it stays out of the main bundle. */
export function later<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = <Spinner />,
) {
  const C = lazy<ComponentType<P>>(() => load().then((c) => ({ default: c })));
  return (props: P) => (
    <Suspense fallback={fallback}>
      <C {...props} />
    </Suspense>
  );
}
