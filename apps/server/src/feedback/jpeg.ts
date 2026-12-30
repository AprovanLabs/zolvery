/** The size a JPEG declares, or null when `data` isn't a whole JPEG. Nothing is decoded. */
export function jpegSize(data: Buffer): { width: number; height: number } | null {
  const n = data.length;
  if (n < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[n - 2] !== 0xff || data[n - 1] !== 0xd9)
    return null;
  let at = 2;
  while (at + 9 < n && data[at] === 0xff) {
    const marker = data[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = data.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > n) return null;
    // Start of frame, baseline or progressive.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = data.readUInt16BE(at + 5);
      const width = data.readUInt16BE(at + 7);
      return width && height ? { width, height } : null;
    }
    if (marker === 0xda) return null;
    at += 2 + length;
  }
  return null;
}
