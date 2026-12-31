// An open draft: its files, autosave, and the latest preview build.
import {
  type CheckReport,
  type Draft,
  guessName,
  type PreviewResult,
  type Problem,
  type Saved,
  type SourceFile,
  type SourceFiles,
} from 'zolvery/platform';
import { ApiFailure, api } from '../app/api';
import { sendTrace } from './trace';

export type Build = Extract<PreviewResult, { ok: true }> & { id: number };

export interface DraftState {
  draft: Draft;
  files: SourceFiles;
  save: 'saved' | 'pending' | 'saving' | 'error' | 'conflict';
  saveError: string | null;
  building: boolean;
  /** The last build that worked. */
  build: Build | null;
  /** Why the latest build failed. */
  problems: Problem[];
  /** The last files replaced wholesale, for undo. */
  undo: { label: string; files: SourceFiles } | null;
}

const SAVE_MS = 700;

/** Asks the server for a preview build, waiting a little when it is busy. */
export async function fetchBuild(path: string, over: () => boolean): Promise<PreviewResult> {
  for (let tries = 0; ; tries++) {
    try {
      return await api<PreviewResult>(path, {});
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 503 && tries < 3 && !over()) {
        await new Promise((ok) => setTimeout(ok, 1000 * (tries + 1)));
        continue;
      }
      return { ok: false, problems: [{ message: (e as Error).message }] };
    }
  }
}

export class DraftStore {
  private state: DraftState;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private dirty = false;
  private builds = 0;
  private building: Promise<void> | null = null;
  private builtAt = 0;
  private again = false;
  private closed = false;
  readonly path: string;

  constructor(draft: Draft) {
    this.path = `/maker/games/${draft.id}`;
    this.state = {
      draft,
      files: draft.files,
      save: 'saved',
      saveError: null,
      building: true,
      build: null,
      problems: [],
      undo: null,
    };
  }

  get = () => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  private set(patch: Partial<DraftState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  open() {
    this.closed = false;
    void this.rebuild();
    const poll = this.state.draft.local ? setInterval(() => void this.pull(), 1000) : undefined;
    return () => {
      clearInterval(poll);
      void this.flush().catch(() => {});
      this.closed = true;
    };
  }

  get unsaved() {
    return this.dirty || !!this.saving;
  }

  edit(path: string, body: SourceFile) {
    this.change({ ...this.state.files, [path]: body });
  }

  change(files: SourceFiles) {
    this.dirty = true;
    const conflict = this.state.save === 'conflict';
    this.set({ files, save: conflict ? 'conflict' : 'pending' });
    if (conflict) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush().catch(() => {}), SAVE_MS);
  }

  /** Replaces every file and remembers the old ones. */
  replace(files: SourceFiles, label: string) {
    const before = this.state.files;
    this.change(files);
    this.set({ undo: { label, files: before } });
    void this.flush().catch(() => {});
  }

  undo() {
    const u = this.state.undo;
    if (!u) return;
    this.change(u.files);
    this.set({ undo: null });
    void this.flush().catch(() => {});
  }

  dismissUndo = () => this.set({ undo: null });

  /** Saves pending edits. Resolves to the draft's `seq`. */
  flush = async (): Promise<number> => {
    clearTimeout(this.timer);
    while (this.saving) await this.saving;
    if (this.state.save === 'conflict') throw new Error(this.state.saveError ?? 'Conflict');
    if (this.dirty) {
      this.saving = this.write().finally(() => {
        this.saving = null;
      });
      await this.saving;
      if (this.dirty) return this.flush();
      if (!this.closed) void this.rebuild();
    }
    return this.state.draft.seq;
  };

  private async write() {
    const files = this.state.files;
    this.dirty = false;
    this.set({ save: 'saving', saveError: null });
    try {
      const r = await api<Saved>(this.path, { seq: this.state.draft.seq, files });
      this.set({
        draft: {
          ...this.state.draft,
          ...r,
          files,
          name: guessName(files) ?? this.state.draft.name,
        },
        save: this.dirty ? 'pending' : 'saved',
      });
    } catch (e) {
      this.dirty = true;
      const conflict = e instanceof ApiFailure && e.status === 409;
      this.set({ save: conflict ? 'conflict' : 'error', saveError: (e as Error).message });
      throw e;
    }
  }

  /** Drops local edits and loads the stored draft. */
  async reload() {
    const draft = await api<Draft>(this.path);
    this.dirty = false;
    clearTimeout(this.timer);
    this.set({ draft, files: draft.files, save: 'saved', saveError: null, undo: null });
    void this.rebuild();
  }

  /** Takes in a change the server made. With `label`, the maker can undo it. */
  adopt = async (label?: string) => {
    const before = this.state.files;
    const draft = await api<Draft>(this.path);
    if (draft.seq === this.state.draft.seq) return;
    if (this.unsaved)
      return this.set({ save: 'conflict', saveError: 'This draft changed somewhere else.' });
    this.set({ draft, files: draft.files, undo: label ? { label, files: before } : null });
    void this.rebuild();
  };

  /** Keeps local edits over a newer stored draft. */
  async overwrite() {
    const draft = await api<Draft>(this.path);
    this.set({ draft, save: 'pending', saveError: null });
    this.dirty = true;
    await this.flush();
  }

  /** Refreshes what the server knows about the draft, keeping local edits. */
  async refresh() {
    const draft = await api<Draft>(this.path);
    if (draft.seq === this.state.draft.seq) this.set({ draft });
  }

  // `zolvery dev`: pick up edits made in another editor.
  private async pull() {
    if (this.unsaved || this.state.save !== 'saved') return;
    const draft = await api<Draft>(this.path).catch(() => null);
    if (!draft || draft.seq === this.state.draft.seq || this.unsaved) return;
    this.set({ draft, files: draft.files });
    void this.rebuild();
  }

  /** Has the server build the preview again when its frame may be about to expire. */
  renew = async () => {
    const keep = this.state.build?.keepMs;
    if (keep && Date.now() - this.builtAt > keep / 2) await (this.building ?? this.rebuild());
  };

  async rebuild(): Promise<void> {
    if (this.building) {
      this.again = true;
      return;
    }
    this.building = this.run();
    await this.building;
  }

  private async run(): Promise<void> {
    this.set({ building: true });
    try {
      const r = await fetchBuild(`${this.path}/preview`, () => this.closed);
      if (!this.again) {
        if (r.ok) {
          this.builtAt = Date.now();
          const old = this.state.build;
          const same = old && old.frame === r.frame && old.rules === r.rules;
          this.set({ build: same ? old : { ...r, id: ++this.builds }, problems: [] });
        } else this.set({ problems: r.problems });
      }
    } finally {
      this.building = null;
      if (this.again && !this.closed) {
        this.again = false;
        await this.rebuild();
      } else {
        this.again = false;
        this.set({ building: false });
      }
    }
  }

  /** Saves edits and readies what the server's checks need from this device. */
  async prepare(): Promise<number> {
    const seq = await this.flush();
    const realtime = Object.values(this.state.files).some(
      (f) => typeof f === 'string' && f.includes('realtime'),
    );
    if (realtime && !this.state.draft.local) {
      while (this.building) await new Promise((ok) => setTimeout(ok, 100));
      const { build, problems } = this.state;
      if (build && !problems.length) {
        await this.renew();
        await sendTrace(build);
      }
    }
    return seq;
  }

  async check(): Promise<CheckReport> {
    await this.prepare();
    return api<CheckReport>(`${this.path}/check`, {});
  }
}
