import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';

const PAGE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const NEWS = { posts: [{ id: '1', headline: 'Свіжа новина', body: 'Текст.', created_at: '2026-11-28T01:00:00Z', attachments: [] }] };
const HEAD = { 'content-type': 'text/html; charset=utf-8', etag: '"abc"', 'cache-control': 'max-age=0, must-revalidate' };

const ctx = { waitUntil() {} };
function env({ web, status = 200, type = HEAD } = {}) {
  const seen = [];
  return {
    seen,
    ASSETS: { fetch: async (req) => { seen.push(req); return new Response(status === 304 ? null : PAGE, { status, headers: type }); } },
    WEB: web,
  };
}
const webOk = (calls) => ({ fetch: async (u) => { calls.push(String(u)); return new Response(JSON.stringify(NEWS), { status: 200, headers: { 'content-type': 'application/json' } }); } });
const home = (e, headers = {}, method = 'GET') => worker.fetch(new Request('https://golosnik.test/', { method, headers }), e, ctx);

test.beforeEach(() => { globalThis.caches = { default: { match: async () => undefined, put: async () => {} } }; });
test.after(() => { delete globalThis.caches; });

test('головна: публікації каналу вставлені в сирий HTML через службовий виклик веб-версії', async () => {
  const calls = [];
  const res = await home(env({ web: webOk(calls) }));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<h3 class="cnews__title">Свіжа новина</h3>'));
  assert.ok(!html.includes('class="cnews__empty"'), 'запасний текст замінено');
  assert.deepEqual(calls, ['https://messenger.golosnik.com.ua/public/v1/channels/mesendger/posts?limit=3']);
  assert.equal(res.headers.get('etag'), null);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
  assert.match(res.headers.get('content-type'), /text\/html/);
});

test('головна: умовні заголовки до статики не доходять, інакше стара сторінка з 304', async () => {
  const e = env({ web: webOk([]) });
  await home(e, { 'if-none-match': '"abc"', 'if-modified-since': 'Sat, 28 Nov 2026 00:00:00 GMT' });
  assert.equal(e.seen[0].headers.get('if-none-match'), null);
  assert.equal(e.seen[0].headers.get('if-modified-since'), null);
});

test('головна: канал недоступний — сторінка як є, із запасним текстом, статус 200', async () => {
  const web = { fetch: async () => { throw new TypeError('down'); } };
  const res = await home(env({ web }));
  assert.equal(res.status, 200);
  assert.equal(await res.text(), PAGE);
  assert.equal(res.headers.get('etag'), '"abc"');
});

test('головна: не 200 чи не HTML (304, 404, json) повертаємо без змін і без звернення до каналу', async () => {
  for (const [status, type] of [[304, HEAD], [404, HEAD], [200, { 'content-type': 'application/json' }]]) {
    const calls = [];
    const res = await home(env({ web: webOk(calls), status, type }));
    assert.equal(res.status, status);
    assert.deepEqual(calls, []);
  }
});

test('інші адреси й методи Worker не чіпає: POST / і /help.html ідуть у статику', async () => {
  const calls = [];
  const e = env({ web: webOk(calls) });
  const post = await worker.fetch(new Request('https://golosnik.test/', { method: 'POST' }), e, ctx);
  assert.equal(await post.text(), PAGE);
  const help = await worker.fetch(new Request('https://golosnik.test/help.html'), e, ctx);
  assert.equal(await help.text(), PAGE);
  assert.deepEqual(calls, []);
});

test('без службового зв’язку (WEB) Worker бере API через звичайний fetch', async () => {
  const realFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return new Response(JSON.stringify(NEWS), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    const html = await (await home(env())).text();
    assert.ok(html.includes('Свіжа новина'));
    assert.equal(urls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('налаштування: головну віддає Worker, зв’язок із веб-версією оголошено, модуль не публікується як статика', () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(cfg, /"run_worker_first":\s*\["\/"\]/);
  assert.match(cfg, /"binding":\s*"WEB",\s*"service":\s*"holosnyk-web"/);
  const ignore = readFileSync(new URL('../.assetsignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignore.includes('channel_news.js'));
  assert.ok(ignore.includes('worker.js'));
});
