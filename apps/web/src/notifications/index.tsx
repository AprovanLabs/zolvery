import { useEffect, useLayoutEffect, useState } from 'react';
import { can, type Table } from 'zolvery/platform';
import { UNASKED } from '../../pwa/alerts';
import { onOpened } from '../../pwa/client';
import { InstallSteps } from '../../pwa/steps';
import { useAction } from '../app/actions';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { host } from '../app/host';
import { leaves } from '../app/motion';
import { navigate, usePath } from '../app/router';
import { Button, Dialog, Icon, Problem, Section, SwitchRow, TextButton } from '../app/ui';
import { myTables } from '../table/parts';
import {
  claim,
  hush,
  type Moment,
  momentsAt,
  offerAt,
  quiet,
  standIn,
  useQuiet,
  useStandsIn,
} from './offer';
import { look, turn, useAlerts } from './state';
import './notifications.css';

const ASK = 'Get notified about invites and your turn';
const HINT = 'Invites, and your turn in turn-based games';
const BLOCKED = 'Notifications are blocked in your settings.';
/** Errors short enough to stand where the question stood. */
const briefly = (error: string) =>
  error === UNASKED ? "Couldn't ask for permission." : "Couldn't turn them on. Try again.";

function InstallHelp({ onClose }: { onClose: () => void }) {
  const { actor } = useSession();
  return (
    <Dialog title="Add Zolvery to your Home Screen" onClose={onClose}>
      <p className="muted">
        On iPhone and iPad, notifications work once Zolvery is on your Home Screen.
      </p>
      <InstallSteps
        then={['Open Zolvery from your Home Screen.', 'Turn on notifications there.']}
      />
      {actor.guest && (
        <p className="muted">
          If your game isn't there, create an account here first and sign in to it in the app.
        </p>
      )}
    </Dialog>
  );
}

/** How long an offer in a lobby's bar shows its answer. */
const LINGER_MS = 3000;

/**
 * Offers notifications while `due`. `hold` keeps its room free until then.
 * `late` is one that came due after the page was drawn, so it leaves again
 * once answered. `lobby` stands in for that lobby's switch. Answers take the
 * place of the question, so nothing around it moves.
 */
function Offer({
  due,
  hold,
  under,
  late,
  lobby,
  at,
  ask = ASK,
}: {
  due: boolean;
  hold?: boolean;
  under?: boolean;
  late?: boolean;
  lobby?: string;
  /** The moment and table this offer is for. */
  at?: { moment: Moment; table: string };
  ask?: string;
}) {
  const me = useSession().actor.id;
  const resting = useQuiet();
  const [answer, setAnswer] = useState<'on' | 'blocked' | 'over' | null>(null);
  const [help, setHelp] = useState(false);
  const { busy, error, run } = useAction();
  const may = (due || !!hold) && !resting;
  const state = useAlerts(may, true);
  const open = may && !!me && (state === 'off' || state === 'install');
  const shown = open && due;
  const moment = shown ? at?.moment : undefined;
  const table = at?.table;
  useEffect(() => {
    if (moment && table) claim(moment, table);
  }, [moment, table]);
  // Closing the device's question without an answer leaves the offer standing.
  const told =
    answer === 'on'
      ? 'on'
      : state === 'blocked' && (answer === 'blocked' || (error && !busy))
        ? 'blocked'
        : null;
  useEffect(() => {
    if (!late || !told) return;
    const t = setTimeout(() => setAnswer('over'), LINGER_MS);
    return () => clearTimeout(t);
  }, [late, told]);
  const gone = answer === 'over' || (!told && !open);
  useLayoutEffect(() => (lobby && !gone ? standIn(lobby) : undefined), [lobby, gone]);
  if (gone) return null;

  const accept = () => {
    if (state === 'install') return setHelp(true);
    void run(async () => setAnswer((await turn(me!, true)) ? 'on' : 'blocked'));
  };
  const waiting = !told && !due;
  return (
    <>
      <aside
        ref={leaves}
        className="alerts-offer"
        aria-label="Notifications"
        data-held={waiting || undefined}
        data-keep={under || undefined}
        inert={waiting}
      >
        <div className="alerts-ask" data-gone={told ? true : undefined} inert={!!told}>
          <span className="alerts-mark" aria-hidden="true">
            <Icon name="bell" />
          </span>
          <p className="alerts-words">
            <b data-gone={error ? true : undefined}>{ask}</b>
            {error && <span role="alert">{briefly(error)}</span>}
          </p>
          <div className="alerts-actions">
            <Button small disabled={busy} onClick={accept}>
              Turn on
            </Button>
            <Button small kind="quiet" disabled={busy} onClick={hush}>
              Not now
            </Button>
          </div>
        </div>
        {told && (
          <p className="alerts-told" role="status">
            <Icon name={told === 'on' ? 'check' : 'bell'} />
            {told === 'on' ? 'Notifications are on.' : BLOCKED}
          </p>
        )}
      </aside>
      {help && <InstallHelp onClose={() => setHelp(false)} />}
    </>
  );
}

function AtTable({
  table,
  sent = false,
  late,
  under,
}: {
  table: Table;
  sent?: boolean;
  late?: boolean;
  under?: boolean;
}) {
  const me = useSession().actor.id;
  const moment = offerAt(momentsAt(table, me, sent), table.id);
  const [early] = useState(!!moment);
  if (late !== undefined && late === early) return null;
  // Under the board, an invitation still to be sent keeps room for what follows it.
  const hold = !!under && !sent && !!offerAt(momentsAt(table, me, true), table.id);
  return (
    <Offer
      due={!!moment}
      hold={hold}
      under={under}
      late={late}
      lobby={late === false ? table.id : undefined}
      at={moment ? { moment, table: table.id } : undefined}
    />
  );
}

const Under = (p: Slots['table.below']) => <AtTable key={p.table.id} {...p} under />;
const Among = (p: Slots['table.offer']) => <AtTable key={p.table.id} {...p} />;
const Beside = () => <Offer due />;
const Waiting = ({ ask }: Slots['alerts.offer']) => <Offer due ask={ask} />;

function Control() {
  const me = useSession().actor.id;
  const state = useAlerts(true, true);
  const [help, setHelp] = useState(false);
  const { busy, error, run } = useAction();
  if (!me || !state || state === 'none') return null;
  if (state === 'install')
    return (
      <div className="options alerts-control">
        <p className="alerts-text">
          To get notifications on iPhone or iPad, add Zolvery to your Home Screen.{' '}
          <TextButton onClick={() => setHelp(true)}>Show me how</TextButton>
        </p>
        {help && <InstallHelp onClose={() => setHelp(false)} />}
      </div>
    );
  return (
    <div className="options alerts-control">
      <SwitchRow
        label="Notifications"
        hint={
          state === 'blocked'
            ? "Notifications are blocked. Allow them for Zolvery in your browser's or device's settings."
            : HINT
        }
        on={state === 'on'}
        disabled={busy || state === 'blocked'}
        onChange={(on) =>
          run(async () => {
            // Whoever turns them off isn't asked again straight away.
            if ((await turn(me, on)) && !on) hush();
          })
        }
      />
      <Problem>{error}</Problem>
    </div>
  );
}

function Setting({ table }: Slots['table.settings']) {
  const offered = useStandsIn(table.id);
  return table.pace && !(offered && table.status === 'waiting') ? <Control /> : null;
}

function AccountChoice({ alone }: Slots['account.choices']) {
  const state = useAlerts(true, true);
  if (!state || state === 'none') return null;
  return alone ? (
    <Section title="Settings">
      <Control />
    </Section>
  ) : (
    <Control />
  );
}
/** Keeps the badge current and clears notifications about the table in sight. */
function Keeper() {
  const { actor, offline } = useSession();
  const path = usePath();
  const who = can(actor, 'account.notify') ? actor.id : null;
  // Asked early, so that an offer is drawn with the page it belongs on.
  const early = !!host.alerts?.known() || (!!who && (!!host.alerts?.wanted?.(who) || !quiet()));
  const on = useAlerts(early) === 'on';
  const tables = myTables.use(on ? who : null);
  const known = on && myTables.get().who === who;
  const waiting = tables.filter((t) => t.myTurn).length;

  useEffect(() => onOpened((to) => navigate(to)), []);
  useEffect(() => {
    if (!who && !offline && host.alerts?.known()) void host.alerts.forget?.().catch(() => {});
  }, [who, offline]);
  useEffect(() => {
    if (known) host.alerts?.badge?.(waiting);
  }, [known, waiting]);
  useEffect(() => {
    if (!who) return;
    const id = /^\/table\/([\w-]+)$/.exec(path)?.[1];
    const clear = () => {
      if (on && id && !document.hidden) void host.alerts?.seen?.(id).catch(() => {});
    };
    const back = () => {
      if (document.hidden) return;
      // Permission may have changed in the device's settings.
      void look(who, true);
      clear();
    };
    clear();
    document.addEventListener('visibilitychange', back);
    const unwatch = host.alerts?.watch?.(back);
    return () => {
      unwatch?.();
      document.removeEventListener('visibilitychange', back);
    };
  }, [who, on, path]);
  return null;
}

export default defineFeature({
  slots: {
    'app.overlay': [{ component: Keeper }],
    'table.below': [{ component: Under }],
    'table.offer': [{ component: Among }],
    'tables.beside': [{ component: Beside }],
    'alerts.offer': [{ component: Waiting }],
    'table.settings': [{ component: Setting }],
    'account.choices': [{ component: AccountChoice }],
  },
});
