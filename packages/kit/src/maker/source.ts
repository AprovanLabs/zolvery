import { CompileError, type GameSource } from '../compile';
import { isTextFile, type SourceFiles, sourceProblem } from '../platform/editor';

export function encodeSource(files: GameSource): SourceFiles {
  const out: SourceFiles = {};
  for (const path of Object.keys(files).sort()) {
    const f = files[path];
    out[path] = isTextFile(path)
      ? String(f)
      : { base64: Buffer.from(f as Uint8Array).toString('base64') };
  }
  return out;
}

/** Validates files from the wire and decodes them. */
export function decodeSource(files: unknown): GameSource {
  const bad = sourceProblem(files);
  if (bad) throw new CompileError([{ message: bad }]);
  const out: GameSource = {};
  for (const [path, f] of Object.entries(files as SourceFiles)) {
    out[path] = typeof f === 'string' ? f : new Uint8Array(Buffer.from(f.base64, 'base64'));
  }
  return out;
}
