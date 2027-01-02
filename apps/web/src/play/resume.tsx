// Games left unfinished, at the top of the setup screen.
import { Fragment, type ReactNode, useId } from 'react';
import { ago } from '../app/format';
import { Link } from '../app/router';
import { Icon, type IconName, type Replay } from '../app/ui';
import './resume.css';

/** Unfinished games to go back to. Lists that follow one another read as one. */
export const ResumeList = ({
  label,
  replay,
  children,
}: {
  label: string;
  replay?: Replay;
  children: ReactNode;
}) => (
  <section className="section resume-list" aria-label={label} data-replay={replay}>
    <ul>{children}</ul>
  </section>
);

/** One unfinished game. The whole row goes back to it. */
export function ResumeRow({
  to,
  title,
  about = [],
  at,
  primary,
  icon,
  onOpen,
}: {
  to: string;
  /** What pressing does, such as "Continue game". */
  title: string;
  /** A few phrases on how the game was set up. */
  about?: readonly string[];
  /** When the last move was made. */
  at?: number;
  /** Holds the screen's one primary action. */
  primary?: boolean;
  /** Marks a row that leads somewhere else. */
  icon?: IconName;
  onOpen?: () => void;
}) {
  const id = useId();
  const when = at === undefined ? '' : ago(at);
  const lines = about.length ? about : when ? [`Last played ${when}`] : [];
  const aside = about.length > 0 && !!when;
  return (
    <li>
      <Link
        to={to}
        className="resume"
        data-primary={primary || undefined}
        aria-labelledby={`${id}t`}
        aria-describedby={lines.length ? `${id}a${aside ? ` ${id}w` : ''}` : undefined}
        onClick={onOpen}
      >
        <span className="resume-mark">
          <Icon name={icon ?? 'play'} size={icon ? 18 : 16} filled={!icon} />
        </span>
        <b id={`${id}t`}>{title}</b>
        {aside && (
          <time id={`${id}w`} dateTime={new Date(at!).toISOString()}>
            <span className="sr-only">Last played {when}</span>
            <span aria-hidden="true">{when.charAt(0).toUpperCase() + when.slice(1)}</span>
          </time>
        )}
        {lines.length > 0 && (
          <small id={`${id}a`}>
            {lines.map((t, i) => (
              <Fragment key={i}>
                {i > 0 && ' '}
                <span>
                  {t}
                  {i < lines.length - 1 && ','}
                </span>
              </Fragment>
            ))}
          </small>
        )}
      </Link>
    </li>
  );
}
