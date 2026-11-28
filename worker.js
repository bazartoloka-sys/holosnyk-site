import { fillNews, loadNews } from "./channel_news.js";

const APK_PATH = "/download/holosnyk-android.apk";
const APK_KEY = "holosnyk-android.apk";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return handleHome(request, env, ctx);
    }

    if (url.pathname === "/api/contact" && request.method === "POST") {
      return handleContact(request, env);
    }

    if (url.pathname === APK_PATH && (request.method === "GET" || request.method === "HEAD")) {
      return handleApkDownload(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};

/**
 * Головна: статична сторінка з готовим блоком останніх публікацій каналу. Умовні запити (ETag) знімаємо,
 * бо відповідь міняється разом із каналом; якщо канал недоступний, віддаємо сторінку як є.
 */
async function handleHome(request, env, ctx) {
  const headers = new Headers(request.headers);
  headers.delete("if-none-match");
  headers.delete("if-modified-since");
  const res = await env.ASSETS.fetch(new Request(request, { headers }));
  if (res.status !== 200 || !/text\/html/i.test(res.headers.get("content-type") || "")) return res;
  const items = await loadNews({
    // Службовий зв'язок із Worker веб-версії, а не запит через інтернет: однакова зона не заважає.
    fetchImpl: env.WEB ? (u, i) => env.WEB.fetch(u, i) : fetch,
    cache: typeof caches === "undefined" ? null : caches.default,
    waitUntil: (p) => ctx && ctx.waitUntil(p),
  });
  if (items === null) return res;
  const page = await res.text();
  const out = new Headers(res.headers);
  out.delete("etag");
  out.delete("content-length");
  out.set("cache-control", "public, max-age=60");
  return new Response(fillNews(page, items), { status: 200, headers: out });
}

function plainText(message, status) {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

async function handleApkDownload(request, env) {
  if (!env.DOWNLOADS) {
    return plainText("Завантаження тимчасово недоступне.", 503);
  }
  const head = request.method === "HEAD";
  const obj = head ? await env.DOWNLOADS.head(APK_KEY) : await env.DOWNLOADS.get(APK_KEY);
  if (!obj) {
    return plainText("Файл не знайдено.", 404);
  }
  const headers = new Headers({
    "content-type": "application/vnd.android.package-archive",
    "content-disposition": 'attachment; filename="holosnyk-android.apk"',
    "content-length": String(obj.size),
    "cache-control": "public, max-age=300",
    "x-content-type-options": "nosniff",
  });
  if (obj.httpEtag) headers.set("etag", obj.httpEtag);
  return new Response(head ? null : obj.body, { status: 200, headers });
}

async function handleContact(request, env) {
  let data;
  try {
    data = await request.json();
  } catch (e) {
    return json({ ok: false, error: "bad_request" }, 400);
  }

  const name = (data.name || "").toString().trim().slice(0, 200);
  const contact = (data.contact || "").toString().trim().slice(0, 200);
  const message = (data.message || "").toString().trim().slice(0, 4000);
  const honeypot = (data.website || "").toString().trim();

  if (honeypot) {
    return json({ ok: true });
  }

  if (!name || !contact || !message) {
    return json({ ok: false, error: "missing_fields" }, 400);
  }

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return json({ ok: false, error: "not_configured" }, 500);
  }

  const text =
    "Нове звернення з сайту golosnik.com.ua\n\n" +
    "Ім'я: " + name + "\n" +
    "Контакт: " + contact + "\n\n" +
    message;

  const tgUrl = "https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage";
  const tgResp = await fetch(tgUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text: text,
    }),
  });

  if (!tgResp.ok) {
    return json({ ok: false, error: "telegram_failed" }, 502);
  }

  return json({ ok: true });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { "content-type": "application/json" },
  });
}
