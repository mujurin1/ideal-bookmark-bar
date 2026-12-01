// Doodle の応答のパースとキャッシュ判定のテスト（`bun run test`）
// fixtures/ddljson-doodle.txt は 2026-12-01 の実際の応答（base64 の data_uri だけ短く置き換えたもの）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { absoluteUrl, fitSize, isStale, localDate, parseDdl, sanitizeCache } from '../src/lib/doodlePure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf-8');

test('Doodle あり（実際の応答、接頭辞あり）', () => {
  const r = parseDdl(fixture('ddljson-doodle.txt'));
  assert.ok(r?.doodle);
  const d = r.doodle;
  assert.equal(d.image, 'https://www.google.com/logos/doodles/2026/seasonal-holidays-2026-6753651837111024-l.png');
  assert.equal(d.width, 500);
  assert.equal(d.height, 200);
  assert.equal(d.alt, '2026 年季節の祝日');
  assert.ok(d.href.startsWith('https://www.google.com/search?q=%E5%AD%A3%E7%AF%80'));
  assert.equal(d.animated, false);
  assert.equal(d.id, 458094361);
  assert.equal(d.darkImage, undefined); // ダーク用も同じ画像
});

test('Doodle 無し（実際の応答）', () => {
  assert.deepEqual(parseDdl(fixture('ddljson-empty.txt')), { doodle: null });
});

test('接頭辞なしでも読める / target_url を優先 / アニメーション GIF', () => {
  const body = JSON.stringify({
    ddljson: {
      alt_text: 'x',
      large_image: { url: '//www.google.com/logos/a.gif', width: 400, height: 160, is_animated_gif: true },
      dark_large_image: { url: '/logos/a-dark.gif' },
      target_url: '/search?q=target',
      search_url: '/search?q=search',
    },
  });
  const r = parseDdl(body);
  assert.deepEqual(r?.doodle, {
    image: 'https://www.google.com/logos/a.gif',
    darkImage: 'https://www.google.com/logos/a-dark.gif',
    width: 400,
    height: 160,
    alt: 'x',
    href: 'https://www.google.com/search?q=target',
    animated: true,
  });
});

test('リンク先が無ければ alt で検索', () => {
  const r = parseDdl(`)]}'\n${JSON.stringify({ ddljson: { alt_text: '祝日', large_image: { url: '/l.png' } } })}`);
  assert.equal(r?.doodle?.href, 'https://www.google.com/search?q=%E7%A5%9D%E6%97%A5');
  assert.equal(r?.doodle?.width, 500);
});

test('壊れた JSON・形式違い → null、画像が無い → Doodle 無し', () => {
  assert.equal(parseDdl(")]}'\n{broken"), null);
  assert.equal(parseDdl(''), null);
  assert.equal(parseDdl('[]'), null);
  assert.equal(parseDdl('{"other":1}'), null);
  assert.equal(parseDdl('{"ddljson":"x"}'), null);
  assert.deepEqual(parseDdl('{"ddljson":{"large_image":{"url":123}}}'), { doodle: null });
  assert.deepEqual(parseDdl('{"ddljson":{"large_image":{"url":"javascript:alert(1)"}}}'), { doodle: null });
});

test('absoluteUrl：相対 URL と危険な scheme', () => {
  assert.equal(absoluteUrl('//www.google.com/x.png'), 'https://www.google.com/x.png');
  assert.equal(absoluteUrl('/logos/x.png'), 'https://www.google.com/logos/x.png');
  assert.equal(absoluteUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(absoluteUrl('data:image/png;base64,AAAA'), null);
  assert.equal(absoluteUrl(undefined), null);
});

test('fitSize：500×200 に収める', () => {
  assert.deepEqual(fitSize(500, 200), { width: 500, height: 200 });
  assert.deepEqual(fitSize(1000, 200), { width: 500, height: 100 });
  assert.deepEqual(fitSize(300, 400), { width: 150, height: 200 });
  assert.deepEqual(fitSize(272, 92), { width: 272, height: 92 });
});

test('isStale：日付が変わった / 6 時間以上前 / キャッシュ無し', () => {
  const now = new Date(2026, 11, 1, 12, 0).getTime();
  const fresh = { date: localDate(now), fetchedAt: now - 60_000, doodle: null };
  assert.equal(isStale(fresh, now), false);
  assert.equal(isStale({ ...fresh, fetchedAt: now - 6 * 3600_000 }, now), true);
  assert.equal(isStale({ ...fresh, date: '2026-11-30' }, now), true);
  assert.equal(isStale(null, now), true);
});

test('sanitizeCache：保存値の検証', () => {
  const r = parseDdl(fixture('ddljson-doodle.txt'))!;
  const c = { date: '2026-12-01', fetchedAt: 1, doodle: r.doodle };
  assert.deepEqual(sanitizeCache(JSON.parse(JSON.stringify(c))), c);
  assert.deepEqual(sanitizeCache({ date: 'd', fetchedAt: 1, doodle: null }), { date: 'd', fetchedAt: 1, doodle: null });
  assert.equal(sanitizeCache({ date: 'd', fetchedAt: 1, doodle: { image: 'javascript:x', href: '/' } }), null);
  assert.equal(sanitizeCache('x'), null);
});

console.log(`\n${passed} tests passed`);
