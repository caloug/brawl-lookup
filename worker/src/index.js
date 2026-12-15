// Petit proxy Cloudflare Worker pour l'API Brawl Stars.
//
// Pourquoi un Worker et pas un appel direct depuis le site ?
// 1) La clé API Brawl Stars ne doit JAMAIS être visible dans le code du
//    site (n'importe qui pourrait l'utiliser / la faire bannir).
// 2) L'API officielle de Supercell n'autorise que les appels venant
//    d'une IP précise, enregistrée à l'avance. On passe donc par le
//    proxy public de RoyaleAPI (bsproxy.royaleapi.dev), qui a lui déjà
//    une IP autorisée par Supercell, quel que soit l'endroit d'où on
//    l'appelle (Cloudflare, chez soi, etc.).
//
// Routes exposées par ce Worker :
//   GET /player?tag=XXXXXXX       -> profil complet d'un joueur
//   GET /battlelog?tag=XXXXXXX    -> ses derniers combats
//   GET /club?tag=XXXXXXX         -> infos d'un club
//   GET /rankings?region=CH&type=players|clubs|brawlers[&brawler=ID] -> classement mondial/régional
//     (region = "global" ou un code pays ISO à 2 lettres, ex. "CH", "FR" ; "brawler" requis si type=brawlers)
//   GET /kings?region=CH&offset=0&limit=20 -> top 3 joueurs suisses (ou autre région) pour une page de brawlers
//     ("Swiss Brawler Kings" : qui domine chaque brawler, un par un, paginé pour rester sous la limite de
//     sous-requêtes d'un Worker Cloudflare)

const API = 'https://bsproxy.royaleapi.dev/v1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data, status = 200, maxAge = 20) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${maxAge}`, ...CORS },
  });
}

// Normalise un tag entré par un humain ("8jl8yc98", "#8JL8YC98", "# 8jl 8yc 98"...)
// vers le format attendu par l'API ("%238JL8YC98").
function normTag(raw) {
  const t = (raw || '').toUpperCase().replace(/[^0289PYLQGRJCUV]/g, '');
  // Brawl Stars tags only use these characters (base-32-ish alphabet, no O/I/0 confusion).
  return t;
}

async function callApi(path, key, cacheTtl = 20) {
  const res = await fetch(API + path, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    cf: { cacheTtl, cacheEverything: true },
  });
  const body = await res.text();
  let data;
  try { data = JSON.parse(body); } catch (_) { data = null; }
  return { ok: res.ok, status: res.status, data };
}

async function handlePlayer(tag, env) {
  if (!tag) return json({ error: 'Tag manquant. Essaie ?tag=8JL8YC98' }, 400);
  const { ok, status, data } = await callApi(`/players/%23${tag}`, env.BS_API_KEY);
  if (ok) return json(data);
  if (status === 404) return json({ error: `Aucun joueur trouvé avec le tag #${tag}.` }, 404);
  if (status === 403) return json({ error: 'Clé API invalide ou expirée côté serveur.' }, 502);
  return json({ error: `L'API Brawl Stars a répondu une erreur (${status}).` }, 502);
}

async function handleBattlelog(tag, env) {
  if (!tag) return json({ error: 'Tag manquant.' }, 400);
  const { ok, status, data } = await callApi(`/players/%23${tag}/battlelog`, env.BS_API_KEY);
  if (ok) return json(data);
  if (status === 404) return json({ error: `Aucun joueur trouvé avec le tag #${tag}.` }, 404);
  return json({ error: `L'API Brawl Stars a répondu une erreur (${status}).` }, 502);
}

async function handleClub(tag, env) {
  if (!tag) return json({ error: 'Tag manquant.' }, 400);
  const { ok, status, data } = await callApi(`/clubs/%23${tag}`, env.BS_API_KEY);
  if (ok) return json(data);
  if (status === 404) return json({ error: `Aucun club trouvé avec le tag #${tag}.` }, 404);
  return json({ error: `L'API Brawl Stars a répondu une erreur (${status}).` }, 502);
}

// "global" ou un code pays ISO à 2 lettres (l'API accepte ça directement comme segment d'URL).
function normRegion(raw) {
  const r = (raw || 'global').trim();
  if (/^global$/i.test(r)) return 'global';
  return /^[A-Za-z]{2}$/.test(r) ? r.toUpperCase() : null;
}

async function handleRankings(url, env) {
  const region = normRegion(url.searchParams.get('region'));
  const type = (url.searchParams.get('type') || 'players').toLowerCase();
  if (!region) return json({ error: 'Région invalide. Utilise "global" ou un code pays à 2 lettres (ex. CH, FR).' }, 400);
  let path;
  if (type === 'players') path = `/rankings/${region}/players`;
  else if (type === 'clubs') path = `/rankings/${region}/clubs`;
  else if (type === 'brawlers') {
    const brawler = (url.searchParams.get('brawler') || '').replace(/[^0-9]/g, '');
    if (!brawler) return json({ error: 'Il manque ?brawler=ID pour un classement par brawler.' }, 400);
    path = `/rankings/${region}/brawlers/${brawler}`;
  } else {
    return json({ error: 'type invalide. Utilise players, clubs ou brawlers.' }, 400);
  }
  const { ok, status, data } = await callApi(path + '?limit=200', env.BS_API_KEY);
  if (ok) return json(data);
  if (status === 404) return json({ error: 'Rien trouvé pour cette région (ou cette région n’existe pas côté Brawl Stars).' }, 404);
  return json({ error: `L'API Brawl Stars a répondu une erreur (${status}).` }, 502);
}

// "Swiss Brawler Kings" : pour chaque brawler (un par un, paginé), le top 3 réel du classement par pays
// (/rankings/{region}/brawlers/{id}), jamais les trophées globaux du joueur. Paginé par offset/limit pour
// rester largement sous la limite de sous-requêtes d'un Worker Cloudflare (gratuit : 50 par requête), et
// mis en cache côté edge (réponse + chaque appel à l'API Brawl Stars) pour éviter de marteler l'API.
async function handleKings(url, env) {
  const region = normRegion(url.searchParams.get('region')) || 'CH';
  if (!/^(global|[A-Z]{2})$/.test(region)) return json({ error: 'Région invalide. Utilise un code pays à 2 lettres (ex. CH).' }, 400);
  const offset = Math.max(0, parseInt(url.searchParams.get('offset'), 10) || 0);
  const limit = Math.min(30, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 20));

  // Le catalogue des brawlers change rarement : cache long (24h) côté edge.
  const cat = await callApi('/brawlers?limit=200', env.BS_API_KEY, 86400);
  if (!cat.ok) return json({ error: `Impossible de lire le catalogue des brawlers (${cat.status}).` }, 502);
  const all = (cat.data.items || []).map((b) => ({ id: b.id, name: b.name })).sort((a, z) => a.name.localeCompare(z.name));
  const total = all.length;
  const page = all.slice(offset, offset + limit);

  const brawlers = await Promise.all(page.map(async (b) => {
    const r = await callApi(`/rankings/${region}/brawlers/${b.id}?limit=10`, env.BS_API_KEY, 1800);
    if (!r.ok) return { id: b.id, name: b.name, empty: true, top: [] };
    const items = (r.data && r.data.items) || [];
    return {
      id: b.id,
      name: b.name,
      empty: items.length === 0,
      top: items.map((x) => ({
        tag: (x.tag || '').replace('#', ''),
        name: x.name,
        trophies: x.trophies, // trophées AVEC ce brawler précis, jamais les trophées globaux
        rank: x.rank,
        club: (x.club && x.club.name) || null,
        icon: (x.icon && x.icon.id) || null,
      })),
    };
  }));

  return json({ region, offset, limit, total, updatedAt: new Date().toISOString(), brawlers }, 200, 1800);
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (!env.BS_API_KEY) return json({ error: 'Le Worker n’est pas encore configuré (clé API manquante).' }, 500);

    const url = new URL(request.url);
    const tag = normTag(url.searchParams.get('tag'));

    try {
      if (url.pathname === '/player') return await handlePlayer(tag, env);
      if (url.pathname === '/battlelog') return await handleBattlelog(tag, env);
      if (url.pathname === '/club') return await handleClub(tag, env);
      if (url.pathname === '/rankings') return await handleRankings(url, env);
      if (url.pathname === '/kings') return await handleKings(url, env);
      return json({ error: 'Route inconnue. Utilise /player, /battlelog, /club (avec ?tag=), /rankings (avec ?region=&type=) ou /kings (avec ?region=&offset=&limit=)' }, 404);
    } catch (e) {
      return json({ error: 'Erreur serveur : ' + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};
