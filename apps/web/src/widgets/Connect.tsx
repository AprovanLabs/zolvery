// Where a player lets the widgets on this phone show their matches.
import { type ReactNode, useState } from 'react';
import {
  type ApproveWidgetPairing,
  hasAccount,
  isWidgetKey,
  signInPath,
  type WidgetPairing,
  type WidgetPairingCode,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useLoad, useSession } from '../app/api';
import { useSearch } from '../app/router';
import { PAIRS } from '../app/shell';
import { Avatar, Button, ButtonLink, GameIcon, Load, Notice, Page, Problem } from '../app/ui';
import { PAIRING, toApp } from './pairing';
import './widgets.css';

const TITLE = 'Connect your widget';

const ToApp = ({
  to,
  kind = 'primary',
  children,
}: {
  to: string;
  kind?: 'primary' | 'secondary';
  children: ReactNode;
}) => (
  <a className={`btn btn-${kind}`} href={to}>
    {children}
  </a>
);

export function Connect() {
  const { actor } = useSession();
  const asked = new URLSearchParams(useSearch()).get('challenge');
  const challenge = isWidgetKey(asked) ? asked : null;
  const offer = useLoad(`${PAIRING}:${actor.id}`, () => api<WidgetPairing>(PAIRING));
  const back = challenge ? (
    <ToApp to={toApp('cancel')} kind="secondary">
      Go back
    </ToApp>
  ) : (
    <ButtonLink to="/" kind="secondary">
      See all games
    </ButtonLink>
  );

  let body: ReactNode;
  if (!PAIRS && !challenge)
    body = (
      <Notice title="Connect from your phone" action={back}>
        Add the Zolvery widget to your phone's home screen and choose your latest game there.
      </Notice>
    );
  else if (!actor.id && challenge)
    body = (
      <Notice
        title="Sign in to connect your widget"
        action={
          <div className="actions-even">
            <ButtonLink to={signInPath(location.pathname + location.search)}>Sign in</ButtonLink>
            {back}
          </div>
        }
      >
        Your widget shows the turn-based games you're playing with friends.
      </Notice>
    );
  else
    body = (
      <Load of={offer}>
        {(o) =>
          o.open && o.entry ? (
            <Approve offer={o as Required<WidgetPairing>} challenge={challenge} back={back} />
          ) : (
            <Notice title="Matches aren't in widgets yet" action={back}>
              You can't show matches in a widget right now. Games against the computer still work
              there.
            </Notice>
          )
        }
      </Load>
    );
  return (
    <Page narrow>
      <main className="column widget-connect">{body}</main>
    </Page>
  );
}

function Approve({
  offer: { entry },
  challenge,
  back,
}: {
  offer: Required<WidgetPairing>;
  challenge: string | null;
  back: ReactNode;
}) {
  const { actor } = useSession();
  const { busy, error, run } = useAction();
  const [done, setDone] = useState<string | null>(null);
  const art = <GameIcon src={entry.icon} name={entry.name} size={72} />;

  if (done)
    return (
      <Notice title="One moment" art={art} action={<ToApp to={done}>Finish connecting</ToApp>}>
        If nothing happens, tap below to finish.
      </Notice>
    );
  const approve = () =>
    run(async () => {
      const { code } = await api<WidgetPairingCode>(PAIRING, {
        challenge,
      } as ApproveWidgetPairing);
      const to = toApp('paired', { code });
      setDone(to);
      location.assign(to);
    });
  return (
    <Notice
      title={TITLE}
      art={art}
      action={
        <div className="widget-approve">
          <span className="widget-who">
            <Avatar name={actor.name} player={hasAccount(actor) ? actor.id : null} />
            {actor.name}
          </span>
          <Problem>{error}</Problem>
          <div className="actions-even">
            {challenge ? (
              <Button kind="primary" disabled={busy} onClick={approve}>
                Connect
              </Button>
            ) : (
              <ToApp to={toApp('start', { entry: entry.slug })}>Connect</ToApp>
            )}
            {challenge ? back : null}
          </div>
        </div>
      }
      more="Anyone who sees your home screen can see the board and who you're playing. Signing out disconnects the widget."
    >
      See your turn-based games with friends and take your turn from your home screen.
    </Notice>
  );
}
