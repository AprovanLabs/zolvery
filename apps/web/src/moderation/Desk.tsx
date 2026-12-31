// The frame around every moderation page.
import { type ReactNode, useEffect, useRef } from 'react';
import { can } from 'zolvery/platform';
import { useSession } from '../app/api';
import type { ModerationArea } from '../app/features';
import { number } from '../app/format';
import { moderationPath } from '../app/moderation';
import { moderation } from '../app/registry';
import { Link, type Params } from '../app/router';
import { ButtonLink, Icon, Missing, Notice, Page } from '../app/ui';
import { AREAS } from './areas';
import { useCounting, useWaiting } from './counts';
import './desk.css';

function Areas({ at }: { at: ModerationArea }) {
  const waiting = useWaiting();
  const row = useRef<HTMLElement>(null);
  useCounting(at);
  // On narrow screens the areas slide sideways, so bring the current one into view.
  useEffect(() => {
    const el = row.current;
    const here = el?.querySelector<HTMLElement>('[aria-current]');
    if (el && here && el.scrollWidth > el.clientWidth)
      el.scrollLeft = here.offsetLeft - (el.clientWidth - here.offsetWidth) / 2;
  }, [at, waiting]);
  return (
    <nav ref={row} className="desk-areas" aria-label="Moderation areas">
      {AREAS.map((a) => {
        const n = waiting[a.id] ?? 0;
        return (
          <Link
            key={a.id}
            to={moderationPath(a.id)}
            aria-current={a.id === at ? 'page' : undefined}
          >
            <Icon name={a.icon} />
            <span>{a.label}</span>
            {n > 0 && (
              <b>
                {number.format(n)}
                <span className="sr-only"> waiting</span>
              </b>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** The heading of a moderation page. */
export function DeskHead({
  title,
  icon,
  back,
  actions,
  children,
}: {
  title: string;
  icon?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="desk-head">
      {back && (
        <Link to={back.to} className="desk-back">
          <Icon name="prev" size={14} />
          {back.label}
        </Link>
      )}
      <div>
        {icon}
        <div className="desk-title">
          <h1>{title}</h1>
          {children && <p>{children}</p>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </div>
    </header>
  );
}

/** A moderation page in `area`. `wide` gives long lists more room. */
export function Desk({
  area,
  wide,
  children,
}: {
  area: ModerationArea;
  wide?: boolean;
  children: ReactNode;
}) {
  const { actor } = useSession();
  return (
    <Page>
      {can(actor, 'moderate') ? (
        <div className="desk">
          <aside className="desk-side">
            <p aria-hidden="true">Moderation</p>
            <Areas at={area} />
          </aside>
          <main className="desk-main" data-wide={wide || undefined}>
            {children}
          </main>
        </div>
      ) : (
        <main className="column">
          <Notice title="Moderators only" action={<ButtonLink to="/">See all games</ButtonLink>}>
            Only moderators can open this page.
          </Notice>
        </main>
      )}
    </Page>
  );
}

export function DeskPage({ params }: { params: Params }) {
  const path = params.area ? `/moderation/${params.area}` : '/moderation';
  const area = AREAS.find((a) => moderationPath(a.id) === path);
  if (!area) return <Missing />;
  return (
    <Desk area={area.id}>
      <DeskHead title={area.label}>{area.about}</DeskHead>
      <div key={area.id} className="desk-parts">
        {moderation
          .filter((p) => p.area === area.id)
          .map(({ component: C }, i) => (
            <C key={i} />
          ))}
      </div>
    </Desk>
  );
}
