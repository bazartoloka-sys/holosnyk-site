// channel_news.js — блок «Новини» на головній: останні публікації нашого каналу (28.11.2026).
//
// Worker бере 3 останні публікації каналу з публічного API веб-версії й вставляє готовий HTML у index.html,
// щоб текст був у сирій відповіді (GEO §2): пошуковики й ШІ-боти не виконують скрипти. Кеш 5 хвилин; якщо API
// мовчить, віддаємо збережену копію до доби, а далі статичний запасний текст зі сторінки. Головна не ламається.
// Дані публічні: ту саму стрічку читає будь-який відвідувач веб-версії. Усе, що йде в HTML, екрануємо;
// картинки лише з наших адрес /public/v1/media|cover/<uuid>.

export const CHANNEL_SLUG = 'mesendger';
export const API_ORIGIN = 'https://messenger.golosnik.com.ua';
/** Вікно «Дзвінки, чати» у вебі: там наш канал і відео, що грає. Окремої адреси каналу ще немає. */
export const CHANNEL_PAGE = `${API_ORIGIN}/dzvinky`;

const LIMIT = 3;
const FRESH_MS = 5 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 3000;
const EXCERPT_MAX = 220;
const TITLE_MAX = 120;
const CACHE_KEY = 'https://golosnik.com.ua/__cache/channel-news';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Звичайний текст з тіла публікації: без розмітки, посилань і зайвих пробілів. */
export function plain(s) {
  if (typeof s !== 'string') return '';
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Обрізка за словом; крапка-три крапки, якщо щось відрізано. */
export function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:!?—-]+$/, '')}…`;
}

/** «2026-11-28T01:00:00Z» → {iso: '2026-11-28', text: '28.11.2026'}; не схоже на дату — null. */
export function dateOf(v) {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T/.exec(v);
  return m ? { iso: `${m[1]}-${m[2]}-${m[3]}`, text: `${m[3]}.${m[2]}.${m[1]}` } : null;
}

const size = (n) => (Number.isInteger(n) && n > 0 && n <= 20000 ? n : null);

function mediaOf(att) {
  const a = Array.isArray(att) ? att[0] : null;
  if (a === null || typeof a !== 'object' || typeof a.id !== 'string' || !UUID_RE.test(a.id)) return null;
  if (a.kind !== 'photo' && a.kind !== 'video') return null;
  return {
    video: a.kind === 'video',
    src: `${API_ORIGIN}/public/v1/${a.kind === 'video' ? 'cover' : 'media'}/${a.id}`,
    width: size(a.width),
    height: size(a.height),
  };
}

function renderItem(p) {
  if (p === null || typeof p !== 'object') return null;
  const body = plain(p.body);
  const caption = plain(p.caption);
  const headline = plain(p.headline);
  const title = clip(headline !== '' ? headline : body, TITLE_MAX);
  if (title === '') return null;
  const text = headline !== '' ? clip(body !== '' ? body : caption, EXCERPT_MAX) : clip(body.slice(title.length).trim(), EXCERPT_MAX);
  const media = mediaOf(p.attachments);
  const date = dateOf(p.created_at);
  const parts = [`<li class="cnews__item"><a class="cnews__link" href="${CHANNEL_PAGE}">`];
  if (media !== null) {
    const dim = media.width !== null && media.height !== null ? ` width="${media.width}" height="${media.height}"` : '';
    const alt = media.video ? `Відео до публікації: ${title}` : `Фото до публікації: ${title}`;
    parts.push(`<span class="cnews__media"><img src="${media.src}" alt="${escapeHtml(alt)}"${dim} loading="lazy" decoding="async">`);
    if (media.video) parts.push('<span class="cnews__badge">▶ Відео</span>');
    parts.push('</span>');
  }
  if (date !== null) parts.push(`<time class="cnews__date" datetime="${date.iso}">${date.text}</time>`);
  parts.push(`<h3 class="cnews__title">${escapeHtml(title)}</h3>`);
  if (text !== '') parts.push(`<p class="cnews__text">${escapeHtml(text)}</p>`);
  parts.push('</a></li>');
  return parts.join('');
}

/** Відповідь API → рядок <li>…; null, якщо відповідь не тієї форми або публікацій нема. */
export function renderNews(json) {
  if (json === null || typeof json !== 'object' || !Array.isArray(json.posts)) return null;
  const items = [];
  for (const p of json.posts) {
    const html = renderItem(p);
    if (html !== null) items.push(html);
    if (items.length >= LIMIT) break;
  }
  return items.length > 0 ? items.join('') : null;
}

const START = '<!--channel-news:start-->';
const END = '<!--channel-news:end-->';

/** Підставляє <li> між мітками; немає міток чи нема що вставляти — сторінка без змін. */
export function fillNews(page, items) {
  if (items === null) return page;
  const re = new RegExp(`${START}[\\s\\S]*?${END}`);
  return re.test(page) ? page.replace(re, () => `${START}${items}${END}`) : page;
}

async function readCache(cache) {
  if (!cache) return null;
  try {
    const r = await cache.match(CACHE_KEY);
    if (!r) return null;
    const j = await r.json();
    return typeof j.at === 'number' && typeof j.html === 'string' ? j : null;
  } catch {
    return null;
  }
}

/** Свіжі <li> із кешу чи з API; збій API — копія до доби; інакше null. */
export async function loadNews({ fetchImpl, cache, now = Date.now, waitUntil = () => {} }) {
  const cached = await readCache(cache);
  if (cached !== null && now() - cached.at < FRESH_MS) return cached.html;
  let html = null;
  try {
    const res = await fetchImpl(`${API_ORIGIN}/public/v1/channels/${CHANNEL_SLUG}/posts?limit=${LIMIT}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok && /^application\/json/i.test(res.headers.get('content-type') ?? '')) html = renderNews(await res.json());
  } catch {
    html = null;
  }
  if (html !== null) {
    if (cache) {
      waitUntil(cache.put(CACHE_KEY, new Response(JSON.stringify({ at: now(), html }), {
        headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${STALE_MS / 1000}` },
      })));
    }
    return html;
  }
  return cached !== null && now() - cached.at < STALE_MS ? cached.html : null;
}
