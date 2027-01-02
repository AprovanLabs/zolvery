import type { ComponentType } from 'react';
import { can, FRIEND_REQUEST_DAYS, FRIENDS_FLAG, FRIENDS_PAGE, hasAccount } from 'zolvery/platform';
import { SignInFirst } from '../account/parts';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { host } from '../app/host';
import type { Params } from '../app/router';
import { later, Missing, Page } from '../app/ui';

type Parts = typeof import('./Friends');
const load = () => import('./Friends');

/** The signed-in account, while friends lists are on for it. */
function useOwner() {
  const { actor, flags, offline } = useSession();
  const on = !!flags?.includes(FRIENDS_FLAG) && !host.chat;
  return { on, who: on && !offline && can(actor, 'account.friends') ? actor.id : null };
}

/** Loads a part of friends lists only for players who have them. */
const part = <P extends object>(pick: (m: Parts) => ComponentType<P>) => {
  const Part = later<P>(() => load().then(pick), null);
  return (props: P) => (useOwner().who ? <Part {...props} /> : null);
};

const page = (pick: (m: Parts) => ComponentType<{ params: Params }>) => {
  const Part = later(() => load().then(pick));
  return (props: { params: Params }) => {
    const { actor } = useSession();
    if (!useOwner().on) return <Missing />;
    if (hasAccount(actor)) return <Part key={actor.id} {...props} />;
    return (
      <Page narrow back={{ to: '/', label: 'Games' }}>
        <SignInFirst title="Play with friends">
          Sign in to add friends and invite them to games.
        </SignInFirst>
      </Page>
    );
  };
};

const Deleting = () =>
  useOwner().who ? (
    <p className="muted">Your friends list and friend requests are removed too.</p>
  ) : null;

function Privacy({ friends, friendsOnWeb }: Slots['privacy.section']) {
  if (!friends) return null;
  return (
    <>
      <h3>Friends</h3>
      {friendsOnWeb && (
        <p>
          Friends lists are available only on the website for now. Someone using the website can
          still send you a friend request if you play only in the app. You'll see it, and any
          notification about it, only on the website. Invitations to games from friends reach you in
          the app too.
        </p>
      )}
      <p>
        With an account, you can add other players as friends. We store who sent each friend
        request, who received it, whether it was accepted, and when. We use this to show you your
        friends, to let friends invite each other to games, and to notify you about requests if you
        turned notifications on.
      </p>
      <p>
        Your friends list is private. Each friend sees only that the two of you are friends, and a
        request shows your display name and profile picture to the person you send it to. Anyone
        signed in can find you by your exact display name, your profile, or your friend link and
        send you a request. We use the name or link you enter to find that player and don't store
        it. We suggest people you played with lately from your recent matches.
      </p>
      <p>
        You can turn off friend requests on your friends page. That declines any requests waiting,
        and nobody new can send you one. We remember this choice until you turn requests back on or
        delete your account. Players who look you up can see that you aren't accepting requests.
      </p>
      <p>
        Removing a friend or cancelling a request deletes it. We don't notify the other player, but
        they no longer see you on their list. Requests expire after {FRIEND_REQUEST_DAYS} days. If
        you decline one, we remember that until the request expires, so the same player can't send
        it again right away. Blocking someone deletes any friendship and requests between you. While
        a moderator hides a player, their friendships stay out of sight. Deleting your account
        deletes your friendships and requests.
      </p>
    </>
  );
}

export default defineFeature({
  routes: [
    { path: FRIENDS_PAGE, component: page((m) => m.FriendsPage) },
    { path: `${FRIENDS_PAGE}/add/:id`, component: page((m) => m.AddPage) },
    { path: `${FRIENDS_PAGE}/invite/:id`, component: page((m) => m.InvitePage) },
  ],
  slots: {
    header: [{ order: 90, component: part((m) => m.HeaderFriends) }],
    'home.sections': [{ order: -9, component: part((m) => m.HomeFriends) }],
    'profile.actions': [{ order: -10, component: part((m) => m.ProfileFriend) }],
    'player.options': [{ component: part((m) => m.FriendOptions) }],
    'player.blocking': [{ component: part((m) => m.BlockingFriend) }],
    'account.links': [{ order: -20, component: part((m) => m.AccountFriends) }],
    'account.delete': [{ component: Deleting }],
    'privacy.section': [{ order: 4, component: Privacy }],
  },
});
