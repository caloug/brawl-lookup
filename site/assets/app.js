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

  function renderPlayer(p, battles) {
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
      ['Trophées', p.trophies], ['Record', p.highestTrophies],
      ['Victoires 3c3', p['3vs3Victories']],
      ['Power 11', allBrawlers.length ? `${p11.length} / ${allBrawlers.length}` : null],
    ];
    const sg = el('div', 'stat-grid');
    stats.forEach(([lbl, v]) => { const s = el('div', 'stat'); s.append(el('b', null, v == null ? '—' : (typeof v === 'string' ? v : F(v))), el('span', null, lbl)); sg.append(s); });
    card.append(sg);
    result.append(card);

    if (allBrawlers.length) {
      let showP11Only = false;
      const toolbar = el('div', 'brawler-tools');
      const secTitle = el('h2', 'sec', 'Brawlers');
      const toggle = el('button', 'tog on'); toggle.type = 'button'; toggle.textContent = `Tous (${allBrawlers.length})`;
      const toggle11 = el('button', 'tog'); toggle11.type = 'button'; toggle11.textContent = `Power 11 (${p11.length})`;
      toolbar.append(toggle, toggle11);
      result.append(secTitle, toolbar);

      const grid = el('div', 'brawlers');
      result.append(grid);

      const renderGrid = () => {
        grid.replaceChildren();
        const list = [...(showP11Only ? p11 : allBrawlers)].sort((a, b) => b.trophies - a.trophies);
        list.forEach((b) => {
          const row = el('div', 'brawler' + (b.power === 11 ? ' p11' : ''));
          row.append(img(BRAWLER(b.id), null));
          const txt = el('div');
          txt.append(el('div', 'bn', b.name), el('div', 'bt', F(b.trophies) + ' 🏆 · P' + (b.power ?? '?')));
          row.append(txt); grid.append(row);
        });
      };
      toggle.onclick = () => { showP11Only = false; toggle.classList.add('on'); toggle11.classList.remove('on'); renderGrid(); };
      toggle11.onclick = () => { showP11Only = true; toggle11.classList.add('on'); toggle.classList.remove('on'); renderGrid(); };
      renderGrid();
    }

    if (Array.isArray(battles) && battles.length) {
      result.append(el('h2', 'sec', 'Derniers combats'));
      const list = el('div', 'battles');
      battles.slice(0, 8).forEach((it) => list.append(renderBattle(it, p.tag)));
      result.append(list);
    }
  }

  function renderBattle(it, myTag) {
    const b = it.battle || {};
    const row = el('div', 'battle');
    let brawlerId = null, brawlerName = '?';
    const mine = (b.teams ? [].concat(...b.teams) : b.players || []).find((pl) => pl.tag && pl.tag.replace(/^#/, '') === myTag.replace(/^#/, ''));
    if (mine && mine.brawler) { brawlerId = mine.brawler.id; brawlerName = mine.brawler.name; }
    row.append(img(brawlerId ? BRAWLER(brawlerId) : ICON(28000000), null));
    const mid = el('div', 'bm');
    const modeLabel = b.mode ? b.mode.replace(/([a-z])([A-Z])/g, '$1 $2') : 'mode inconnu';
    mid.append(el('b', null, modeLabel.charAt(0).toUpperCase() + modeLabel.slice(1)));
    const when = it.battleTime ? new Date(Date.parse(it.battleTime.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6'))) : null;
    mid.append(el('span', null, brawlerName + (when ? ' · ' + when.toLocaleDateString('fr-CH') : '')));
    row.append(mid);
    let label = '—', cls = 'draw';
    if (b.result === 'victory') { label = 'Victoire'; cls = 'win'; }
    else if (b.result === 'defeat') { label = 'Défaite'; cls = 'loss'; }
    else if (b.rank) { label = '#' + b.rank; cls = b.rank <= 4 ? 'win' : b.rank <= 7 ? 'draw' : 'loss'; }
    else if (b.trophyChange != null) { label = (b.trophyChange >= 0 ? '+' : '') + b.trophyChange; cls = b.trophyChange >= 0 ? 'win' : 'loss'; }
    row.append(el('div', 'res ' + cls, label));
    return row;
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
      const [pr, br] = await Promise.all([
        fetch(`${WORKER_URL}/player?tag=${tag}`).then((r) => r.json()),
        fetch(`${WORKER_URL}/battlelog?tag=${tag}`).then((r) => r.json()).catch(() => null),
      ]);
      if (mySeq !== seq) return; // une recherche plus récente a été lancée entre-temps
      if (pr.error) { showMsg(pr.error, true); return; }
      renderPlayer(pr, br && br.items);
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
