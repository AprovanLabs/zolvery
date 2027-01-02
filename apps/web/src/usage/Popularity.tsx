// How games and categories are doing, for moderators.
import { useState } from 'react';
import {
  CATEGORIES,
  DISLIKES,
  type Dislike,
  type GamePopularity,
  type PopularityHistory,
  type PopularityReport,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi } from '../app/api';
import { ago, plural } from '../app/format';
import { Empty, Figures, Fold, Item, Items, Stack, Tag, Toolbar, ToolbarText } from '../app/manage';
import {
  Button,
  ButtonLink,
  Detail,
  Dialog,
  Load,
  More,
  optionsOf,
  Pick,
  Problem,
  SearchField,
  Section,
} from '../app/ui';
import { playPath } from '../play/model';
import { count } from '../stats/format';
import { Days } from '../stats/Stats';

const FEW = 10;

const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`);
const of = (r: number | null, n: number, all: number) =>
  r === null ? '–' : `${pct(r)} (${count(n)} of ${count(all)})`;
const sum = (
  games: GamePopularity[],
  k: 'likes' | 'dislikes' | 'favorites' | 'favorited' | 'players',
) => games.reduce((n, g) => n + g[k], 0);
const ratio = (a: number, b: number) => (b ? a / b : null);

const ORDERS = {
  rank: 'Catalog order',
  players: 'Most players',
  trend: 'Rising fastest',
  liked: 'Most liked',
  disliked: 'Most disliked',
  kept: 'Most favorited',
} as const;
type Order = keyof typeof ORDERS;

const BY: Record<Order, (g: GamePopularity) => number> = {
  rank: (g) => -g.rank,
  players: (g) => g.players,
  trend: (g) => g.trend,
  liked: (g) => (g.ratings ? g.quality : -1),
  disliked: (g) => (g.ratings ? 1 - g.quality : -1),
  kept: (g) => g.favoriteRate ?? -1,
};

const active = (g: GamePopularity) => g.players + g.ratings + g.favorites + g.plays > 0;

function One({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const loaded = useApi<PopularityHistory>(`/usage/popularity/${encodeURIComponent(slug)}`);
  return (
    <Dialog title={name} onClose={onClose}>
      <div className="stats-wrap">
        <Load of={loaded}>
          {({ game: g, days }) => (
            <div className="stats-more">
              <Days
                total={plural(g.playerDays, 'play')}
                days={days.map((d) => ({
                  day: d.day,
                  n: d.players,
                  label: `${plural(d.players, 'player')}, ${plural(d.likes, 'like')}, ${plural(d.dislikes, 'dislike')}`,
                }))}
              />
              <div>
                <Detail label="Place in catalog">#{g.rank}</Detail>
                <Detail label="Players">{count(g.players)}</Detail>
                <Detail label="This week">
                  {count(g.recent)}, from {count(g.previous)}
                </Detail>
                <Detail label="Came back">{of(g.returnRate, g.returning, g.players)}</Detail>
                <Detail label="Liked">{of(g.likeRate, g.likes, g.ratings)}</Detail>
                <Detail label="Disliked">{of(g.dislikeRate, g.dislikes, g.ratings)}</Detail>
                <Detail label="Favorited">{of(g.favoriteRate, g.favorited, g.players)}</Detail>
                <Detail label="Favorites in all">{count(g.favorites)}</Detail>
                <Detail label="Answered when asked">
                  {g.asked ? `${pct(g.responseRate)} of ${count(g.asked)}` : '–'}
                </Detail>
                <Detail label="Matches finished">
                  {of(g.completionRate, g.finished, g.plays)}
                </Detail>
              </div>
              {Object.keys(g.reasons).length > 0 && (
                <div>
                  <h3>Why players disliked it</h3>
                  {(Object.entries(g.reasons) as [Dislike, number][])
                    .sort((a, b) => b[1] - a[1])
                    .map(([r, n]) => (
                      <Detail key={r} label={DISLIKES[r]}>
                        {n}
                      </Detail>
                    ))}
                </div>
              )}
              <p className="stats-note">
                Counts signed-in players, at most one play each per day. For Zolvery's own games,
                matches finished covers only matches played online.
              </p>
              <ButtonLink kind="secondary" to={playPath(g.slug)}>
                Open game
              </ButtonLink>
            </div>
          )}
        </Load>
      </div>
    </Dialog>
  );
}

function Report({ r, refresh, busy }: { r: PopularityReport; refresh: () => void; busy: boolean }) {
  const [order, setOrder] = useState<Order>('rank');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<GamePopularity | null>(null);
  const likes = sum(r.games, 'likes');
  const dislikes = sum(r.games, 'dislikes');
  const ratings = likes + dislikes;
  const find = q.trim().toLowerCase();
  const list = r.games
    .filter((g) => (find ? g.name.toLowerCase().includes(find) : active(g)))
    .sort((a, b) => BY[order](b) - BY[order](a) || a.rank - b.rank);
  const shown = all ? list : list.slice(0, FEW);
  const groups = r.categories.filter((c) => c.playerDays + c.likes + c.dislikes + c.favorites > 0);
  return (
    <Stack>
      <Toolbar>
        <ToolbarText note={`Updated ${ago(r.at)}`}>
          Signed-in players over the last {r.windowDays} days
        </ToolbarText>
        <Button small disabled={busy} onClick={refresh}>
          Refresh
        </Button>
      </Toolbar>
      <Figures
        of={[
          { label: 'Players', value: count(r.players) },
          { label: 'Liked', value: pct(ratio(likes, ratings)) },
          { label: 'Disliked', value: pct(ratio(dislikes, ratings)) },
          {
            label: 'Favorited',
            value: pct(ratio(sum(r.games, 'favorited'), sum(r.games, 'players'))),
          },
        ]}
      />
      {r.sparse && (
        <p className="hint">
          Too few players to show trending games yet. The catalog leans on its starting order until
          more people play.
        </p>
      )}
      {groups.length > 0 && (
        <Fold label="Categories">
          <Items label="Categories by popularity">
            {groups.map((c) => (
              <Item
                key={c.category}
                title={CATEGORIES[c.category]}
                facts={[
                  `${plural(c.recent, 'play')} this week, ${count(c.previous)} the week before`,
                  c.likeRate !== null && `${pct(c.likeRate)} liked`,
                  plural(c.favorites, 'favorite'),
                ]}
                end={c.trending && <Tag strong>Trending</Tag>}
              />
            ))}
          </Items>
        </Fold>
      )}
      <Toolbar>
        <SearchField label="Find a game" value={q} onChange={setQ} />
        <Pick label="Order games" value={order} options={optionsOf(ORDERS)} onChange={setOrder} />
      </Toolbar>
      {shown.length ? (
        <Items label="Games by popularity">
          {shown.map((g) => (
            <Item
              key={g.slug}
              label={g.name}
              title={`${g.rank}. ${g.name}`}
              facts={[
                g.held && 'On hold',
                g.trending && 'Trending',
                g.topRated && 'Top rated',
                plural(g.players, 'player'),
                g.ratings > 0 && `${pct(g.likeRate)} liked`,
                g.ratings > 0 && `${pct(g.dislikeRate)} disliked`,
                g.players > 0 && `${pct(g.favoriteRate)} favorited`,
                !g.players && g.favorites > 0 && plural(g.favorites, 'favorite'),
              ]}
              end={
                <Button small aria-label={`Details for ${g.name}`} onClick={() => setOpen(g)}>
                  Details
                </Button>
              }
            />
          ))}
        </Items>
      ) : (
        <Empty icon="chart" title={find ? 'No games match.' : 'No play yet.'}>
          {find ? 'Try another name.' : 'Games appear here once signed-in players finish them.'}
        </Empty>
      )}
      {!all && list.length > FEW && (
        <More onClick={() => setAll(true)}>Show all {count(list.length)} games</More>
      )}
      {open && <One slug={open.slug} name={open.name} onClose={() => setOpen(null)} />}
    </Stack>
  );
}

export function Popularity() {
  const loaded = useApi<PopularityReport>('/usage/popularity');
  const [next, setNext] = useState<PopularityReport>();
  const { busy, error, run } = useAction();
  const refresh = () =>
    run(async () => setNext(await api<PopularityReport>('/usage/popularity', {})));
  return (
    <Section title="Popularity">
      <Problem>{error}</Problem>
      <Load of={loaded}>{(r) => <Report r={next ?? r} refresh={refresh} busy={busy} />}</Load>
    </Section>
  );
}
