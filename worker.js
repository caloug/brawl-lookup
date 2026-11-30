// Cloudflare Worker: tiny proxy that keeps your Brawl Stars API key secret and adds CORS.
// Secret needed: BS_KEY  (wrangler secret put BS_KEY)
// The key must be created at developer.brawlstars.com with allowed IP 45.79.218.79 (RoyaleAPI proxy).

const API = "https://bsproxy.royaleapi.dev/v1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    const url = new URL(request.url);
    const m = url.pathname.match(/^\/player\/([0-9A-Za-z]+)$/);
    if (!m) return new Response(JSON.stringify({ reason: "Use /player/<TAG>" }), { status: 404, headers: CORS });

    const tag = m[1].toUpperCase().replace(/O/g, "0");
    if (!/^[0289PYLQGRJCUV]{3,14}$/.test(tag))
      return new Response(JSON.stringify({ reason: "Invalid tag" }), { status: 400, headers: CORS });

    const res = await fetch(`${API}/players/%23${tag}`, {
      headers: { Authorization: `Bearer ${env.BS_KEY}` },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    return new Response(await res.text(), { status: res.status, headers: CORS });
  },
};
