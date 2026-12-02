// ストア提出用の zip を作る: ビルド → dist/ の中身（manifest.json がルート）を store/ideal-bookmark-bar-<version>.zip に固める
// 依存を増やさないよう、zip は node:zlib の deflateRawSync で自前で書く（Windows でもそのまま動く）
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const OUT_DIR = join(ROOT, 'store');

/** 入れないファイル（ソースマップ・OS の管理ファイルなど） */
const EXCLUDE = [/\.map$/i, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)desktop\.ini$/i, /(^|\/)\./];

if (!process.argv.includes('--skip-build')) {
  const r = spawnSync('bun', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')) as { version?: string };
if (!manifest.version) throw new Error('manifest.json に version がありません');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

const all = walk(DIST)
  .map((p) => relative(DIST, p).split(sep).join('/'))
  .sort();
const files = all.filter((f) => !EXCLUDE.some((re) => re.test(f)));
const skipped = all.filter((f) => !files.includes(f));

// ---- zip（PKZIP 2.0、deflate） ----
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const locals: Buffer[] = [];
const centrals: Buffer[] = [];
let offset = 0;
/** ストアは manifest の "key" を受け付けないので、zip の manifest.json からは外す（key は開発版の ID をストア版にそろえるためのもの） */
function fileData(name: string): Buffer {
  const raw = readFileSync(join(DIST, name));
  if (name !== 'manifest.json') return raw;
  const { key: _key, ...rest } = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
  return Buffer.from(JSON.stringify(rest, null, 2) + '\n', 'utf8');
}

for (const name of files) {
  const data = fileData(name);
  const deflated = deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const body = useDeflate ? deflated : data;
  const crc = crc32(data);
  const { time, date } = dosTime(statSync(join(DIST, name)).mtime);
  const nameBuf = Buffer.from(name, 'utf8');

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 の名前
  local.writeUInt16LE(useDeflate ? 8 : 0, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  locals.push(local, nameBuf, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4); // version made by
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(useDeflate ? 8 : 0, 10);
  central.writeUInt16LE(time, 12);
  central.writeUInt16LE(date, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  // extra / comment / disk / attrs は 0
  central.writeUInt32LE(offset, 42);
  centrals.push(central, nameBuf);

  offset += local.length + nameBuf.length + body.length;
}
const centralBuf = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(OUT_DIR, { recursive: true });
const out = join(OUT_DIR, `ideal-bookmark-bar-${manifest.version}.zip`);
const zip = Buffer.concat([...locals, centralBuf, end]);
writeFileSync(out, zip);

console.log(files.map((f) => `  ${f}`).join('\n'));
if (skipped.length) console.log(`除外: ${skipped.join(', ')}`);
console.log(`→ ${relative(ROOT, out)}（${files.length} ファイル、${(zip.length / 1024).toFixed(1)} KB）`);
