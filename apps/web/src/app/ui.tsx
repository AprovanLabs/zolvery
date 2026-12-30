// Building blocks for app pages. See DESIGN.md.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Loaded } from './api';
import { Slot } from './registry';
import { Link } from './router';

export function Button({
  kind = 'secondary',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'secondary' | 'quiet' }) {
  return <button type="button" className={`btn btn-${kind} ${className ?? ''}`} {...rest} />;
}

export function ButtonLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="btn btn-primary">
      {children}
    </Link>
  );
}

export function GameIcon({ src, size = 44 }: { src: string | null; size?: number }) {
  return src ? (
    <img className="game-icon" src={src} width={size} height={size} alt="" />
  ) : (
    <span className="game-icon game-icon-blank" style={{ width: size, height: size }} />
  );
}

/** A page with the standard top bar. */
export function Page({
  title,
  icon,
  back,
  actions,
  children,
}: {
  title?: string;
  icon?: string | null;
  back?: { to: string; label: string };
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="page">
      <header className="topbar">
        {back ? (
          <Link to={back.to} className="btn btn-quiet">
            <span aria-hidden="true">←</span>
            <span className="wide-only">{back.label}</span>
            <span className="sr-only narrow-only">{back.label}</span>
          </Link>
        ) : (
          <Link to="/" className="brand">
            <img src="/logo.png" width={28} height={28} alt="" />
            Zolvery
          </Link>
        )}
        {title && (
          <h1 className="topbar-title">
            {icon !== undefined && <GameIcon src={icon} size={30} />}
            {title}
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

/** Shows loading and error states for loaded data. */
export function Load<T>({
  of,
  children,
}: {
  of: Loaded<T> & { retry: () => void };
  children: (data: T) => ReactNode;
}) {
  if (of.status === 'loading')
    return <div className="loading" aria-busy="true" aria-label="Loading" role="status" />;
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
