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
      return json({ error: 'Route inconnue. Utilise /player, /battlelog ou /club avec ?tag=' }, 404);
    } catch (e) {
      return json({ error: 'Erreur serveur : ' + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};
