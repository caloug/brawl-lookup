(() => {
  'use strict';

  // ⚠️ À remplir après avoir déployé le Worker (voir README.md) :
  // l'URL ressemble à "https://bs-lookup.TON-SOUS-DOMAINE.workers.dev"
  const WORKER_URL = window.BS_WORKER_URL || 'https://brawl-lookup.calebzth.workers.dev';

  const CDN = 'https://cdn.brawlify.com';
  const ICON = (id) => `${CDN}/profile-icons/regular/${id}.png`;
  const BRAWLER = (id) => `${CDN}/brawlers/borderless/${id}.png`;
  const RANK_ICON = (tier) => `${CDN}/ranked/regular/${tier}.png`;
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

  const REDUCE_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Anime un nombre de 0 vers sa valeur finale (respecte prefers-reduced-motion).
  function countUp(node, to, ms = 900) {
    if (REDUCE_MOTION || !to) { node.textContent = F(to); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      node.textContent = F(Math.round(to * eased));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function ring(count, total) {
    const box = el('div', 'ring-box');
    const pct = total ? count / total : 0;
    const r = 54, c = 2 * Math.PI * r;
    box.innerHTML = `<svg viewBox="0 0 128 128">
      <circle class="track" cx="64" cy="64" r="${r}"></circle>
      <circle class="bar" cx="64" cy="64" r="${r}" style="stroke-dasharray:${c}"></circle>
    </svg>`;
    const num = el('div', 'num');
    const big = el('b', null, '0');
    num.append(big, el('span', null, 'Power 11'));
    box.append(num);
    requestAnimationFrame(() => {
      const bar = box.querySelector('.bar');
      bar.style.strokeDasharray = `${c * pct} ${c}`;
    });
    countUp(big, count, 1000);
    return box;
  }

  // ---- Coût de boost ranked (Mythic I → Pro), selon la grille de tarifs fournie ----
  // Chaque entrée = prix pour passer du rang précédent à celui-ci.
  const RANK_STEPS = [
    { name: 'MYTHIC I', display: 'Mythic I', price: 0, tier: 'Mythic' },
    { name: 'MYTHIC II', display: 'Mythic II', price: 3, tier: 'Mythic' },
    { name: 'MYTHIC III', display: 'Mythic III', price: 4, tier: 'Mythic' },
    { name: 'LEGENDARY I', display: 'Legendary I', price: 5, tier: 'Legendary' },
    { name: 'LEGENDARY II', display: 'Legendary II', price: 10, tier: 'Legendary' },
    { name: 'LEGENDARY III', display: 'Legendary III', price: 13, tier: 'Legendary' },
    { name: 'MASTERS I', display: 'Masters I', price: 15, tier: 'Masters' },
    { name: 'MASTERS II', display: 'Masters II', price: 40, tier: 'Masters' },
    { name: 'MASTERS III', display: 'Masters III', price: 65, tier: 'Masters' },
    { name: 'PRO', display: 'Pro', price: 140, tier: 'Pro' },
  ];
  function rankIndex(name) {
    if (!name) return -1;
    return RANK_STEPS.findIndex((r) => r.name === String(name).toUpperCase().trim());
  }
  function boostCost(fromIdx, toIdx) {
    let total = 0;
    for (let i = fromIdx + 1; i <= toIdx; i++) total += RANK_STEPS[i].price;
    return total;
  }
  // Fond sombre partagé affiché derrière un menu de rang ouvert, pour bien le détacher
  // visuellement du contenu (brawlers, etc.) qui se trouve juste en dessous.
  let boostBackdrop = null;
  function getBoostBackdrop() {
    if (!boostBackdrop) {
      boostBackdrop = el('div', 'boost-backdrop');
      boostBackdrop.onclick = () => closeAllRankMenus();
      document.body.append(boostBackdrop);
    }
    return boostBackdrop;
  }
  function closeAllRankMenus() {
    document.querySelectorAll('.boost-menu.open').forEach((m) => {
      m.classList.remove('open');
      const f = m.closest('.boost-field'); if (f) f.classList.remove('open');
    });
    if (boostBackdrop) boostBackdrop.classList.remove('open');
  }

  // Un menu déroulant perso avec l'icône de rang à côté de chaque choix
  // (un <select> natif ne peut pas afficher d'image dans ses options).
  function rankField(initialIdx, onChange) {
    const field = el('div', 'boost-field');
    const ctrl = el('div', 'boost-sel');
    ctrl.tabIndex = 0;
    const icon = img(RANK_ICON(RANK_STEPS[initialIdx].tier), null);
    const label = el('span', 'boost-sel-label', RANK_STEPS[initialIdx].display);
    ctrl.append(icon, label, el('span', 'boost-sel-caret', '▾'));
    field.append(ctrl);

    const menu = el('div', 'boost-menu');
    const items = RANK_STEPS.map((r, i) => {
      const item = el('div', 'boost-menu-item' + (i === initialIdx ? ' sel' : ''));
      item.append(img(RANK_ICON(r.tier), null), el('span', null, r.display));
      item.onclick = () => {
        icon.src = RANK_ICON(r.tier);
        label.textContent = r.display;
        items.forEach((it, k) => it.classList.toggle('sel', k === i));
        closeAllRankMenus();
        onChange(i);
      };
      menu.append(item);
      return item;
    });
    field.append(menu);

    ctrl.onclick = (e) => {
      e.stopPropagation();
      const willOpen = !menu.classList.contains('open');
      closeAllRankMenus();
      if (willOpen) {
        menu.classList.add('open'); field.classList.add('open');
        getBoostBackdrop().classList.add('open');
        const sel = menu.querySelector('.boost-menu-item.sel');
        if (sel) sel.scrollIntoView({ block: 'center' });
      }
    };
    menu.addEventListener('click', (e) => e.stopPropagation());
    return field;
  }

  // Construit la section "coût du boost" : deux menus (départ / arrivée) librement modifiables,
  // pré-remplis avec le rang ranked actuel du joueur quand on le connaît.
  function renderBoostCost(p) {
    const currentName = p.rankedRankName || p.currentRankedRankName || p.rankedTierName;
    const detected = rankIndex(currentName);
    let fromIdx = detected >= 0 ? detected : 0;
    let toIdx = detected >= 0 && detected < rankIndex('MASTERS I') ? rankIndex('MASTERS I') : RANK_STEPS.length - 1;

    const box = el('div', 'boost');
    const pickers = el('div', 'boost-pickers');

    const head = el('div', 'boost-head');
    const priceEl = el('b', null, '0 €');
    head.append(el('span', null, detected >= 0 ? `Détecté : ${RANK_STEPS[detected].display}` : 'Choisis tes rangs'), priceEl);
    const bar = el('div', 'boost-bar');
    const fill = el('div', 'boost-fill'); fill.style.width = '0%';
    bar.append(fill);

    const update = () => {
      if (toIdx <= fromIdx) { priceEl.textContent = '—'; fill.style.width = '0%'; return; }
      priceEl.textContent = boostCost(fromIdx, toIdx) + ' €';
      fill.style.width = Math.round((fromIdx / toIdx) * 100) + '%';
    };

    const fromField = rankField(fromIdx, (i) => { fromIdx = i; update(); });
    const toField = rankField(toIdx, (i) => { toIdx = i; update(); });
    pickers.append(fromField, el('span', 'boost-arrow', '→'), toField);

    box.append(pickers, head, bar);
    requestAnimationFrame(update);
    return box;
  }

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

    const spot = el('div', 'spotlight');
    spot.append(ring(p11.length, allBrawlers.length));
    const side = el('div', 'side-stats');
    const trophyStat = el('div', 'side-stat'); trophyStat.append(el('b', null, '0'), el('span', null, 'Trophées'));
    const totalStat = el('div', 'side-stat'); totalStat.append(el('b', null, '0'), el('span', null, 'Brawlers débloqués'));
    side.append(trophyStat, totalStat);
    spot.append(side);
    card.append(spot);
    result.append(card);
    countUp(trophyStat.querySelector('b'), p.trophies, 900);
    countUp(totalStat.querySelector('b'), allBrawlers.length, 900);

    result.append(el('h2', 'sec', 'Coût de boost ranked'));
    result.append(renderBoostCost(p));

    if (p11.length) {
      result.append(el('h2', 'sec', `Ses brawlers Power 11`));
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
