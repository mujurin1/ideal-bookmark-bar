// ドラッグ＆ドロップで受け渡すデータのテスト（`bun run test`）
import assert from 'node:assert/strict';
import { linkDragData, pickDroppedUrl } from '../src/lib/dndPure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

test('リンクが無ければ何も入れない（フォルダだけのドラッグ）', () => {
  assert.deepEqual(linkDragData([]), {});
});

test('1 件のリンク', () => {
  assert.deepEqual(linkDragData([{ url: 'https://a.example/', title: 'A' }]), {
    'text/uri-list': 'https://a.example/',
    'text/plain': 'https://a.example/',
    'text/html': '<a href="https://a.example/">A</a>',
  });
});

test('複数のリンク：uri-list は CRLF 区切り、html はエスケープし、名前が無ければ URL', () => {
  const d = linkDragData([
    { url: 'https://a.example/?q=1&r="2"', title: '<A> & B' },
    { url: 'https://b.example/', title: '' },
  ]);
  assert.equal(d['text/uri-list'], 'https://a.example/?q=1&r="2"\r\nhttps://b.example/');
  assert.equal(d['text/plain'], 'https://a.example/?q=1&r="2"\nhttps://b.example/');
  assert.equal(
    d['text/html'],
    '<a href="https://a.example/?q=1&amp;r=&quot;2&quot;">&lt;A&gt; &amp; B</a><br><a href="https://b.example/">https://b.example/</a>',
  );
});

test('ドロップされた URL：uri-list のコメント行を飛ばし、最初の URL', () => {
  assert.equal(pickDroppedUrl('# title\r\nhttps://a.example/\r\nhttps://b.example/', ''), 'https://a.example/');
});

test('uri-list が無ければ text/plain（1 語のときだけ）', () => {
  assert.equal(pickDroppedUrl('', '  https://a.example/ \n'), 'https://a.example/');
  assert.equal(pickDroppedUrl('', 'hello world'), null);
  assert.equal(pickDroppedUrl('', ''), null);
});

console.log(`\n${passed} tests passed`);
