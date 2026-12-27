/* NetguY Market 3.0 – felület: árfolyam-időjárás. */
(() => {
  'use strict';
  const { loadAll, fxAt, back } = window.MarketData;

  /* ---------- Eszközök ---------- */
  const ORDER = ['USD', 'GBP', 'HUF', 'XAU', 'BTC', 'ETH', 'CRO']; // az euró külön, a fejlécben
  const HOME_NAME = { USD: 'Dollár', GBP: 'Font', HUF: '100 forint', XAU: 'Arany, 1 g', BTC: 'Bitcoin', ETH: 'Ether', CRO: 'Cronos' };
  /* Időjárás: a legutóbbi napi változás százalékából. */
  const ZONES = [
    { id: 'storm', title: 'Viharos, nagyot esik' },
    { id: 'rain', title: 'Esős, lefelé tart' },
    { id: 'cloud', title: 'Felhős, alig mozdul' },
    { id: 'part', title: 'Napos, kis felhővel' },
    { id: 'sun', title: 'Ragyogó napsütés' }
  ];
  const weather = p => !Number.isFinite(p) || Math.abs(p) < 0.1 ? 'cloud' : p >= 1 ? 'sun' : p > 0 ? 'part' : p <= -1 ? 'storm' : 'rain';
  const zoneTitle = id => ZONES.find(z => z.id === id).title;
  const money = cur => cur === 'RON' ? 'lej' : '$';
  const META = {
    EUR: { name: 'Euró', badge: '€', unit: 1, unitLabel: '1 EUR', dig: 4, group: 'fx', kind: 'fx' },
    USD: { name: 'Amerikai dollár', badge: '$', unit: 1, unitLabel: '1 USD', dig: 4, group: 'fx', kind: 'fx' },
    GBP: { name: 'Angol font', badge: '£', unit: 1, unitLabel: '1 GBP', dig: 4, group: 'fx', kind: 'fx' },
    HUF: { name: 'Magyar forint', badge: 'Ft', unit: 100, unitLabel: '100 HUF', dig: 4, group: 'fx', kind: 'fx' },
    XAU: { name: 'Arany', badge: 'Au', unit: 1, unitLabel: '1 gramm, 24 karát', dig: 2, group: 'XAU', kind: 'gold' },
    BTC: { name: 'Bitcoin', badge: '₿', unit: 1, unitLabel: '1 BTC', dig: 2, group: 'BTC', kind: 'crypto' },
    ETH: { name: 'Ethereum', badge: 'Ξ', unit: 1, unitLabel: '1 ETH', dig: 2, group: 'ETH', kind: 'crypto' },
    CRO: { name: 'Cronos', badge: 'CRO', unit: 1, unitLabel: '1 CRO, Crypto.com', dig: 5, group: 'CRO', kind: 'crypto' }
  };
  const NOTES = {
    fx: 'Hivatalos BNR referencia-árfolyam. Hétvégén és ünnepnapon nincs új jegyzés.',
    gold: 'A BNR hivatalos aranyára lej/grammban, munkanapokon frissül. Ha nem elérhető, a nemzetközi spot árat számoljuk át a BNR USD/RON árfolyamával.',
    crypto: 'Napi záróár (UTC); a mai érték az aktuális piaci ár (CoinGecko).'
  };
  const RANGES = [[7, '7N'], [30, '1H'], [90, '3H'], [180, '6H'], [365, '1É']];
  const STORE = 'netguy-market-v2';
  const PREFS = 'netguy-market-prefs';
  const STALE_MS = 10 * 60e3;

  /* ---------- Állapot ---------- */
  const prefs = Object.assign({ range: 30, cryptoCur: 'USD', from: 'EUR', to: 'RON', amount: '100' }, readJSON(PREFS));
  const state = {
    assets: {},
    groups: { fx: idle(), XAU: idle(), BTC: idle(), ETH: idle(), CRO: idle() },
    loading: false,
    lastRefresh: 0,
    route: undefined,
    homeScroll: 0,
    tableLimit: 20,
    errOpen: false
  };
  function idle() { return { status: 'idle', error: null }; }

  const $ = id => document.getElementById(id);
  function readJSON(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
  function writeJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* tele vagy tiltva */ } }
  const savePrefs = () => writeJSON(PREFS, prefs);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Formázás ---------- */
  const nfCache = new Map();
  const nf = (min, max = min) => {
    const k = min + ':' + max;
    if (!nfCache.has(k)) nfCache.set(k, new Intl.NumberFormat('hu-HU', { minimumFractionDigits: min, maximumFractionDigits: max }));
    return nfCache.get(k);
  };
  const fmt = (v, d) => Number.isFinite(v) ? nf(d).format(v) : '–';
  const signed = (v, d) => !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '±') + nf(d).format(Math.abs(v));
  const pct = v => !Number.isFinite(v) ? '–' : (v >= 0.005 ? '+' : v <= -0.005 ? '−' : '±') + nf(2).format(Math.abs(v)) + '%';
  const dir = v => !Number.isFinite(v) || Math.abs(v) < 1e-12 ? 'flat' : v > 0 ? 'up' : 'down';
  function smart(v) {
    if (!Number.isFinite(v)) return '–';
    const a = Math.abs(v);
    if (a >= 100) return nf(2).format(v);
    if (a >= 1) return nf(2, 4).format(v);
    if (a === 0) return '0';
    const d = Math.min(10, Math.max(4, 3 - Math.floor(Math.log10(a)) + 2));
    return nf(0, d).format(v);
  }
  const dateObj = iso => new Date(iso + 'T12:00:00Z');
  const fDate = (iso, o) => dateObj(iso).toLocaleDateString('hu-HU', Object.assign({ timeZone: 'UTC' }, o));
  const longDate = iso => fDate(iso, { year: 'numeric', month: 'long', day: 'numeric' });
  const shortDate = iso => fDate(iso, { month: 'short', day: 'numeric' });
  const dayName = iso => fDate(iso, { weekday: 'long' });
  const timeOf = t => new Date(t).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

  /* ---------- Adatnézetek ---------- */
  function view(sym) {
    const a = state.assets[sym];
    if (!a || !a.series || !a.series.length) return null;
    const m = META[sym];
    let s = a.series, cur = a.cur;
    if (m.unit !== 1) s = s.map(p => ({ d: p.d, v: p.v * m.unit }));
    if (m.kind === 'crypto' && prefs.cryptoCur === 'RON' && state.assets.USD) {
      const usd = state.assets.USD.series;
      s = s.map(p => { const fx = fxAt(usd, p.d); return fx ? { d: p.d, v: p.v * fx } : null; }).filter(Boolean);
      cur = 'RON';
      if (!s.length) return null;
    }
    const last = s[s.length - 1], prev = s[s.length - 2] || null;
    const delta = prev ? last.v - prev.v : NaN;
    return { s, cur, last, prev, delta, deltaPct: prev ? delta / prev.v * 100 : NaN, asset: a };
  }
  function sliceRange(s, days) {
    if (!s.length) return s;
    const from = back(s[s.length - 1].d, days);
    let i = s.findIndex(p => p.d >= from);
    if (i > 0) i -= 1; // a tartomány elejénél egy ponttal korábbról indulunk, hogy a változás pontos legyen
    return s.slice(Math.max(0, i));
  }
  function changeOver(s, days) {
    const r = sliceRange(s, days);
    if (r.length < 2) return NaN;
    return (r[r.length - 1].v - r[0].v) / r[0].v * 100;
  }
  /* 1 egység RON-ban, az átváltóhoz. */
  function ronPer(code) {
    if (code === 'RON') return 1;
    const a = state.assets[code];
    if (!a || !a.series.length) return NaN;
    const v = a.series[a.series.length - 1].v;
    if (a.cur === 'RON') return v;
    const usd = state.assets.USD;
    return usd && usd.series.length ? v * usd.series[usd.series.length - 1].v : NaN;
  }

  /* ---------- Gyorsítótár ---------- */
  function loadCache() {
    const c = readJSON(STORE);
    if (c && c.assets) {
      for (const [k, a] of Object.entries(c.assets)) if (a && Array.isArray(a.series) && a.series.length) state.assets[k] = a;
      state.lastRefresh = 0; // a mentett adatot mindig frissítjük indításkor
      state.cachedAt = c.savedAt || 0;
    }
  }
  const saveCache = () => writeJSON(STORE, { savedAt: Date.now(), assets: state.assets });

  /* ---------- Frissítés ---------- */
  async function refresh() {
    if (state.loading) return;
    state.loading = true;
    for (const g of Object.values(state.groups)) { g.status = 'loading'; g.error = null; }
    renderStatus();
    document.body.classList.add('is-loading');
    const usdFallback = state.assets.USD && state.assets.USD.series;
    await loadAll((key, val, err) => {
      const g = state.groups[key];
      if (val) {
        const now = Date.now();
        for (const [sym, a] of Object.entries(val)) state.assets[sym] = Object.assign({}, a, { fetchedAt: now });
        g.status = 'ok';
        saveCache();
      } else {
        g.status = 'error';
        g.error = (err && err.message) || 'ismeretlen hiba';
      }
      render(key);
    }, { usdFallback });
    state.loading = false;
    state.lastRefresh = Date.now();
    document.body.classList.remove('is-loading');
    if (state.route) renderStatus(); else render();
  }

  /* ---------- Fejléc állapot ---------- */
  const GROUP_NAMES = { fx: 'BNR-devizák', XAU: 'Arany', BTC: 'Bitcoin', ETH: 'Ethereum', CRO: 'Cronos' };
  function renderStatus() {
    const btn = $('status'), txt = $('statusText');
    const errs = Object.entries(state.groups).filter(([, g]) => g.status === 'error');
    let cls, text;
    if (state.loading) { cls = 'loading'; text = 'Frissítés…'; }
    else if (!navigator.onLine) { cls = 'warn'; text = 'Offline, mentett adat'; }
    else if (errs.length) { cls = 'warn'; text = `${errs.length} forrás nem elérhető`; }
    else if (state.lastRefresh) { cls = 'ok'; text = 'Frissítve ' + timeOf(state.lastRefresh); }
    else { cls = 'loading'; text = 'Betöltés…'; }
    btn.className = 'status ' + cls;
    txt.textContent = text;
    btn.setAttribute('aria-expanded', String(state.errOpen && errs.length > 0));
    $('refreshBtn').classList.toggle('spin', state.loading);
    const panel = $('errPanel');
    if (state.errOpen && errs.length) {
      panel.hidden = false;
      panel.innerHTML = '<ul>' + errs.map(([k, g]) =>
        `<li><b>${GROUP_NAMES[k]}:</b> ${esc(g.error)}${hasAny(k) ? ' – a legutóbb mentett adatot mutatjuk.' : ''}</li>`).join('') +
        '</ul><button class="btn" type="button" data-act="retry">Újrapróbálás</button>';
    } else panel.hidden = true;
  }
  const symsOfGroup = k => k === 'fx' ? ['EUR', 'USD', 'GBP', 'HUF'] : [k];
  const hasAny = k => symsOfGroup(k).some(s => state.assets[s]);

  /* ---------- Kezdőlap ---------- */
  function groupState(sym) { return state.groups[META[sym].group]; }

  /* Változás címkéje: plusz zöld, mínusz piros, a változatlan szürke. */
  const chg = p => `<span class="chg ${!Number.isFinite(p) || Math.abs(p) < 0.005 ? 'same' : p > 0 ? 'plus' : 'minus'}">${pct(p)}</span>`;
  const badgeHtml = sym => `<span class="badge b-${sym.toLowerCase()}" aria-hidden="true">${META[sym].badge}</span>`;

  function rowHtml(sym) {
    const v = view(sym), g = groupState(sym), name = HOME_NAME[sym];
    if (!v) {
      if (g.status === 'error') {
        return `<li><div class="row">${badgeHtml(sym)}<span class="row-name">${name}<small>${esc(g.error)}</small></span>` +
          `<button class="btn" type="button" data-act="retry">Újra</button></div></li>`;
      }
      return `<li><div class="row">${badgeHtml(sym)}<span class="row-name">${name}</span><span class="skel"></span></div></li>`;
    }
    const price = `${fmt(v.last.v, sym === 'CRO' ? 4 : META[sym].dig)} ${money(v.cur)}`;
    return `<li><a class="row" href="#${sym}">${badgeHtml(sym)}<span class="row-name">${name}</span>` +
      `<span class="row-val"><b>${price}</b><small>${g.status === 'error' ? 'mentett adat ' : ''}${chg(v.deltaPct)}</small></span></a></li>`;
  }

  /* Az euró ege: a jel a felhőn vagy a napon ül. */
  function sceneSvg(w) {
    const cloud = '<path class="puff" d="M150 150a44 44 0 0 1 82-24a56 56 0 0 1 104 22a40 40 0 0 1 14 78H170a39 39 0 0 1-20-76Z"/>';
    const far = '<path class="puff2" d="M-30 128a30 30 0 0 1 54-18a38 38 0 0 1 70 16a26 26 0 0 1 4 50H-30Z"/>';
    const sun = (x, y, r) => {
      let d = '';
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, c = Math.cos(a), k = Math.sin(a);
        d += `M${(x + (r + 9) * c).toFixed(1)} ${(y + (r + 9) * k).toFixed(1)}L${(x + (r + 20) * c).toFixed(1)} ${(y + (r + 20) * k).toFixed(1)}`;
      }
      return `<circle class="sun" cx="${x}" cy="${y}" r="${r}"/><path class="ray" d="${d}" stroke-width="7" stroke-linecap="round"/>`;
    };
    const art = {
      sun: sun(245, 166, 60),
      part: sun(158, 134, 34) + cloud,
      cloud: far + cloud,
      rain: far + cloud + '<path class="drop" d="M192 240l-7 18M226 240l-7 18M260 240l-7 18M294 240l-7 18M328 240l-7 18" stroke-width="6" stroke-linecap="round"/>',
      storm: far + cloud + '<path class="bolt" d="M262 220h26l-14 20h16l-36 34 10-26h-16Z"/>'
    }[w];
    return `<svg class="scene" viewBox="0 76 390 ${w === 'rain' || w === 'storm' ? 204 : 172}" aria-hidden="true">${art}<text x="${w === 'sun' ? 245 : 243}" y="${w === 'sun' ? 199 : 204}">€</text></svg>`;
  }
  function renderHero() {
    const host = $('hero'), v = view('EUR');
    if (!v) {
      host.innerHTML = sceneSvg('cloud') + (groupState('EUR').status === 'error'
        ? '<p class="hero-label">Az euró árfolyama most nem érhető el.</p>'
        : '<p class="hero-label">Euró</p><p class="hero-line"><span class="hero-num">–</span></p>');
      return;
    }
    const w = weather(v.deltaPct), t = zoneTitle(w);
    host.innerHTML = `<a class="hero-link" href="#EUR">${sceneSvg(w)}` +
      `<p class="hero-label">Euró: ${t[0].toLowerCase() + t.slice(1)}</p>` +
      `<p class="hero-line"><span class="hero-num">${fmt(v.last.v, 4)}</span><span class="hero-change">${chg(v.deltaPct)}</span></p></a>`;
  }

  const curButtons = () => ['USD', 'RON'].map(c =>
    `<button type="button" data-cur="${c}" aria-pressed="${prefs.cryptoCur === c}">${c === 'USD' ? 'dollár' : 'lej'}</button>`).join('');

  function renderHome() {
    renderHero();
    const by = {}, wait = [];
    for (const sym of ORDER) {
      const v = view(sym);
      if (!v) { wait.push(sym); continue; }
      const w = weather(v.deltaPct);
      (by[w] = by[w] || []).push(sym);
    }
    const zone = (id, title, syms) => `<section class="zone z-${id}" style="flex-grow:${syms.length}"><h2>${title}</h2><ul>${syms.map(rowHtml).join('')}</ul></section>`;
    $('lists').innerHTML = ZONES.filter(z => by[z.id]).map(z => zone(z.id, z.title, by[z.id])).join('') +
      (wait.length ? zone('wait', state.loading ? 'Most töltődik' : 'Most nem elérhető', wait) : '');
    $('curSeg').innerHTML = curButtons();
    renderConverter();
  }

  /* ---------- Átváltó ---------- */
  const CONV = [['RON', 'Román lej', 'lej'], ['EUR', 'Euró', 'euró'], ['USD', 'Amerikai dollár', 'dollár'], ['GBP', 'Angol font', 'font'], ['HUF', 'Magyar forint', 'forint'],
    ['XAU', 'Arany (gramm)', 'gramm arany'], ['BTC', 'Bitcoin', 'bitcoin'], ['ETH', 'Ethereum', 'ether'], ['CRO', 'Cronos', 'cronos']];
  const word = code => CONV.find(c => c[0] === code)[2];
  function initConverter() {
    const opts = CONV.map(([c, n]) => `<option value="${c}">${n}</option>`).join('');
    $('cFrom').innerHTML = opts; $('cTo').innerHTML = opts;
    $('cFrom').value = prefs.from; $('cTo').value = prefs.to; $('cAmt').value = prefs.amount;
    $('cAmt').addEventListener('input', () => { prefs.amount = $('cAmt').value; savePrefs(); renderConverter(); });
    $('cFrom').addEventListener('change', () => { prefs.from = $('cFrom').value; savePrefs(); renderConverter(); });
    $('cTo').addEventListener('change', () => { prefs.to = $('cTo').value; savePrefs(); renderConverter(); });
    /* Telefonon teljes képernyőn nyílik, felül a mezőkkel, hogy a billentyűzet ne takarja. */
    const toggleConv = open => {
      document.documentElement.classList.toggle('conv-open', open);
      $('convBody').hidden = !open;
      $('convBtn').textContent = open ? 'Kész' : 'Átváltás';
      $('convBtn').setAttribute('aria-expanded', String(open));
      if (open) { $('cAmt').focus({ preventScroll: true }); $('cAmt').select(); }
      else if (document.activeElement) document.activeElement.blur();
    };
    $('convBtn').addEventListener('click', () => toggleConv($('convBody').hidden));
    $('cAmt').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('convBody').hidden) toggleConv(false); });
    $('cSwap').addEventListener('click', () => {
      [prefs.from, prefs.to] = [prefs.to, prefs.from];
      $('cFrom').value = prefs.from; $('cTo').value = prefs.to; savePrefs(); renderConverter();
    });
  }
  function parseAmount(s) {
    const t = String(s).replace(/[\s ]/g, '').replace(',', '.');
    return t === '' ? NaN : Number(t);
  }
  function renderConverter() {
    const amt = parseAmount($('cAmt').value);
    const a = ronPer(prefs.from), b = ronPer(prefs.to);
    const out = $('cOut'), rate = $('cRate');
    $('cAmt').classList.toggle('invalid', $('cAmt').value.trim() !== '' && !Number.isFinite(amt));
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      out.textContent = '–'; rate.textContent = 'Az árfolyam még töltődik vagy nem elérhető.'; return;
    }
    const r = a / b;
    out.textContent = Number.isFinite(amt) ? `${nf(0, 8).format(amt)} ${word(prefs.from)} = ${smart(amt * r)} ${word(prefs.to)}` : 'Írj be egy összeget';
    rate.textContent = prefs.from === prefs.to ? '' : `1 ${word(prefs.from)} = ${smart(r)} ${word(prefs.to)}, 1 ${word(prefs.to)} = ${smart(1 / r)} ${word(prefs.from)}`;
  }

  /* ---------- Részletek ---------- */
  function renderDetail(sym) {
    const host = $('detail');
    const m = META[sym], v = view(sym), g = groupState(sym);
    const curToggle = m.kind === 'crypto'
      ? `<span class="seg" role="group" aria-label="Pénznem">${curButtons()}</span>` : '';
    const head = `<a class="back" href="#">← Árfolyamok</a>` +
      `<header class="d-head">${badgeHtml(sym)}<div class="d-title"><h1>${m.name}</h1><p>${m.unitLabel}</p></div>${curToggle}</header>`;

    if (!v) {
      host.innerHTML = head + (g.status === 'error'
        ? `<div class="card empty-card"><p>Ez az árfolyam most nem érhető el.</p><p class="muted">${esc(g.error)}</p><button class="btn" data-act="retry" type="button">Újrapróbálás</button></div>`
        : `<div class="card empty-card"><div class="loader" aria-label="Betöltés"></div></div>`);
      return;
    }
    const dg = m.dig;
    const range = prefs.range;
    const r = sliceRange(v.s, range);
    const first = r[0], last = r[r.length - 1];
    let lo = r[0], hi = r[0], sum = 0;
    for (const p of r) { if (p.v < lo.v) lo = p; if (p.v > hi.v) hi = p; sum += p.v; }
    const rChange = last.v - first.v, rPct = rChange / first.v * 100;
    const today = MarketData.todayRO();
    const asOf = v.asset.live && v.last.d === today ? 'Aktuális ár, ' + timeOf(v.asset.fetchedAt || Date.now()) : 'Jegyzés: ' + longDate(v.last.d) + ', ' + dayName(v.last.d);
    const quick = RANGES.map(([d, l]) => {
      const c = changeOver(v.s, d);
      return `<li><span>${l}</span><b class="${dir(c)}">${pct(c)}</b></li>`;
    }).join('');

    host.innerHTML = head +
      `<div class="d-top">
        <div class="d-price">
          <p class="d-weather">${zoneTitle(weather(v.deltaPct))}</p>
          <div class="d-num"><span class="num">${fmt(v.last.v, dg)}</span><span class="cur">${money(v.cur)}</span></div>
          <p class="d-change"><span class="chip">${signed(v.delta, dg)} ${money(v.cur)}</span>${chg(v.deltaPct)}
            <span class="muted">${v.prev ? 'előző: ' + shortDate(v.prev.d) : ''}</span></p>
          <p class="muted d-asof">${asOf}${g.status === 'error' ? ', <span class="tag">mentett adat</span>' : ''}</p>
        </div>
        <ul class="quick" aria-label="Változás időszakonként">${quick}</ul>
      </div>
      <div class="card chart-card">
        <div class="chart-head">
          <div class="seg" role="group" aria-label="Időszak">${RANGES.map(([d, l]) =>
            `<button type="button" data-range="${d}" aria-pressed="${d === range}">${l}</button>`).join('')}</div>
          <span class="chart-sum ${dir(rChange)}">${signed(rChange, dg)} (${pct(rPct)})</span>
        </div>
        <div class="chart" id="chart" role="img" aria-label="${m.name} árfolyama az elmúlt ${range} napban"></div>
        <dl class="stats">
          <div><dt>Nyitó</dt><dd class="num">${fmt(first.v, dg)}</dd><dd class="muted">${shortDate(first.d)}</dd></div>
          <div><dt>Minimum</dt><dd class="num">${fmt(lo.v, dg)}</dd><dd class="muted">${shortDate(lo.d)}</dd></div>
          <div><dt>Maximum</dt><dd class="num">${fmt(hi.v, dg)}</dd><dd class="muted">${shortDate(hi.d)}</dd></div>
          <div><dt>Átlag</dt><dd class="num">${fmt(sum / r.length, dg)}</dd><dd class="muted">${r.length} adatpont</dd></div>
        </dl>
      </div>
      <section class="card hist">
        <div class="hist-head"><h2>Napi adatok</h2><button class="btn" type="button" data-act="csv">CSV letöltés</button></div>
        <div id="histTable"></div>
      </section>
      <p class="note">${NOTES[m.kind]}<br>Forrás: ${esc(v.asset.source || '')}</p>`;

    drawChart($('chart'), r, dg, v.cur);
    renderTable(v, r, dg);
  }

  function renderTable(v, r, dg) {
    const idx = new Map(v.s.map((p, i) => [p.d, i]));
    const rows = r.slice().reverse();
    const shown = rows.slice(0, state.tableLimit);
    const body = shown.map(p => {
      const i = idx.get(p.d), prev = i > 0 ? v.s[i - 1] : null;
      const d = prev ? p.v - prev.v : NaN, dp = prev ? d / prev.v * 100 : NaN;
      return `<tr><td>${fDate(p.d, { year: 'numeric', month: 'short', day: 'numeric' })}<small>${dayName(p.d)}</small></td><td class="num">${fmt(p.v, dg)}</td>` +
        `<td class="num ${dir(d)}">${signed(d, dg)}<small>${pct(dp)}</small></td></tr>`;
    }).join('');
    const more = rows.length > shown.length
      ? `<button class="btn more" type="button" data-act="more">Továbbiak (${rows.length - shown.length})</button>` : '';
    $('histTable').innerHTML = `<table><thead><tr><th>Dátum</th><th>Árfolyam (${v.cur})</th><th>Változás</th></tr></thead><tbody>${body}</tbody></table>${more}`;
  }

  function downloadCSV(sym) {
    const v = view(sym); if (!v) return;
    const r = sliceRange(v.s, prefs.range);
    const dg = META[sym].dig;
    const lines = ['Dátum;Árfolyam (' + v.cur + ')'].concat(r.map(p => `${p.d};${p.v.toFixed(dg + 2).replace('.', ',')}`));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `netguy-${sym.toLowerCase()}-${v.cur.toLowerCase()}-${prefs.range}nap.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- Grafikon ---------- */
  let chartObserver = null;
  function drawChart(host, pts, dg, cur) {
    if (chartObserver) chartObserver.disconnect();
    const paint = () => paintChart(host, pts, dg, cur);
    paint();
    let w = host.clientWidth;
    chartObserver = new ResizeObserver(() => { if (host.isConnected && host.clientWidth !== w) { w = host.clientWidth; paint(); } });
    chartObserver.observe(host);
  }
  function paintChart(host, pts, dg, cur) {
    if (pts.length < 2) { host.innerHTML = '<p class="muted chart-empty">Ehhez az időszakhoz nincs elég adat.</p>'; return; }
    const W = Math.max(280, host.clientWidth), H = host.clientHeight || 280;
    const P = { l: 2, r: 62, t: 14, b: 26 };
    const xs = pts.map(p => dateObj(p.d).getTime());
    const x0 = xs[0], x1 = xs[xs.length - 1];
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { if (p.v < lo) lo = p.v; if (p.v > hi) hi = p.v; }
    if (hi === lo) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
    const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    const X = t => P.l + (t - x0) / (x1 - x0) * iw;
    const Y = v => P.t + (hi - v) / (hi - lo) * ih;
    const line = pts.map((p, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join('');
    const area = line + `L${X(x1).toFixed(1)} ${P.t + ih}L${X(x0).toFixed(1)} ${P.t + ih}Z`;
    const trend = dir(pts[pts.length - 1].v - pts[0].v);
    const tdg = (hi - lo) < 0.05 ? Math.max(dg, 4) : (hi - lo) > 500 ? 0 : dg;
    let grid = '';
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * (k + 0.5) / 5, y = Y(v).toFixed(1);
      grid += `<line x1="${P.l}" x2="${P.l + iw}" y1="${y}" y2="${y}" class="grid"/>` +
        `<text x="${W - 4}" y="${y}" class="axis" text-anchor="end" dominant-baseline="middle">${fmt(v, tdg)}</text>`;
    }
    const nx = W < 420 ? 3 : 5;
    let xl = '';
    for (let k = 0; k < nx; k++) {
      const i = Math.round(k / (nx - 1) * (pts.length - 1));
      const anchor = k === 0 ? 'start' : k === nx - 1 ? 'end' : 'middle';
      xl += `<text x="${X(xs[i]).toFixed(1)}" y="${H - 6}" class="axis" text-anchor="${anchor}">${shortDate(pts[i].d)}</text>`;
    }
    const lastX = X(x1), lastY = Y(pts[pts.length - 1].v);
    host.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="t-${trend}" aria-hidden="true">
        <defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" class="g0"/><stop offset="1" class="g1"/></linearGradient></defs>
        ${grid}${xl}
        <path d="${area}" fill="url(#cg)"/>
        <path d="${line}" class="line" fill="none"/>
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="3.5" class="end"/>
        <g class="cross" visibility="hidden"><line class="cx" y1="${P.t}" y2="${P.t + ih}"/><circle class="cdot" r="5"/></g>
      </svg><div class="tip" hidden></div>`;
    const svg = host.querySelector('svg'), cross = svg.querySelector('.cross'), cx = svg.querySelector('.cx'),
      cdot = svg.querySelector('.cdot'), tip = host.querySelector('.tip');
    const show = clientX => {
      const rect = svg.getBoundingClientRect();
      const mx = (clientX - rect.left) * (W / rect.width);
      const t = x0 + (mx - P.l) / iw * (x1 - x0);
      let lo2 = 0, hi2 = xs.length - 1;
      while (hi2 - lo2 > 1) { const mid = (lo2 + hi2) >> 1; if (xs[mid] < t) lo2 = mid; else hi2 = mid; }
      const i = Math.abs(xs[lo2] - t) <= Math.abs(xs[hi2] - t) ? lo2 : hi2;
      const px = X(xs[i]), py = Y(pts[i].v);
      cross.setAttribute('visibility', 'visible');
      cx.setAttribute('x1', px); cx.setAttribute('x2', px);
      cdot.setAttribute('cx', px); cdot.setAttribute('cy', py);
      const ch = (pts[i].v - pts[0].v) / pts[0].v * 100;
      tip.hidden = false;
      tip.innerHTML = `<span>${longDate(pts[i].d)}</span><b class="num">${fmt(pts[i].v, dg)} ${cur}</b><em class="${dir(ch)}">${pct(ch)} az időszak elejéhez</em>`;
      const scale = rect.width / W;
      const tw = tip.offsetWidth;
      let left = px * scale + 12;
      if (left + tw > rect.width - 4) left = px * scale - tw - 12;
      tip.style.left = Math.max(4, left) + 'px';
      tip.style.top = Math.max(4, Math.min(py * scale - 30, rect.height - tip.offsetHeight - 30)) + 'px';
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    host.onpointermove = e => show(e.clientX);
    host.onpointerdown = e => show(e.clientX);
    host.onpointerleave = hide;
  }

  /* ---------- Útvonal és renderelés ---------- */
  function currentSym() {
    const h = decodeURIComponent(location.hash.slice(1)).toUpperCase();
    return META[h] ? h : null;
  }
  function route() {
    const sym = currentSym();
    const was = state.route;
    if (was === null && sym) state.homeScroll = window.scrollY;
    if (sym !== was) state.tableLimit = 20;
    state.route = sym;
    $('home').hidden = !!sym;
    $('detail').hidden = !sym;
    document.title = sym ? `${META[sym].name} – NetguY Market` : 'NetguY Market – Árfolyamok';
    render();
    if (sym && sym !== was) window.scrollTo(0, 0);
    else if (!sym && was) requestAnimationFrame(() => window.scrollTo(0, state.homeScroll));
  }
  function render(changedGroup) {
    renderStatus();
    const sym = state.route;
    const sky = view(sym || 'EUR');
    document.body.dataset.w = weather(sky ? sky.deltaPct : NaN);
    document.body.dataset.view = sym ? 'detail' : 'home';
    $('today').textContent = new Date().toLocaleDateString('hu-HU', { timeZone: 'Europe/Bucharest', month: 'long', day: 'numeric', weekday: 'long' });
    applyThemeColor();
    if (!sym) { renderHome(); return; }
    // részletnézetben csak akkor rajzolunk újra, ha az aktuális eszközt érinti a frissítés
    const g = META[sym].group;
    if (!changedGroup || changedGroup === g || (changedGroup === 'fx' && META[sym].kind !== 'fx' && prefs.cryptoCur === 'RON') ||
      (changedGroup === 'fx' && sym === 'XAU')) {
      renderDetail(sym);
    }
  }

  /* ---------- Téma ---------- */
  function applyThemeColor() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && bg) meta.setAttribute('content', bg);
  }
  function toggleTheme() {
    const root = document.documentElement;
    const isDark = root.dataset.theme === 'dark';
    root.dataset.theme = isDark ? 'light' : 'dark';
    try { localStorage.setItem('ngm-theme-3', root.dataset.theme); } catch (e) {}
    applyThemeColor();
    if (state.route) renderDetail(state.route);
  }

  /* ---------- Események ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-range],[data-cur]');
    if (!t) return;
    if (t.dataset.range) { prefs.range = Number(t.dataset.range); state.tableLimit = 20; savePrefs(); renderDetail(state.route); }
    else if (t.dataset.cur) { prefs.cryptoCur = t.dataset.cur; savePrefs(); render(); }
    else if (t.dataset.act === 'retry') { state.errOpen = false; refresh(); }
    else if (t.dataset.act === 'more') { state.tableLimit += 30; const v = view(state.route); const dg = META[state.route].dig; renderTable(v, sliceRange(v.s, prefs.range), dg); }
    else if (t.dataset.act === 'csv') downloadCSV(state.route);
  });
  $('refreshBtn').addEventListener('click', () => refresh());
  $('themeBtn').addEventListener('click', toggleTheme);
  $('status').addEventListener('click', () => { state.errOpen = !state.errOpen; renderStatus(); });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape' && state.route) location.hash = '';
    else if (e.key === 'r' || e.key === 'R') refresh();
  });
  const maybeRefresh = () => { if (!document.hidden && navigator.onLine && Date.now() - state.lastRefresh > STALE_MS) refresh(); };
  document.addEventListener('visibilitychange', maybeRefresh);
  window.addEventListener('online', () => { renderStatus(); refresh(); });
  window.addEventListener('offline', renderStatus);
  setInterval(maybeRefresh, 60e3);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyThemeColor(); if (state.route) renderDetail(state.route); });

  /* ---------- Telepítés alkalmazásként ---------- */
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvt = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    installEvt = null;
    $('installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  /* ---------- Indítás ---------- */
  loadCache();
  initConverter();
  route();
  applyThemeColor();
  refresh();
})();
