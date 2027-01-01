// A match for makers and reviewers to try a game in.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckResult, DailyContent, Playthrough, ScanBuild } from 'zolvery/platform';
import {
  createLocalHost,
  type LocalHost,
  type Manifest,
  newSeed,
  type Rules,
} from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { useSession } from '../app/api';
import { useObservation } from '../app/GameFrame';
import { SoundButton } from '../app/SoundButton';
import { BarButton, Button, Problem, TextButton } from '../app/ui';
import { Steps } from '../editor/Live';
import { CheckList } from '../editor/Panels';
import { choicesFor } from '../play/model';
import { hasChoices, RegroupButton, SetupForm } from '../play/setup';
import { Stage } from '../play/stage';
import { scanLayout } from './layout';
import { openTable, trial } from './model';
import '../editor/editor.css';

function Seat({ host }: { host: LocalHost }) {
  const o = useObservation(host);
  if (o.result || o.me === null || o.seats.filter((s) => s.local).length < 2) return null;
  return (
    <p className="rv-seat" role="status">
      Playing as <b>{o.seats[o.me].name}</b>
    </p>
  );
}

/** Plays a game on this device, in every seat if need be. */
export function Trial({
  frame,
  manifest,
  rules,
  content,
  replay,
  steps,
  onFinish,
  action,
}: {
  frame: string;
  manifest: Manifest;
  rules: Rules;
  content: DailyContent | null;
  /** A recorded match to step through. */
  replay?: Playthrough;
  steps?: boolean;
  onFinish?: (play: Playthrough) => void;
  action?: ReactNode;
}) {
  const { day } = useSession();
  const open = useMemo(() => openTable(manifest), [manifest]);
  const [choices, setChoices] = useState(() => choicesFor(open));
  const [round, setRound] = useState(0);
  const [setting, setSetting] = useState(false);
  const [host, setHost] = useState<LocalHost | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const finished = useRef(onFinish);
  finished.current = onFinish;
  const restart = () => setRound((r) => r + 1);
  const fixed = !!content && !!manifest.daily?.optional;

  useEffect(() => {
    let live = true;
    let made: LocalHost | undefined;
    let off: (() => void) | undefined;
    setHost(null);
    setFailed(null);
    const fail = (e: Error) => live && setFailed(e.message);
    const config = replay?.config ?? trial(manifest, newSeed(), day, content, choices);
    createLocalHost(rules, manifest, config, {
      everySeat: true,
      history: !!steps,
      replay: replay?.moves,
      onError: fail,
    }).then(async (h) => {
      if (!live) return h.close();
      made = h;
      if (replay) await h.history?.seek(0);
      else {
        let told = false;
        off = h.subscribe(() => {
          if (told || !h.match.result) return;
          told = true;
          finished.current?.({ config, moves: [...h.log] });
        });
      }
      if (live) setHost(h);
    }, fail);
    return () => {
      live = false;
      off?.();
      made?.close();
    };
  }, [rules, manifest, day, content, choices, round, replay, steps]);

  return (
    <div className="rv-trial">
      <div className="rv-tools">
        {!replay && host && <Seat host={host} />}
        <span className="rv-push" />
        {!replay && !fixed && hasChoices(open) && (
          <Button kind="quiet" aria-expanded={setting} onClick={() => setSetting(!setting)}>
            Setup
          </Button>
        )}
        {!replay && host && !failed && <RegroupButton manifest={manifest} host={host} />}
        <SoundButton />
        {!replay && <BarButton icon="restart" label="Restart" onClick={restart} />}
      </div>
      {setting && !replay && (
        <div className="options rv-setup">
          <SetupForm manifest={open} value={choices} onChange={setChoices} />
        </div>
      )}
      <Stage
        src={frame}
        title={manifest.name}
        teams={manifest.teams}
        host={host}
        failed={failed}
        onFail={setFailed}
        onRestart={replay ? undefined : restart}
        onRetry={restart}
        action={action}
      />
      {steps && host && <Steps host={host} />}
    </div>
  );
}

/** Checks with problems first. Passed ones fold away. */
export function Findings({ checks, more }: { checks: CheckResult[]; more?: ReactNode }) {
  const [all, setAll] = useState(false);
  const issues = checks.filter((c) => c.status === 'warn' || c.status === 'fail');
  const rest = checks.filter((c) => !issues.includes(c));
  if (!issues.length && checks.length === 1 && !more) return <CheckList checks={checks} />;
  const passed = rest.filter((c) => c.status === 'pass').length;
  return (
    <div className="rv-findings">
      {issues.length > 0 ? (
        <CheckList checks={issues} />
      ) : (
        <CheckList checks={[{ id: 'all', title: `All ${passed} checks passed`, status: 'pass' }]} />
      )}
      {all && <CheckList checks={rest} />}
      {(rest.length > 0 || more) && (
        <div className="rv-links">
          {rest.length > 0 && (
            <TextButton aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : issues.length ? `Show ${rest.length} more` : 'Show details'}
            </TextButton>
          )}
          {more}
        </div>
      )}
    </div>
  );
}

/** Runs the layout checks once, and again on request. */
export function LayoutCheck({
  build,
  onResult,
  hint,
  before = [],
}: {
  build: () => Promise<ScanBuild>;
  /** Other checks to show alongside. */
  before?: CheckResult[];
  onResult?: (checks: CheckResult[]) => void;
  /** Shown beside warnings. */
  hint?: string;
}) {
  const { day } = useSession();
  const [checks, setChecks] = useState<CheckResult[] | null>(null);
  const { busy, error, run } = useAction();
  const go = () =>
    run(async () => {
      const found = await scanLayout(await build(), day);
      setChecks(found);
      onResult?.(found);
    });
  useEffect(() => void go(), []);
  if (busy || (!checks && !error))
    return (
      <div className="rv-group">
        {before.length > 0 && <Findings checks={before} />}
        <p className="muted" role="status">
          Checking the layout on phone and desktop…
        </p>
      </div>
    );
  return (
    <div className="rv-group">
      <Problem>{error}</Problem>
      {checks || before.length > 0 ? (
        <Findings
          checks={[...before, ...(checks ?? [])]}
          more={<TextButton onClick={go}>Check layout again</TextButton>}
        />
      ) : (
        <TextButton onClick={go}>Check layout again</TextButton>
      )}
      {hint && checks?.some((c) => c.status === 'warn') && <p className="hint">{hint}</p>}
    </div>
  );
}
