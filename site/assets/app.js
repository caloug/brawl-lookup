(() => {
  'use strict';

  // ⚠️ À remplir après avoir déployé le Worker (voir README.md) :
  // l'URL ressemble à "https://bs-lookup.TON-SOUS-DOMAINE.workers.dev"
  const WORKER_URL = window.BS_WORKER_URL || 'https://brawl-lookup.calebzth.workers.dev';

  const CDN = 'https://cdn.brawlify.com';
  const ICON = (id) => `${CDN}/profile-icons/regular/${id}.png`;
  const BRAWLER = (id) => `${CDN}/brawlers/borderless/${id}.png`;
  const F = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-CH'));

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };

  const form = $('searchForm'), input = $('tagInput'), btn = $('searchBtn'), result = $('result'), recentHost = $('recent');

  const normTag = (raw) => (raw || '').toUpperCase().replace(/[^0289PYLQGRJCUV]/g, '');

  // ---- Recherches récentes (juste dans ce navigateur) ----
  const RECENT_KEY = 'bslookup-recent';
  const getRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (_) { return []; } };
  const pushRecent = (tag, name) => {
    try {
      let list = getRecent().filter((r) => r.tag !== tag);
      list.unshift({ tag, name: name || tag });
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (_) {}
    renderRecent();
  };
  const renderRecent = () => {
    const list = getRecent();
    recentHost.replaceChildren();
    recentHost.hidden = !list.length;
    list.forEach((r) => {
      const b = el('button', null, r.name); b.type = 'button';
      b.onclick = () => { input.value = '#' + r.tag; doSearch(r.tag); };
      recentHost.append(b);
    });
  };

  // ---- Rendu des états ----
  const showMsg = (text, isErr) => { result.replaceChildren(); const p = el('p', 'msg' + (isErr ? ' err' : ''), text); result.append(p); };
  const showLoading = () => { result.replaceChildren(); const w = el('div', 'msg'); w.append(el('div', 'spin'), el('div', null, 'Recherche en cours…')); result.append(w); };

  function renderPlayer(p) {
    result.replaceChildren();
    const card = el('div', 'card');

    const pc = el('div', 'pcard');
    pc.append(img(ICON(p.icon && p.icon.id), 'ic'));
    const info = el('div');
    info.append(el('div', 'nm', p.name));
    info.append(el('div', 'tag', '#' + p.tag.replace(/^#/, '') + ' · Niveau ' + (p.expLevel ?? '—')));
    if (p.club && p.club.name) { const c = el('div', 'club'); c.append('Club : ', el('b', null, p.club.name)); info.append(c); }
    pc.append(info);
    card.append(pc);

    const allBrawlers = Array.isArray(p.brawlers) ? p.brawlers : [];
    const p11 = allBrawlers.filter((b) => b.power === 11);
    const stats = [
      ['Trophées', p.trophies],
      ['Power 11', allBrawlers.length ? `${p11.length} / ${allBrawlers.length}` : null],
    ];
    const sg = el('div', 'stat-grid two');
    stats.forEach(([lbl, v]) => { const s = el('div', 'stat'); s.append(el('b', null, v == null ? '—' : (typeof v === 'string' ? v : F(v))), el('span', null, lbl)); sg.append(s); });
    card.append(sg);
    result.append(card);

    if (p11.length) {
      result.append(el('h2', 'sec', `Brawlers Power 11 (${p11.length})`));
      const grid = el('div', 'brawlers');
      [...p11].sort((a, b) => b.trophies - a.trophies).forEach((b) => {
        const row = el('div', 'brawler p11');
        row.append(img(BRAWLER(b.id), null));
        const txt = el('div');
        txt.append(el('div', 'bn', b.name), el('div', 'bt', F(b.trophies) + ' 🏆'));
        row.append(txt); grid.append(row);
      });
      result.append(grid);
    } else if (allBrawlers.length) {
      result.append(el('p', 'msg', 'Aucun brawler Power 11 pour le moment.'));
    }
  }

  function img(src, cls) { const i = document.createElement('img'); if (cls) i.className = cls; i.loading = 'lazy'; i.alt = ''; i.src = src; i.onerror = () => { i.style.visibility = 'hidden'; }; return i; }

  // ---- Recherche ----
  let seq = 0;
  async function doSearch(rawTag) {
    const tag = normTag(rawTag);
    if (!tag || tag.length < 3) { showMsg('Entre un tag valide, par exemple #8JL8YC98.', true); return; }
    const mySeq = ++seq;
    btn.disabled = true; showLoading();
    try {
      const pr = await fetch(`${WORKER_URL}/player?tag=${tag}`).then((r) => r.json());
      if (mySeq !== seq) return; // une recherche plus récente a été lancée entre-temps
      if (pr.error) { showMsg(pr.error, true); return; }
      renderPlayer(pr);
      pushRecent(tag, pr.name);
      const url = new URL(location.href); url.searchParams.set('tag', tag); history.replaceState(null, '', url);
    } catch (e) {
      if (mySeq !== seq) return;
      showMsg("Impossible de contacter le serveur. Réessaie dans un instant.", true);
    } finally {
      if (mySeq === seq) btn.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); doSearch(input.value); });

  renderRecent();
  const initial = new URLSearchParams(location.search).get('tag');
  if (initial) { input.value = '#' + normTag(initial); doSearch(initial); }
})();
