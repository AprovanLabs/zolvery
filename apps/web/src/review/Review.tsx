// One submission, as a reviewer sees it.
import { type CSSProperties, useMemo, useState } from 'react';
import {
  can,
  type DailyContent,
  isTextFile,
  type ListingInfo,
  playersOf,
  profilePath,
  type ReviewDetail,
  reviewPath,
  type ScanBuild,
  type SourceFiles,
} from 'zolvery/platform';
import { useMedia } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { ago, plural } from '../app/format';
import { localRules } from '../app/local';
import { moderationPath } from '../app/moderation';
import { Slot } from '../app/registry';
import { Link, type Params } from '../app/router';
import {
  BarButton,
  Button,
  ButtonLink,
  Detail,
  Load,
  Notice,
  Page,
  Row,
  Rows,
  Section,
  SelectRow,
  Tabs,
} from '../app/ui';
import { shortDay } from '../boards/format';
import { showContent } from '../boards/text';
import { Asset, ordered } from '../editor/Files';
import { CreditLine } from '../editor/Remix';
import { Markdown } from '../play/markdown';
import { playPath } from '../play/model';
import { Decide, DelistDialog, ReviewersOnly } from './Decide';
import { DESKTOP, PHONE } from './layout';
import { needsContent, STATUS, subject } from './model';
import { Findings, LayoutCheck, Trial } from './Trial';

const BACK = { to: moderationPath('reviews'), label: 'Reviews' };

function Source({ files }: { files: SourceFiles }) {
  const names = useMemo(() => ordered(files), [files]);
  const [file, setFile] = useState(names[0]);
  const body = files[file];
  if (body === undefined) return <Notice title="No source" />;
  return (
    <div className="rv-source">
      <SelectRow
        label="File"
        value={file}
        options={names.map((n) => ({ value: n, label: n }))}
        onChange={setFile}
      />
      {typeof body === 'string' && isTextFile(file) ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users scroll this region.
        <section key={file} tabIndex={0} aria-label={file}>
          <pre>{body}</pre>
        </section>
      ) : (
        <Asset path={file} file={body} />
      )}
    </div>
  );
}

function Content({
  days,
  chosen,
  choose,
}: {
  days: DailyContent[];
  chosen: string | undefined;
  choose: (d: DailyContent) => void;
}) {
  return (
    <ul className="rv-content">
      {days.map((d) => (
        <li key={d.day}>
          <div>
            <b>
              {shortDay(d.day)}
              {d.title && ` · ${d.title}`}
              {d.backfill && ' · Past day'}
            </b>
            <Button
              kind="quiet"
              className="rv-small"
              aria-label={`Play ${shortDay(d.day)}`}
              onClick={() => choose(d)}
            >
              {d.day === chosen ? 'Playing' : 'Play'}
            </Button>
          </div>
          <pre>{showContent(d.content)}</pre>
        </li>
      ))}
    </ul>
  );
}

type View = 'play' | 'replay' | 'rules' | 'source' | 'content';
type Size = 'phone' | 'desktop';

function Loaded({ r, reload }: { r: ReviewDetail; reload: () => void }) {
  const g = r.detail;
  const m = g.manifest;
  const path = `/review/${encodeURIComponent(r.id)}`;
  const wide = useMedia('(min-width: 700px)');
  const [view, setView] = useState<View>(
    r.kind === 'content' && r.content.length ? 'content' : 'play',
  );
  const [size, setSize] = useState<Size>('phone');
  const [picked, setPicked] = useState<DailyContent | null>(r.content[0] ?? null);
  const [delisting, setDelisting] = useState(false);
  // Edits made here last until the review is read again.
  const [edited, setEdited] = useState<{ of: ReviewDetail; listing: ListingInfo }>();
  const listing = edited?.of === r ? edited.listing : r.listing;
  // One build serves both the layout checks and the board.
  const [build] = useState(() => {
    let made: Promise<ScanBuild> | undefined;
    return () => {
      made ??= api<ScanBuild>(`${path}/scan`, {}).catch((e) => {
        made = undefined;
        throw e;
      });
      return made;
    };
  });
  const built = useLoad(path, build);
  const program = built.status === 'ready' ? built.data.rules : null;
  const rules = useMemo(() => (program ? localRules(program) : null), [program]);
  const content = picked ?? (built.status === 'ready' ? built.data.content : null);
  const open = r.status === 'open';
  const board = view === 'play' || view === 'replay';

  const tabs: { id: View; label: string }[] = [
    { id: 'play', label: 'Play' },
    ...(r.playthrough ? [{ id: 'replay' as const, label: 'Playthrough' }] : []),
    ...(g.guide ? [{ id: 'rules' as const, label: 'Rules' }] : []),
    { id: 'source', label: 'Source' },
    ...(r.content.length
      ? [{ id: 'content' as const, label: `Content (${r.content.length})` }]
      : []),
  ];

  return (
    <div className="rv-review">
      <main className="rv-main">
        <div className="rv-bar">
          <Tabs label="View" tabs={tabs} value={view} onChange={setView} fit />
          {wide && board && (
            <Tabs<Size>
              label="Screen size"
              value={size}
              onChange={setSize}
              tabs={[
                { id: 'phone', label: 'Phone' },
                { id: 'desktop', label: 'Desktop' },
              ]}
            />
          )}
        </div>
        {/* Kept mounted, so a look at the rules doesn't lose the match. */}
        <div
          className="rv-screen"
          hidden={!board}
          data-size={wide ? size : undefined}
          style={
            wide
              ? ({ '--rv-width': `${size === 'phone' ? PHONE : DESKTOP}px` } as CSSProperties)
              : undefined
          }
        >
          <Load of={built}>
            {() =>
              rules &&
              (needsContent(m) && !content && view !== 'replay' ? (
                <Notice title="No daily content">This game has no upcoming content to play.</Notice>
              ) : (
                <Trial
                  key={view === 'replay' ? 'replay' : 'play'}
                  frame={g.frame}
                  manifest={m}
                  rules={rules}
                  content={content}
                  replay={view === 'replay' ? (r.playthrough ?? undefined) : undefined}
                  steps
                />
              ))
            }
          </Load>
        </div>
        {view === 'rules' && g.guide && (
          <div className="rv-read">
            <Markdown source={g.guide} />
          </div>
        )}
        {view === 'source' && <Source files={r.files} />}
        {view === 'content' && (
          <Content
            days={r.content}
            chosen={content?.day}
            choose={(d) => {
              setPicked(d);
              setView('play');
            }}
          />
        )}
      </main>
      <aside className="rv-side" aria-label="Review">
        <Section
          title={r.kind === 'content' ? 'Daily content' : subject(r)}
          aside={`Submitted ${ago(r.submittedAt)}`}
        >
          {m.description && <p className="muted panel-lead">{m.description}</p>}
          <Detail label="Made by">
            <Link className="text-link" to={profilePath(r.author.id)}>
              {r.author.name}
            </Link>
          </Detail>
          <Detail label="Players">{playersOf(m).label}</Detail>
          {m.daily && (
            <Detail label="Daily">
              {m.daily.seeded ? 'Shared seed' : m.daily.generated ? 'Generated' : 'Uploaded'}
            </Detail>
          )}
          {r.kind === 'game' && r.listed && r.live !== r.number && (
            <Detail label="Live now">Version {r.live}</Detail>
          )}
          {r.reset && <Detail label="Leaderboards">Start fresh</Detail>}
          {r.content.length > 0 && (
            <Detail label="Daily content">{plural(r.content.length, 'day')}</Detail>
          )}
          {g.parent && <CreditLine parent={g.parent} />}
          {r.note && (
            <blockquote className="rv-note">
              <small>From {r.author.name}</small>
              {r.note}
            </blockquote>
          )}
        </Section>
        <Slot
          name="review.panel"
          props={{
            game: g,
            listing,
            approving: open && r.kind === 'game',
            changed: (l) => setEdited({ of: r, listing: l }),
          }}
        />
        {open && r.kind === 'game' && (
          <Section title="Checks">
            <LayoutCheck build={build} before={r.checks} />
          </Section>
        )}
        {!(open && r.kind === 'game') && r.checks.length + (r.layout?.length ?? 0) > 0 && (
          <Section title="Checks">
            <div className="rv-group">
              <Findings checks={[...r.checks, ...(r.layout ?? [])]} />
              {r.layout && <p className="hint">Layout was checked in the maker's browser.</p>}
            </div>
          </Section>
        )}
        <Section title="Decision">
          {open ? (
            <Decide r={r} listing={listing} done={reload} />
          ) : (
            <div className="rv-group">
              <div className="rv-standing" data-status={r.status} role="status">
                <div className="rv-standing-head">
                  <b>{STATUS[r.status]}</b>
                  {r.decidedAt && <small>{ago(r.decidedAt)}</small>}
                </div>
                {r.reply && <blockquote className="rv-note">{r.reply}</blockquote>}
              </div>
              <div className="actions">
                <ButtonLink to={BACK.to}>Back to reviews</ButtonLink>
                {r.listed && (
                  <Button kind="quiet" onClick={() => setDelisting(true)}>
                    Delist
                  </Button>
                )}
              </div>
            </div>
          )}
        </Section>
        {r.earlier.length > 0 && (
          <Section title="Earlier reviews">
            <Rows>
              {r.earlier.map((s) => (
                <Row
                  key={s.id}
                  to={reviewPath(s.id)}
                  title={`${subject(s)}: ${STATUS[s.status]}`}
                  detail={s.reply || ago(s.decidedAt ?? s.submittedAt)}
                />
              ))}
            </Rows>
          </Section>
        )}
      </aside>
      {delisting && (
        <DelistDialog
          slug={r.slug}
          onClose={() => setDelisting(false)}
          done={() => {
            setDelisting(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

function One({ id }: { id: string }) {
  const path = `/review/${encodeURIComponent(id)}`;
  const loaded = useLoad(path, () => api<ReviewDetail>(path), { keep: true });
  const r = loaded.status === 'ready' ? loaded.data : null;
  return (
    <Page
      back={BACK}
      title={r?.name}
      icon={r ? r.icon : undefined}
      actions={r?.live && <BarButton icon="out" label="Live game" to={playPath(r.slug)} />}
    >
      <div className="mk rv-fill">
        <Load of={loaded}>{(d) => <Loaded r={d} reload={loaded.retry} />}</Load>
      </div>
    </Page>
  );
}

export function ReviewPage({ params }: { params: Params }) {
  const { actor } = useSession();
  if (can(actor, 'moderate')) return <One key={params.id} id={params.id} />;
  return (
    <Page>
      <ReviewersOnly>{null}</ReviewersOnly>
    </Page>
  );
}
