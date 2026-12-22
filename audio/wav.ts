// WAV files with 16 bits per sample, and a .zip around one file without compression for pages that may not save a .wav.
export const toInt16 = (x: Float32Array) => { const y = new Int16Array(x.length); for (let i = 0; i < x.length; i++) y[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))); return y; };
/** blocks: one list of channels after the other, each block with the same number of channels. */
export function wav(blocks: Int16Array[][], fs: number): Uint8Array<ArrayBuffer> {
  const nc = blocks[0]?.length ?? 2, n = blocks.reduce((s, b) => s + b[0].length, 0), size = 2 * n * nc, out = new Uint8Array(44 + size), v = new DataView(out.buffer), text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, "RIFF"); v.setUint32(4, 36 + size, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true); v.setUint32(24, fs, true); v.setUint32(28, fs * 2 * nc, true); v.setUint16(32, 2 * nc, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, size, true);
  let at = 44; for (const b of blocks) for (let i = 0, m = b[0].length; i < m; i++) for (let c = 0; c < nc; c++, at += 2) v.setInt16(at, b[c][i], true); return out;
}
function crc32(x: Uint8Array) { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } let c = 0xffffffff; for (let i = 0; i < x.length; i++) c = t[(c ^ x[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zip(name: string, data: Uint8Array, when = new Date()): Uint8Array<ArrayBuffer> {
  const nm = new TextEncoder().encode(name), crc = crc32(data), n = data.length, k = nm.length, out = new Uint8Array(30 + k + n + 46 + k + 22), v = new DataView(out.buffer), time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1, date = Math.max(0, when.getFullYear() - 1980) << 9 | when.getMonth() + 1 << 5 | when.getDate();
  const common = (at: number) => { v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 4, 0, true); v.setUint16(at + 6, time, true); v.setUint16(at + 8, date, true); v.setUint32(at + 10, crc, true); v.setUint32(at + 14, n, true); v.setUint32(at + 18, n, true); v.setUint16(at + 22, k, true); };
  v.setUint32(0, 0x04034b50, true); common(4); out.set(nm, 30); out.set(data, 30 + k); const c = 30 + k + n; v.setUint32(c, 0x02014b50, true); v.setUint16(c + 4, 20, true); common(c + 6); out.set(nm, c + 46);
  const e = c + 46 + k; v.setUint32(e, 0x06054b50, true); v.setUint16(e + 8, 1, true); v.setUint16(e + 10, 1, true); v.setUint32(e + 12, 46 + k, true); v.setUint32(e + 16, c, true); return out;
}
