// ZIPの必要なファイルだけを、HTTPの範囲指定で読む（flood.mjs 用）
import { inflateRawSync } from 'node:zlib';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, opt = {}, tries = 5) {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(url, opt);
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return r;
    } catch (e) {
      if (k >= tries) throw e;
      console.warn(`再試行 ${k}: ${e.message}`);
      await sleep(3000 * k);
    }
  }
}
const range = async (url, a, b) => Buffer.from(await (await get(url, { headers: { Range: `bytes=${a}-${b}` } })).arrayBuffer());

// ZIPの中央ディレクトリを読む（ZIP64対応）
async function listZip(url) {
  const len = Number((await get(url, { method: 'HEAD' })).headers.get('content-length'));
  const tail = await range(url, Math.max(0, len - 65557), len - 1);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('ZIPの終端が見つかりません');
  let n = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
  if (cdOff === 0xffffffff || n === 0xffff) {
    const z64 = Number(tail.readBigUInt64LE(e - 20 + 8));
    const z = await range(url, z64, z64 + 55);
    n = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOff = Number(z.readBigUInt64LE(48));
  }
  const cd = await range(url, cdOff, cdOff + cdSize - 1);
  const files = [];
  for (let p = 0; p < cd.length && cd.readUInt32LE(p) === 0x02014b50;) {
    const method = cd.readUInt16LE(p + 10);
    let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24);
    const fl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
    let off = cd.readUInt32LE(p + 42);
    const name = cd.subarray(p + 46, p + 46 + fl).toString('utf8');
    for (let q = p + 46 + fl, qe = q + el; q < qe;) {
      const id = cd.readUInt16LE(q), sz = cd.readUInt16LE(q + 2);
      if (id === 1) {
        let k = q + 4;
        if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(k)); k += 8; }
        if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(k)); k += 8; }
        if (off === 0xffffffff) { off = Number(cd.readBigUInt64LE(k)); k += 8; }
      }
      q += 4 + sz;
    }
    files.push({ name, method, csize, usize, off });
    p += 46 + fl + el + cl;
  }
  return files;
}

async function readEntry(url, f) {
  const lh = await range(url, f.off, f.off + 29);
  const start = f.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  const comp = await range(url, start, start + f.csize - 1);
  return (f.method === 8 ? inflateRawSync(comp) : comp).toString('utf8');
}

export { get, range, listZip, readEntry };
