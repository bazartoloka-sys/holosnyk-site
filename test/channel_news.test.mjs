import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHANNEL_PAGE, clip, dateOf, escapeHtml, fillNews, loadNews, plain, renderNews } from '../channel_news.js';

const V = 'aaaaaaaa-bbbb-4ccc-8ddd-0000000000a1';
const P = 'bbbbbbbb-bbbb-4ccc-8ddd-0000000000b2';
const post = (over = {}) => ({
  id: '1', headline: 'Заголовок', body: 'Текст публікації.', caption: '', created_at: '2026-11-28T01:00:00Z',
  attachments: [], ...over,
});

test('escapeHtml, plain, clip, dateOf', () => {
  assert.equal(escapeHtml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(plain('**Жирний** [посилання](https://x.example) і https://evil.example/a  #тег\n\nрядок'), 'Жирний посилання і тег рядок');
  assert.equal(plain(null), '');
  assert.equal(clip('коротко', 20), 'коротко');
  const long = 'слово '.repeat(60).trim();
  const c = clip(long, 50);
  assert.ok(c.length <= 51 && c.endsWith('…') && !c.includes('  '));
  assert.deepEqual(dateOf('2026-11-28T01:00:00Z'), { iso: '2026-11-28', text: '28.11.2026' });
  assert.equal(dateOf('вчора'), null);
  assert.equal(dateOf(5), null);
});

test('renderNews: заголовок, уривок, дата, посилання на вікно каналу', () => {
  const html = renderNews({ posts: [post()] });
  assert.match(html, /<li class="cnews__item">/);
  assert.ok(html.includes(`href="${CHANNEL_PAGE}"`));
  assert.ok(html.includes('<time class="cnews__date" datetime="2026-11-28">28.11.2026</time>'));
  assert.ok(html.includes('<h3 class="cnews__title">Заголовок</h3>'));
  assert.ok(html.includes('<p class="cnews__text">Текст публікації.</p>'));
  assert.ok(!html.includes('<img'));
});

test('renderNews: не більше трьох; порожні й сміттєві пропускає; нічого — null', () => {
  const many = { posts: [post({ headline: 'А' }), null, 5, post({ headline: '', body: '' }), post({ headline: 'Б' }), post({ headline: 'В' }), post({ headline: 'Г' })] };
  const html = renderNews(many);
  assert.equal(html.split('cnews__item').length - 1, 3);
  assert.ok(html.includes('>А<') && html.includes('>Б<') && html.includes('>В<') && !html.includes('>Г<'));
  for (const bad of [null, {}, { posts: 'x' }, { posts: [] }, { posts: [post({ headline: '', body: '' })] }]) {
    assert.equal(renderNews(bad), null);
  }
});

test('renderNews: без заголовка заголовком стає початок тексту, уривок — решта', () => {
  const html = renderNews({ posts: [post({ headline: '', body: 'Перше речення без заголовка' })] });
  assert.ok(html.includes('<h3 class="cnews__title">Перше речення без заголовка</h3>'));
});

test('renderNews: фото й обкладинка відео лише з наших адрес, розміри в атрибутах, підпис «Відео»', () => {
  const photo = renderNews({ posts: [post({ attachments: [{ kind: 'photo', id: P, width: 900, height: 600 }] })] });
  assert.ok(photo.includes(`src="https://messenger.golosnik.com.ua/public/v1/media/${P}"`));
  assert.ok(photo.includes('width="900" height="600"'));
  assert.ok(photo.includes('alt="Фото до публікації: Заголовок"'));
  assert.ok(!photo.includes('cnews__badge'));
  const video = renderNews({ posts: [post({ attachments: [{ kind: 'video', id: V, width: 1280, height: 720 }] })] });
  assert.ok(video.includes(`src="https://messenger.golosnik.com.ua/public/v1/cover/${V}"`));
  assert.ok(video.includes('<span class="cnews__badge">▶ Відео</span>'));
  assert.ok(video.includes('alt="Відео до публікації: Заголовок"'));
  for (const att of [{ kind: 'photo', id: 'не-uuid' }, { kind: 'file', id: P }, { kind: 'photo', id: `${P}"><script>` }, null]) {
    assert.ok(!renderNews({ posts: [post({ attachments: [att] })] }).includes('<img'));
  }
  const noSize = renderNews({ posts: [post({ attachments: [{ kind: 'photo', id: P, width: -1, height: 'x' }] })] });
  assert.ok(noSize.includes('<img') && !noSize.includes('width='));
});

test('renderNews: розмітка в тексті екранується, посилань і тегів у виводі нема', () => {
  const html = renderNews({ posts: [post({ headline: '<script>alert(1)</script>', body: '<img src=x onerror=1> [x](javascript:alert(1)) https://evil.example/p' })] });
  assert.ok(!html.includes('<script') && !html.includes('<img') && !html.includes('onerror=1>'));
  assert.ok(!html.includes('evil.example') && !html.includes('javascript:'));
  assert.ok(html.includes('&lt;script'));
});

test('fillNews: замінює між мітками, без міток чи без нічого вставляти — без змін', () => {
  const page = 'a<!--channel-news:start--><li>запасний</li><!--channel-news:end-->b';
  assert.equal(fillNews(page, '<li>нове $& $1</li>'), 'a<!--channel-news:start--><li>нове $& $1</li><!--channel-news:end-->b');
  assert.equal(fillNews(page, null), page);
  assert.equal(fillNews('без міток', '<li>x</li>'), 'без міток');
});

test('index.html: мітки є, запасний текст і посилання на канал у самій сторінці, без Worker сторінка цілісна', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(html.split('<!--channel-news:start-->').length - 1, 1);
  assert.equal(html.split('<!--channel-news:end-->').length - 1, 1);
  assert.match(html, /<h3 id="newsTitle">Новини P2P-месенджера Голосник<\/h3>/);
  assert.ok(html.includes('href="https://messenger.golosnik.com.ua/dzvinky"'));
  assert.ok(html.includes('class="cnews__empty"'));
});

// ─── кеш і збої ───
function memCache() {
  const store = new Map();
  return {
    store,
    match: async (k) => { const v = store.get(k); return v ? v.clone() : undefined; },
    put: async (k, v) => { store.set(k, v); },
  };
}
const ok = (posts) => async () => new Response(JSON.stringify({ posts }), { status: 200, headers: { 'content-type': 'application/json' } });

test('loadNews: бере з API, кладе в кеш; наступний виклик у межах 5 хвилин без мережі', async () => {
  const cache = memCache();
  let calls = 0;
  const fetchImpl = async (...a) => { calls += 1; return ok([post()])(...a); };
  const waits = [];
  const t0 = 1_000_000;
  const a = await loadNews({ fetchImpl, cache, now: () => t0, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.match(a, /cnews__item/);
  const b = await loadNews({ fetchImpl, cache, now: () => t0 + 4 * 60_000 });
  assert.equal(b, a);
  assert.equal(calls, 1);
  await loadNews({ fetchImpl, cache, now: () => t0 + 6 * 60_000, waitUntil: () => {} });
  assert.equal(calls, 2);
});

test('loadNews: запит іде на канал mesendger з limit=3 без cookie', async () => {
  let seen;
  await loadNews({ fetchImpl: async (u, i) => { seen = { u, i }; return ok([post()])(); }, cache: null });
  assert.equal(seen.u, 'https://messenger.golosnik.com.ua/public/v1/channels/mesendger/posts?limit=3');
  assert.equal(seen.i.headers.accept, 'application/json');
  assert.equal(seen.i.credentials, undefined);
});

test('loadNews: збій API — стара копія до доби, далі null; дивна відповідь не кешується', async () => {
  const cache = memCache();
  const waits = [];
  const t0 = 5_000_000;
  await loadNews({ fetchImpl: ok([post()]), cache, now: () => t0, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  const down = async () => { throw new TypeError('network'); };
  assert.match(await loadNews({ fetchImpl: down, cache, now: () => t0 + 3_600_000 }), /cnews__item/);
  assert.equal(await loadNews({ fetchImpl: down, cache, now: () => t0 + 25 * 3_600_000 }), null);
  const empty = memCache();
  assert.equal(await loadNews({ fetchImpl: ok([]), cache: empty, waitUntil: () => assert.fail('порожнє не кешуємо') }), null);
  assert.equal(await loadNews({ fetchImpl: async () => new Response('x', { status: 502 }), cache: empty }), null);
  assert.equal(await loadNews({ fetchImpl: async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }), cache: empty }), null);
});
