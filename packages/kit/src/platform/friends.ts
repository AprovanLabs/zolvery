// Friends lists. Only the two players in a friendship see it.
import type { Person } from './moderation';

/** The release flag for friends lists. */
export const FRIENDS_FLAG = 'zolvery-friends';

/** Friends one account may have. */
export const FRIENDS_MAX = 100;
/** Days a friend request waits for an answer. */
export const FRIEND_REQUEST_DAYS = 30;

/**
 * Where the viewer stands with another player. `asked` means the viewer sent
 * a request, `asking` that the other player sent one.
 */
export type FriendTie = 'none' | 'asked' | 'asking' | 'friends';

/**
 * One entry of `GET /api/friends`, which lists friends and open requests.
 * `POST /api/friends/:id/ask` sends a request, or accepts one waiting.
 * `POST /api/friends/:id/accept` only accepts one.
 * `POST /api/friends/:id/remove` declines or cancels a request, or ends a friendship.
 * Each answers with where the two stand now.
 * `GET /api/friends/:id` says where the viewer stands with one player they could add.
 * `GET /api/friends/recent` lists people the viewer played with lately and could add.
 */
export interface Friend extends Person {
  tie: FriendTie;
  /** When the request was sent or accepted. Absent with `none`. */
  at?: number;
  /** True with `none` when this player takes no friend requests. */
  closed?: true;
}

/**
 * `GET /api/friends/settings` and `POST /api/friends/settings`. Turning `requests` off
 * declines the requests waiting and refuses new ones.
 */
export interface FriendSettings {
  requests: boolean;
}

/** `POST /api/friends/find` answers with a `Friend`. `who` is an exact display name or a link. */
export interface FindFriend {
  who: string;
}

export const FRIENDS_PAGE = '/friends';
/** The link a player shares so others can add them. */
export const friendLink = (id: string) => `${FRIENDS_PAGE}/add/${encodeURIComponent(id)}`;
/** Where a game to invite this friend to is chosen. */
export const friendInvite = (id: string) => `${FRIENDS_PAGE}/invite/${encodeURIComponent(id)}`;
/** Names the friend to invite in the address of a game's setup screen. */
export const INVITE_PARAM = 'invite';
