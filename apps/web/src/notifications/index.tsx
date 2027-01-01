import { useEffect, useState } from 'react';
import { can } from 'zolvery/platform';
import { onOpened } from '../../pwa/client';
import { InstallSteps } from '../../pwa/steps';
import { useAction } from '../app/actions';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { host } from '../app/host';
import { recall, remember } from '../app/memory';
import { navigate, usePath } from '../app/router';
import { Button, Dialog, Icon, Problem, Section, SwitchRow, TextButton } from '../app/ui';
import { myTables } from '../table/parts';
import { look, mayOffer, offers, turn, useAlerts } from './state';
import './notifications.css';

const QUIET = 'alerts.quiet';
const QUIET_MS = 30 * 86_400_000;
const HINT = "Hear on this device when it's your turn in turn-based games.";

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

/** Offered once the player has moved and waits on someone. Its row is kept free until then. */
function Offer({ table }: Slots['table.below']) {
  const me = useSession().actor.id;
  const [quiet, setQuiet] = useState(() => (recall<number>(QUIET) ?? 0) > Date.now());
  const [done, setDone] = useState(false);
  const [help, setHelp] = useState(false);
  const { busy, error, run } = useAction();
  const may = mayOffer(table, me) && !quiet;
  const due = offers(table, me) && may;
  const state = useAlerts(may);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 5000);
    return () => clearTimeout(t);
  }, [done]);
  if (done)
    return (
      <p className="alerts-done">
        <Icon name="check" />
        We'll tell you when it's your turn.
      </p>
    );
  if (!may || !me || (state !== 'off' && state !== 'install')) return null;
  if (!due) return <span hidden data-keep={46} />;
  return (
    <div className="alerts-offer">
      <div>
        <Button
          kind="quiet"
          disabled={busy}
          onClick={() =>
            state === 'install' ? setHelp(true) : run(async () => setDone(await turn(me, true)))
          }
        >
          <Icon name="bell" />
          Tell me when it's my turn
        </Button>
        <Button
          kind="quiet"
          className="alerts-skip"
          aria-label="Not now"
          title="Not now"
          onClick={() => {
            remember(QUIET, Date.now() + QUIET_MS);
            setQuiet(true);
          }}
        >
          <Icon name="close" />
        </Button>
      </div>
      <Problem>{error}</Problem>
      {help && <InstallHelp onClose={() => setHelp(false)} />}
    </div>
  );
}

function Control() {
  const me = useSession().actor.id;
  const state = useAlerts();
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
        label="Turn notifications"
        hint={
          state === 'blocked'
            ? "Notifications are blocked. Allow them for Zolvery in your browser's or device's settings."
            : HINT
        }
        on={state === 'on'}
        disabled={busy || state === 'blocked'}
        onChange={(on) => run(() => turn(me, on))}
      />
      <Problem>{error}</Problem>
    </div>
  );
}

function Setting({ table }: Slots['table.settings']) {
  return table.pace ? <Control /> : null;
}

function AccountSection() {
  const state = useAlerts();
  if (!state || state === 'none') return null;
  return (
    <Section title="Notifications">
      <Control />
    </Section>
  );
}

/** Keeps the badge current and clears notifications about the table in sight. */
function Keeper() {
  const { actor, offline } = useSession();
  const path = usePath();
  const who = can(actor, 'account.notify') ? actor.id : null;
  const on = useAlerts(!!host.alerts?.known()) === 'on';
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
    'table.below': [{ component: Offer }],
    'table.settings': [{ component: Setting }],
    'account.section': [{ order: -20, component: AccountSection }],
  },
});
