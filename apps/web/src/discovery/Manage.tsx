// Listing details for makers and moderators.
import { type ReactNode, useState } from 'react';
import {
  CATEGORIES,
  type Category,
  type CurateGame,
  curationProblem,
  type Draft,
  type GameMeta,
  hasMeta,
  isBroad,
  LENGTHS,
  type ListingInfo,
  META_LIMITS,
  metaProblem,
  offered,
  type Proposal,
  type ProposeMeta,
  TAG_IDS,
  TAGS,
  type Tag,
  tagInfo,
  tidyMeta,
} from 'zolvery/platform';
import { useAction } from '../app/actions';
import { ApiFailure, api, useApi, useSession } from '../app/api';
import type { Slots } from '../app/features';
import { ago } from '../app/format';
import { Glyph, Item, Items } from '../app/manage';
import { recount } from '../app/moderation';
import {
  Button,
  Chips,
  Detail,
  Dialog,
  Load,
  More,
  optionsOf,
  Problem,
  SearchField,
  Section,
  SwitchRow,
} from '../app/ui';
import { players, playPath } from '../play/model';
import { tagNames } from './model';
import { catalog } from './taste';

const infoPath = (id: string) => `/discovery/games/${encodeURIComponent(id)}`;
const curate = async (id: string, body: CurateGame) => {
  const next = await api<ListingInfo>(`/discovery/curate/${encodeURIComponent(id)}`, body);
  catalog.forget();
  return next;
};

const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function Summary({ meta }: { meta: GameMeta }) {
  if (!hasMeta(meta)) return <p className="hint">No details yet.</p>;
  return (
    <div>
      {meta.category && <Detail label="Category">{CATEGORIES[meta.category]}</Detail>}
      {meta.length && <Detail label="Play time">{LENGTHS[meta.length]}</Detail>}
      {meta.group && <Detail label="Group size">{players({ seats: meta.group })}</Detail>}
      {meta.tags && <Detail label="Tags">{tagNames(meta).join(', ')}</Detail>}
      {meta.aliases && <Detail label="Other names">{meta.aliases.join(', ')}</Detail>}
    </div>
  );
}

function Names({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value} maxLength={240} onChange={(e) => onChange(e.target.value)} />
      <small className="hint">{hint}</small>
    </label>
  );
}

const SPECIFIC = TAG_IDS.filter((t) => !isBroad(t));
const BROAD = TAG_IDS.filter(isBroad);
const GROUPS = (Object.keys(CATEGORIES) as Category[]).filter((c) =>
  SPECIFIC.some((t) => tagInfo(t).home === c),
);
const finds = (t: Tag, q: string) => {
  const { name, about, also = [] } = tagInfo(t);
  return [name, about, ...also].some((w) => w.toLowerCase().includes(q));
};

/** Picks specific tags, those usual for the category first. */
function TagPicker({
  category,
  tags,
  toggle,
}: {
  category?: Category;
  tags: Tag[];
  toggle: (t: Tag) => void;
}) {
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const chosen = tags.filter((t) => !isBroad(t));
  const full = chosen.length >= META_LIMITS.tags;
  const home = SPECIFIC.filter((t) => category && tagInfo(t).home === category);
  const open = more || (!!category && !home.length);
  const find = q.trim().toLowerCase();
  const chips = (list: Tag[], label: string, title?: string) =>
    list.length > 0 && (
      <Chips
        key={label}
        label={label}
        title={title}
        options={optionsOf(TAGS, list)}
        on={(t) => chosen.includes(t)}
        full={full}
        onToggle={toggle}
      />
    );
  // Chosen tags stay where they were picked, so nothing jumps under the finger.
  const first = open ? home : [...home, ...chosen.filter((t) => !home.includes(t))];
  const rest = SPECIFIC.filter((t) => (find ? finds(t, find) : !home.includes(t)));
  return (
    <div className="tag-picker">
      <span className="tag-picker-title">Tags, up to {META_LIMITS.tags}</span>
      {!(open && find) && chips(first, 'Tags')}
      {open ? (
        <>
          <SearchField
            label="Find a tag"
            value={q}
            onChange={setQ}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          />
          <div className="tag-groups">
            {find
              ? chips(rest, 'Tags found') || <p className="hint">No tag matches “{q.trim()}”.</p>
              : GROUPS.map((c) =>
                  chips(
                    rest.filter((t) => tagInfo(t).home === c),
                    `${CATEGORIES[c]} tags`,
                    CATEGORIES[c],
                  ),
                )}
          </div>
        </>
      ) : (
        <More onClick={() => setMore(true)}>More tags</More>
      )}
      {chosen.length ? (
        <ul className="tag-meanings">
          {chosen.map((t) => (
            <li key={t}>
              <b>{TAGS[t]}</b> {tagInfo(t).about}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">Pick the one that fits best first.</p>
      )}
    </div>
  );
}

/** A form's draft of `GameMeta`, with other names and group size as typed. */
function useMeta(start: GameMeta) {
  const [meta, set] = useState(start);
  const [aliases, setAliases] = useState((start.aliases ?? []).join(', '));
  const [grouped, setGrouped] = useState(!!start.group);
  const [low, setLow] = useState(String(start.group?.min ?? 2));
  const [high, setHigh] = useState(String(start.group?.max ?? 8));
  const value: GameMeta = {
    ...meta,
    group: grouped ? { min: Number(low), max: Number(high) } : undefined,
    aliases: split(aliases),
  };
  const tags = meta.tags ?? [];
  const toggle = (t: Tag) =>
    set({ ...meta, tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t] });
  const size = (label: string, v: string, change: (v: string) => void) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={META_LIMITS.group}
        value={v}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
  const form = (
    <>
      <Chips
        label="Category"
        title="Category"
        options={optionsOf(CATEGORIES)}
        on={(c) => meta.category === c}
        onToggle={(c) => set({ ...meta, category: meta.category === c ? undefined : c })}
      />
      <Chips
        label="Play time"
        title="Play time"
        options={optionsOf(LENGTHS)}
        on={(l) => meta.length === l}
        onToggle={(l) => set({ ...meta, length: meta.length === l ? undefined : l })}
      />
      <TagPicker category={meta.category} tags={tags} toggle={toggle} />
      <Chips
        label="Style"
        title={`Style, up to ${META_LIMITS.broad}`}
        options={optionsOf(TAGS, BROAD)}
        on={(t) => tags.includes(t)}
        full={tags.filter(isBroad).length >= META_LIMITS.broad}
        onToggle={toggle}
      />
      <div>
        <SwitchRow
          label="A group shares one device"
          hint="For party games where several people play on one screen."
          on={grouped}
          onChange={setGrouped}
        />
        {grouped && (
          <div className="group-size">
            {size('Fewest players', low, setLow)}
            {size('Most players', high, setHigh)}
          </div>
        )}
      </div>
      <Names
        label="Other names"
        hint="Names players might search for, separated by commas."
        value={aliases}
        onChange={setAliases}
      />
    </>
  );
  return { form, value };
}

function Form({
  save,
  label,
  children,
}: {
  save: () => Promise<unknown>;
  label: string;
  children: ReactNode;
}) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="listing-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(save);
      }}
    >
      {children}
      <Problem>{error}</Problem>
      <Button kind="primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : label}
      </Button>
    </form>
  );
}

function checked(meta: GameMeta): GameMeta {
  const bad = metaProblem(meta);
  if (bad) throw new Error(bad);
  return tidyMeta(meta);
}

function useInfo(id: string) {
  const loaded = useApi<ListingInfo>(infoPath(id));
  const [next, set] = useState<ListingInfo>();
  return { loaded, info: next ?? (loaded.status === 'ready' ? loaded.data : null), set };
}

function Propose({
  info,
  early,
  done,
}: {
  info: ListingInfo;
  early: boolean;
  done: (i: ListingInfo) => void;
}) {
  const { form, value } = useMeta(info.proposed ?? info.meta);
  return (
    <Form
      label={early ? 'Save details' : 'Send for review'}
      save={async () => {
        const body: ProposeMeta = { meta: checked(value) };
        done(await api<ListingInfo>(infoPath(info.id), body));
      }}
    >
      <p className="muted">
        These help players find your game.{' '}
        {early
          ? 'A reviewer confirms them with the game.'
          : 'A reviewer confirms them before they appear.'}
      </p>
      {form}
    </Form>
  );
}

/** The maker's view in the editor. */
export function Mine({ draft }: { draft: Draft }) {
  const { actor } = useSession();
  const { info, set } = useInfo(draft.id);
  const [open, setOpen] = useState(false);
  if (!info) return null;
  const shown = info.proposed ?? info.meta;
  const early = draft.listed === false;
  return (
    <Section title="Catalog listing">
      <div className="listing-settle">
        {hasMeta(shown) || info.proposed ? (
          <Summary meta={shown} />
        ) : (
          <p className="hint">Add a category and play time so players can find this game.</p>
        )}
        {info.proposed && (
          <p className="hint">
            {early ? 'A reviewer confirms these with the game.' : 'Waiting for a reviewer.'}
          </p>
        )}
        {offered(actor, 'game.publish', draft) && (
          <div className="actions">
            <Button onClick={() => setOpen(true)}>
              {hasMeta(shown) ? 'Change listing' : 'Describe this game'}
            </Button>
          </div>
        )}
      </div>
      {open && (
        <Dialog title="Catalog listing" onClose={() => setOpen(false)}>
          <Propose
            info={info}
            early={early}
            done={(i) => {
              set(i);
              setOpen(false);
            }}
          />
        </Dialog>
      )}
    </Section>
  );
}

function CurateForm({ info, done }: { info: ListingInfo; done: (i: ListingInfo) => void }) {
  const { form, value } = useMeta(info.proposed ?? info.meta);
  const [c, set] = useState(info.curation);
  const [groups, setGroups] = useState(c.collections.join(', '));
  return (
    <Form
      label={info.proposed ? 'Confirm and save' : 'Save listing'}
      save={async () => {
        const curation = { ...c, collections: split(groups) };
        const bad = curationProblem(curation);
        if (bad) throw new Error(bad);
        done(
          await curate(
            info.id,
            info.fixed ? { curation } : { meta: checked(value), seen: info.proposed, curation },
          ),
        );
      }}
    >
      {info.proposed && <p className="muted">The maker asked for these details.</p>}
      {info.fixed ? (
        <>
          <Summary meta={info.meta} />
          <p className="hint">These details come with the app.</p>
        </>
      ) : (
        form
      )}
      <div>
        <SwitchRow
          label="Can be featured"
          hint="May lead the home page or its category."
          on={c.featured}
          onChange={(featured) => set({ ...c, featured })}
        />
        {info.remix && (
          <SwitchRow
            label="List on its own"
            hint="Otherwise it appears under the original game."
            on={c.standalone}
            onChange={(standalone) => set({ ...c, standalone })}
          />
        )}
      </div>
      <Names
        label="Collections"
        hint="Shown under All categories. Separate titles with commas."
        value={groups}
        onChange={setGroups}
      />
    </Form>
  );
}

/** A moderator's form for one game. */
export function Curate({ id, done }: { id: string; done: (i: ListingInfo) => void }) {
  const loaded = useApi<ListingInfo>(infoPath(id));
  return <Load of={loaded}>{(info) => <CurateForm info={info} done={done} />}</Load>;
}

function Settle({
  info,
  done,
  approving,
}: {
  info: ListingInfo;
  done: (i: ListingInfo) => void;
  /** True when approving the game confirms these details. */
  approving?: boolean;
}) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const act = (body: CurateGame) =>
    run(async () => {
      try {
        done(await curate(info.id, { ...body, seen: info.proposed }));
      } catch (e) {
        if (approving && e instanceof ApiFailure && e.status === 409)
          done(await api<ListingInfo>(infoPath(info.id)));
        throw e;
      }
    });
  return (
    <>
      <Summary meta={info.proposed ?? info.meta} />
      {approving && info.proposed && (
        <p className="hint">
          {hasMeta(info.meta)
            ? 'The maker changed these details. Approving the game confirms them.'
            : 'Approving the game confirms these details.'}
        </p>
      )}
      <Problem>{error}</Problem>
      <div className="actions">
        {info.proposed && !approving && (
          <Button small disabled={busy} onClick={() => act({ meta: info.proposed! })}>
            Confirm details
          </Button>
        )}
        <Button
          small
          kind={info.proposed && !approving ? 'quiet' : 'secondary'}
          disabled={busy}
          onClick={() => setOpen(true)}
        >
          {hasMeta(info.proposed ?? info.meta) ? 'Change listing' : 'Add details'}
        </Button>
        {info.proposed && (
          <Button kind="quiet" disabled={busy} onClick={() => act({ decline: true })}>
            Decline details
          </Button>
        )}
      </div>
      {open && (
        <Dialog title={`Listing for ${info.name}`} onClose={() => setOpen(false)}>
          <CurateForm
            info={info}
            done={(i) => {
              setOpen(false);
              done(i);
            }}
          />
        </Dialog>
      )}
    </>
  );
}

/** On the page where a submitted game is reviewed. */
export function Review({ listing, approving, changed }: Slots['review.panel']) {
  if (!listing) return null;
  return (
    <Section title="Catalog listing">
      <div className="listing-settle">
        <Settle info={listing} done={changed} approving={approving} />
      </div>
    </Section>
  );
}

/** Changes makers asked for on games already listed. */
export function Proposals() {
  const loaded = useApi<Proposal[]>('/discovery/proposals');
  const [settled, setSettled] = useState<string[]>([]);
  if (loaded.status !== 'ready') return null;
  const left = loaded.data.filter((p) => !settled.includes(p.id));
  if (!left.length) return null;
  return (
    <Section title="Listing changes" aside={left.length}>
      <Items>
        {left.map((p) => (
          <Item
            key={p.id}
            article
            label={`Listing: ${p.name}`}
            icon={<Glyph name="edit" />}
            title={p.name}
            to={p.slug ? playPath(p.slug) : null}
            facts={[`by ${p.author}`, ago(p.at)]}
          >
            <Settle
              info={p}
              done={() => {
                setSettled((s) => [...s, p.id]);
                recount();
              }}
            />
          </Item>
        ))}
      </Items>
    </Section>
  );
}
