import { signInPath } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { Link, usePath } from '../app/router';
import { Avatar } from '../app/ui';
import { AcceptInvite, ManageMakers } from './makers';
import { ProfilePage } from './profile';
import { ProvidersPrivacy } from './providers';
import { Settings } from './settings';
import { DevSignIn, SignIn, Welcome } from './signin';
import './account.css';

function HeaderAccount() {
  const { actor, signIn } = useSession();
  const path = usePath();
  // The guest feature fills this place for guests.
  if (actor.guest) return null;
  if (actor.id)
    return (
      <Link
        to="/account"
        className="acct-me acct-entry"
        aria-label={`Account: ${actor.name}`}
        title={actor.name}
      >
        <Avatar name={actor.name} player={actor.id} />
      </Link>
    );
  if (!signIn || /^\/(signin|invite|account)(\/|$)/.test(path)) return null;
  return (
    <Link to={signInPath(path + location.search)} className="btn btn-quiet acct-entry">
      Sign in
    </Link>
  );
}

export default defineFeature({
  routes: [
    { path: '/signin', component: SignIn },
    { path: '/signin/dev', component: DevSignIn },
    { path: '/welcome', component: Welcome },
    { path: '/account', component: Settings },
    { path: '/account/makers', component: ManageMakers, webOnly: true },
    { path: '/players/:id', component: ProfilePage },
    { path: '/invite/:token', component: AcceptInvite, webOnly: true },
  ],
  slots: {
    header: [{ order: 100, component: HeaderAccount }],
    'privacy.section': [{ order: -10, component: ProvidersPrivacy }],
  },
});
