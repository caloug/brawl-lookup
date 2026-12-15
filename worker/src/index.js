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

const API = 'https://bsproxy.royaleapi.dev/v1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=20', ...CORS },
  });
}

// Normalise un tag entré par un humain ("8jl8yc98", "#8JL8YC98", "# 8jl 8yc 98"...)
// vers le format attendu par l'API ("%238JL8YC98").
function normTag(raw) {
  const t = (raw || '').toUpperCase().replace(/[^0289PYLQGRJCUV]/g, '');
  // Brawl Stars tags only use these characters (base-32-ish alphabet, no O/I/0 confusion).
  return t;
}

async function callApi(path, key) {
  const res = await fetch(API + path, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    cf: { cacheTtl: 20, cacheEverything: true },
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
      return json({ error: 'Route inconnue. Utilise /player, /battlelog, /club (avec ?tag=) ou /rankings (avec ?region=&type=)' }, 404);
    } catch (e) {
      return json({ error: 'Erreur serveur : ' + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};
