import { useRef, useState } from 'react';
import {
  entryOf,
  extOf,
  isAudioFile,
  isBinaryFile,
  isTextFile,
  pathProblem,
  type SourceFile,
  type SourceFiles,
  sourceProblem,
  UPLOAD_EXT,
} from 'zolvery/platform';
import { BarButton, Button, Pick, Problem } from '../app/ui';
import type { DraftStore } from './draft';

/** The entry file first, then the rest by name. */
export function ordered(files: SourceFiles) {
  const entry = entryOf(files);
  return Object.keys(files).sort((a, b) => (a === entry ? -1 : b === entry ? 1 : a < b ? -1 : 1));
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

export const dataUrl = (path: string, f: SourceFile) =>
  typeof f === 'string'
    ? `data:${MIME[extOf(path)]};charset=utf-8,${encodeURIComponent(f)}`
    : `data:${MIME[extOf(path)]};base64,${f.base64}`;

export function Asset({ path, file }: { path: string; file: SourceFile }) {
  const type = MIME[extOf(path)] ?? '';
  return (
    <div className="ed-asset">
      {type.startsWith('audio') ? (
        // biome-ignore lint/a11y/useMediaCaption: a maker's own sound file
        <audio controls src={dataUrl(path, file)} />
      ) : (
        <img src={dataUrl(path, file)} alt={path} />
      )}
      <p className="mk-muted">
        Use it with <code>import asset from './{path}'</code>
      </p>
    </div>
  );
}

async function readUpload(f: File): Promise<[string, SourceFile]> {
  const path = f.name.replace(/[^\w.-]/g, '-').replace(/^[^A-Za-z0-9_]+/, '');
  const clean = path.slice(0, path.length - extOf(path).length) + extOf(path).toLowerCase();
  const bad = pathProblem(clean);
  if (bad) throw new Error(`${f.name}: ${bad}`);
  if (isAudioFile(clean))
    throw new Error(`${f.name}: games use the kit's sounds. Call playSound or useSound.`);
  if (f.size > 1024 * 1024) throw new Error(`${f.name} is too large`);
  if (isTextFile(clean)) return [clean, await f.text()];
  const bytes = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return [clean, { base64: btoa(bin) }];
}

const starter = (path: string) =>
  /^[^/]+\.test\.ts$/.test(path)
    ? `import { expect, it } from 'vitest';\nimport { play } from 'zolvery/test';\nimport { game } from './game';\n\nit('starts', async () => {\n  const m = await play(game);\n  expect(m.result).toBeNull();\n});\n`
    : extOf(path) === '.json'
      ? '{}\n'
      : '';

type Mode = 'new' | 'rename' | null;

export function Files({
  store,
  files,
  file,
  broken,
  compact,
  onOpen,
}: {
  store: DraftStore;
  files: SourceFiles;
  file: string;
  broken: Set<string>;
  compact: boolean;
  onOpen: (path: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = ordered(files);

  const begin = (m: Mode) => {
    setMode(m);
    setName(m === 'rename' ? file : '');
    setError(null);
  };
  const commit = (next: SourceFiles) => {
    const bad = sourceProblem(next);
    if (bad) setError(bad);
    else store.change(next);
    return !bad;
  };
  const submit = () => {
    const path = name.trim();
    if (mode === 'rename' && path === file) return begin(null);
    const bad =
      pathProblem(path) ??
      (Object.hasOwn(files, path)
        ? `${path} already exists`
        : mode === 'new' && isBinaryFile(path)
          ? isAudioFile(path)
            ? "Games use the kit's sounds. Call playSound or useSound."
            : 'Upload images instead'
          : mode === 'rename' && isBinaryFile(path) !== isBinaryFile(file)
            ? 'Keep the same kind of file'
            : null);
    if (bad) return setError(bad);
    const next = { ...store.get().files };
    if (mode === 'rename') {
      next[path] = next[file];
      delete next[file];
    } else next[path] = starter(path);
    if (commit(next)) {
      begin(null);
      onOpen(path);
    }
  };
  const upload = async (picked: FileList | null) => {
    if (!picked?.length) return;
    setError(null);
    try {
      const added = await Promise.all([...picked].map(readUpload));
      if (commit({ ...store.get().files, ...Object.fromEntries(added) })) {
        begin(null);
        onOpen(added[0][0]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const remove = () => {
    const next = { ...store.get().files };
    delete next[file];
    store.replace(next, `Deleted ${file}`);
  };

  return (
    <>
      <div className="ed-files">
        {compact ? (
          <Pick
            field
            label="File"
            value={file}
            options={list.map((f) => ({ value: f, label: f }))}
            onChange={onOpen}
          />
        ) : (
          <>
            <nav className="ed-tabs" aria-label="Files">
              {list.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-current={f === file || undefined}
                  onClick={() => onOpen(f)}
                >
                  {f}
                  {broken.has(f) && (
                    <span className="ed-dot" role="img" aria-label="has problems" />
                  )}
                </button>
              ))}
            </nav>
            <BarButton
              icon="plus"
              label="Add file"
              compact
              aria-expanded={mode === 'new'}
              onClick={() => begin(mode === 'new' ? null : 'new')}
            />
            {file && (
              <BarButton
                icon="more"
                label="Rename or delete file"
                compact
                aria-expanded={mode === 'rename'}
                onClick={() => begin(mode === 'rename' ? null : 'rename')}
              />
            )}
          </>
        )}
      </div>
      {mode && !compact && (
        <form
          className="ed-fileform"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          onKeyDown={(e) => e.key === 'Escape' && begin(null)}
        >
          <input
            // biome-ignore lint/a11y/noAutofocus: opened by the maker to type a name
            autoFocus
            aria-label={mode === 'new' ? 'New file name' : 'File name'}
            placeholder="style.css, rules.md, game.test.ts"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit">{mode === 'new' ? 'Add' : 'Rename'}</Button>
          {mode === 'new' ? (
            <>
              <Button kind="quiet" onClick={() => picker.current?.click()}>
                Upload…
              </Button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                aria-label="Upload files"
                accept={UPLOAD_EXT.join(',')}
                onChange={(e) => {
                  void upload(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          ) : (
            <Button
              kind="quiet"
              onClick={() => {
                begin(null);
                remove();
              }}
            >
              Delete
            </Button>
          )}
          <Button kind="quiet" onClick={() => begin(null)}>
            Cancel
          </Button>
          <Problem>{error}</Problem>
        </form>
      )}
    </>
  );
}
