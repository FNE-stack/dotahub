// ═══════════════════════════════════════════════════════════════════════════
// Dota 2 Hub: the pages (live, schedule, results, teams, tournaments, transfers, news).
//
// Schedule (with live matches and stream links), results, tournaments,
// transfers and Valve's official news, from data/dota/dota.json
// (scripts/fetch_dota.py: Liquipedia + Steam, every 30 min). Teams you follow
// (★) are kept per device in localStorage and can filter every list; the
// schedule exports to a calendar (.ics). app.js is one closure, so it hands
// its helpers in: window.DotaInit(app) returns view(tab) and bind().
// ═══════════════════════════════════════════════════════════════════════════
window.DotaInit = function (app) {
'use strict';
const { U, esc, card, pageHead, render, toast } = app;
const $ = id => document.getElementById(id);
const TZ = 'Europe/Berlin';
const FAV_KEY = 'lf.dotaFav', UI_KEY = 'lf.dotaUi';
const ui = Object.assign({ tab: 'plan', tier: '12', team: '', tour: '', favOnly: false },
  (() => { try { return JSON.parse(localStorage.getItem(UI_KEY)) || {}; } catch (e) { return {}; } })());
let favs = new Set((() => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch (e) { return []; } })());
let DATA = null, loading = false, loadedAt = 0;

function save() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, tier: ui.tier, favOnly: ui.favOnly }));
    localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  } catch (e) {}
}
async function load(force) {
  if ((DATA && !force) || loading) return;
  if (force) loadedAt = Date.now();
  loading = true;
  const d = await U.getJson('data/dota.json', true);
  loading = false;
  DATA = d || { matches: [], tournaments: {}, transfers: [], news: [], missing: true };
  loadedAt = Date.now();
  normalize();
  render();
}

// The data is a snapshot from the last run (every 30 min), so "live" and
// "upcoming" are re-judged from the start time: a match that started is live
// for about 75 min per game, after that it waits for its result ("pending").
function normalize() {
  const now = Date.now() / 1000;
  for (const m of DATA.matches || []) {
    if (m.state === 'done') continue;
    if (m.ts > now) m.state = 'upcoming';
    else if (now - m.ts < (m.bo || 3) * 75 * 60) m.state = 'live';
    else m.state = 'pending';
  }
}

// ── helpers ──────────────────────────────────────────────────────────────
const dayKey = ts => new Date(ts * 1000).toLocaleDateString('de-DE', { timeZone: TZ });
const dayHead = ts => new Date(ts * 1000).toLocaleDateString('de-DE', { timeZone: TZ, weekday: 'long', day: '2-digit', month: 'long' });
const hm = ts => new Date(ts * 1000).toLocaleTimeString('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dmy = iso => { if (!iso) return '?'; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y.slice(2)}`; };
const usd = n => n ? '$' + n.toLocaleString('de-DE') : '';
const lpLink = page => 'https://liquipedia.net/dota2/' + encodeURI(page.replace(/ /g, '_'));
// a logo that fails to load (some old Steam uploads) turns into the initials
const initials = (t, size) => `<span style="width:${size}px;height:${size}px;flex:none;display:inline-grid;place-items:center;border-radius:6px;background:var(--line-2);font-size:${Math.round(size * .42)}px;color:var(--muted)">${esc(((t && (t.short || t.name)) || '?').slice(0, 2))}</span>`;
const tlogo = (t, size) => t && t.logo
  ? `<img src="${esc(t.logo)}" alt="" loading="lazy" style="width:${size}px;height:${size}px;object-fit:contain;flex:none" onerror="this.outerHTML=this.dataset.fb" data-fb="${esc(initials(t, size))}">`
  : `<span style="width:${size}px;height:${size}px;flex:none;display:inline-grid;place-items:center;border-radius:6px;background:var(--line-2);font-size:${Math.round(size * .42)}px;color:var(--muted)">${esc(((t && (t.short || t.name)) || '?').slice(0, 2))}</span>`;
const real = n => n && n !== 'TBD';
const isFav = n => favs.has(n);
const TIER_LABEL = { 1: 'Tier 1', 2: 'Tier 2', 3: 'Tier 3', 4: 'Tier 4', 5: 'Tier 5' };
const tierPill = t => t ? `<span class="pill ${t === 1 ? 'gold' : t === 2 ? 'silver' : ''}">${TIER_LABEL[t] || 'Tier ' + t}</span>` : '';
const tierOk = t => ui.tier === 'all' || (ui.tier === '1' ? t === 1 : (t === 1 || t === 2));
const tourOf = m => (DATA.tournaments || {})[m.tour] || {};

function matchesFiltered(states) {
  return (DATA.matches || []).filter(m => states.includes(m.state)
    && (ui.tour ? (tourOf(m).main || m.tour) === ui.tour : tierOk(m.tier))
    && (!ui.team || m.teams.some(t => t.name === ui.team))
    && (!ui.favOnly || m.teams.some(t => isFav(t.name))));
}
function allTeams() {
  const s = new Set();
  for (const m of DATA.matches || []) for (const t of m.teams) if (real(t.name)) s.add(t.name);
  return [...s].sort((a, b) => a.localeCompare(b, 'de'));
}

// ── one match line ───────────────────────────────────────────────────────
function line(m, opts) {
  const [a, b] = m.teams, done = m.state === 'done', live = m.state === 'live';
  const hl = m.teams.some(t => isFav(t.name));
  const side = (t, i, right) => {
    const lost = done && m.win !== null && m.win !== i;
    // phones: the short name (TL, LGD), so two teams fit next to the score
    const star = isFav(t.name) ? '★ ' : '';
    const long = esc(t.short && t.name.length > 16 ? t.short : t.name);
    const name = `<b style="line-height:1.2;${right ? 'text-align:right' : ''}">${star}${t.short && t.short !== t.name
      ? `<span class="hide-s">${long}</span><span class="only-s">${esc(t.short)}</span>` : long}</b>`;
    return `<span class="row" style="flex:1;gap:8px;min-width:0;${right ? 'justify-content:flex-end;' : ''}${lost ? 'opacity:.5' : ''}">${right ? name + tlogo(t, 24) : tlogo(t, 24) + name}</span>`;
  };
  const mid = m.state === 'pending' ? '<span class="dim" style="font-size:12px">Ergebnis folgt</span>' : done ? `<b>${esc(a.score || '0')}:${esc(b.score || '0')}</b>`
    : live ? `<span class="pill live">LIVE${a.score || b.score ? ` ${esc(a.score || '0')}:${esc(b.score || '0')}` : ''}</span>`
    : `<span class="dim">${m.bo ? 'Bo' + m.bo : 'vs'}</span>`;
  const t = tourOf(m);
  const sub = `<div class="row dim" style="gap:6px;font-size:12px;padding:0 16px 8px 72px;margin-top:-4px;flex-wrap:wrap">
    ${m.tourIcon ? `<img src="${esc(m.tourIcon)}" alt="" style="height:12px;width:auto" loading="lazy">` : ''}
    <a href="${tourHref(t.main || m.tour)}" class="dim">${esc(m.tourName || t.name || m.tour)}</a>${tierPill(m.tier)}
    ${m.stream && !done ? `<a href="${esc(m.stream)}" target="_blank" rel="noopener" style="margin-left:auto">▶ Stream</a>` : ''}</div>`;
  return `<div ${opts && opts.id ? `id="${opts.id}"` : ''} class="mline" data-dhref="${gameHref(m)}" title="Spielstatistik" style="border-bottom:1px solid var(--line);${live ? 'background:rgba(255,46,59,.07);' : opts && opts.next ? 'background:var(--teal-soft);' : hl ? 'background:var(--gold-soft);' : ''}">
    <div class="row" style="padding:10px 16px 6px;gap:10px">
      <span class="dim" style="width:46px;font-variant-numeric:tabular-nums">${hm(m.ts)}</span>
      ${side(a, 0, true)}<span style="min-width:64px;text-align:center" class="num">${mid}</span>${side(b, 1, false)}
    </div>${sub}</div>`;
}
function byDay(list, title, nextId) {
  const days = [];
  for (const m of list) {
    const k = dayKey(m.ts);
    let d = days.find(x => x.k === k); if (!d) days.push(d = { k, ts: m.ts, ms: [] });
    d.ms.push(m);
  }
  return card(title, days.map(d => `<div class="eyebrow" style="padding:10px 16px 4px;color:var(--muted)">${esc(dayHead(d.ts))}</div>`
    + d.ms.map(m => line(m, m.id === nextId ? { next: true, id: 'dota-next' } : null)).join('')).join(''), `${list.length} ${list.length === 1 ? 'Spiel' : 'Spiele'}`);
}

// ── filters (tier, team, followed teams, tournament) ─────────────────────
function tools(withIcs) {
  const teams = allTeams();
  const tierChip = (k, l) => `<button class="chip ${ui.tier === k && !ui.tour ? 'on' : ''}" data-dtier="${k}">${l}</button>`;
  const tourName = ui.tour ? (Object.values(DATA.tournaments || {}).find(t => t.main === ui.tour) || {}).name || ui.tour : '';
  return `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
      ${tierChip('1', 'Tier 1')}${tierChip('12', 'Tier 1–2')}${tierChip('all', 'Alle')}
      ${ui.tour ? `<button class="chip on" id="dTourClear" title="Turnierfilter entfernen">${esc(tourName)} ✕</button>` : ''}
    </div>
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">
      <select id="dTeam"><option value="">Alle Teams</option>${teams.map(n => `<option value="${esc(n)}" ${ui.team === n ? 'selected' : ''}>${isFav(n) ? '★ ' : ''}${esc(n)}</option>`).join('')}</select>
      ${ui.team ? `<button class="btn sm" id="dFav">${isFav(ui.team) ? '★ Nicht mehr folgen' : '☆ Team folgen'}</button>` : ''}
      <button class="chip ${ui.favOnly ? 'on' : ''}" id="dFavOnly" ${favs.size ? '' : 'disabled title="Wähl ein Team und tipp „Team folgen“"'}>★ Meine Teams${favs.size ? ` (${favs.size})` : ''}</button>
      ${withIcs ? '<button class="btn sm" id="dIcs">📅 In Kalender exportieren</button>' : ''}
      ${withIcs ? '<a class="btn sm" href="#dota-next" id="dJump">Zum nächsten Spiel</a>' : ''}
      ${withIcs ? '<a class="btn sm" href="#dota-res" id="dJumpRes">Ergebnisse ↓</a>' : ''}
    </div>`;
}

// ── tabs ─────────────────────────────────────────────────────────────────
let RES_ALL = false;
function viewPlan() {
  const list = matchesFiltered(['live', 'upcoming']);
  const next = list.find(m => m.state === 'upcoming');
  const live = list.filter(m => m.state === 'live');
  const res = matchesFiltered(['done', 'pending']).sort((a, b) => b.ts - a.ts);
  const cut = Date.now() / 1000 - 3 * 86400, shown = RES_ALL ? res : res.filter(m => m.ts >= cut);
  let out = tools(true);
  if (live.length) out += byDay(live, '<span class="live-dot"></span> Läuft gerade', null) + '<div style="height:14px"></div>';
  const up = list.filter(m => m.state === 'upcoming');
  out += up.length ? byDay(up, 'Kommende Spiele', next && next.id) : card('Kommende Spiele', `<div class="empty">${filtersOn() ? 'Keine Spiele für diese Auswahl.' : 'Gerade keine angesetzten Spiele.'}</div>`);
  out += '<div style="height:14px" id="dota-res"></div>';
  out += shown.length ? byDay(shown, 'Ergebnisse', null) : card('Ergebnisse', `<div class="empty">${res.length ? 'Keine Ergebnisse in den letzten 3 Tagen.' : 'Noch keine Ergebnisse für diese Auswahl.'}</div>`);
  if (res.length > shown.length) out += `<div style="text-align:center;margin-top:12px"><button class="btn" id="dMoreRes">Ältere Ergebnisse (${res.length - shown.length})</button></div>`;
  return out;
}
function filtersOn() { return ui.team || ui.favOnly || ui.tour || ui.tier !== 'all'; }
function viewTours() {
  if (!TJ) loadTours();
  // group subpages (qualifiers, stages) under their main tournament
  const groups = new Map();
  for (const [page, t] of Object.entries(DATA.tournaments || {})) {
    const key = t.main || page;
    const g = groups.get(key) || { key, name: '', tier: null, start: '', end: '', prize: null, type: '', n: 0, live: 0, up: 0 };
    if (key === page || !g.name) Object.assign(g, { name: t.name || g.name, tier: t.tier ?? g.tier, type: t.type || g.type });
    g.start = [g.start, t.start].filter(Boolean).sort()[0] || '';
    g.end = [g.end, t.end].filter(Boolean).sort().pop() || '';
    g.prize = g.prize || t.prize;
    groups.set(key, g);
  }
  for (const m of DATA.matches || []) {
    const g = groups.get(tourOf(m).main || m.tour); if (!g) continue;
    g.n++; if (m.state === 'live') g.live++; if (m.state === 'upcoming') g.up++;
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
  const soon = new Date(Date.now() + 45 * 864e5).toLocaleDateString('sv-SE', { timeZone: TZ });
  // running and coming tournaments from Liquipedia's lists, even before their first match is scheduled
  for (const h of (TJ && TJ.history) || []) {
    if (!groups.has(h.page) && h.end >= today && h.start <= soon) groups.set(h.page, { key: h.page, name: h.name, tier: h.tier, start: h.start, end: h.end, prize: h.prize, type: '', n: 0, live: 0, up: 0 });
  }
  const all = [...groups.values()].filter(g => tierOk(g.tier) && !(g.end && g.end < today && !g.n));
  const status = g => g.live ? 'live' : g.start && g.start > today ? 'soon' : g.end && g.end < today ? 'done' : 'on';
  const order = { live: 0, on: 1, soon: 2, done: 3 };
  all.sort((a, b) => order[status(a)] - order[status(b)] || (a.tier || 9) - (b.tier || 9) || a.start.localeCompare(b.start));
  const lab = { live: '<span class="pill live">LIVE</span>', on: '<span class="pill teal">läuft</span>', soon: '<span class="pill">kommt</span>', done: '<span class="pill" style="opacity:.6">vorbei</span>' };
  const rows = all.map(g => `<tr class="click" data-dhref="${tourHref(g.key)}">
      <td class="fill"><b>${esc(g.name || g.key)}</b>${g.type ? ` <span class="dim" style="font-size:12px">${esc(g.type)}</span>` : ''}<div class="dim" style="font-size:12px">${dmy(g.start)} – ${dmy(g.end)}${g.up ? ` · ${g.up} Spiele offen` : ''}</div></td>
      <td>${tierPill(g.tier)}</td><td class="num hide-s">${usd(g.prize)}</td><td>${lab[status(g)]}</td><td class="dim">›</td></tr>`).join('');
  const tierRow = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">${[['1', 'Tier 1'], ['12', 'Tier 1–2'], ['all', 'Alle']].map(([k, l]) => `<button class="chip ${ui.tier === k ? 'on' : ''}" data-dtier="${k}">${l}</button>`).join('')}</div>`;
  let out = tierRow + card('Aktuelle Turniere', rows ? `<table class="tight"><thead><tr><th>Turnier</th><th>Stufe</th><th class="num hide-s">Preisgeld</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">Keine Turniere für diese Auswahl.</div>',
    'Tippen = Bracket & Ergebnisse');
  // finished ones with winner and runner-up
  const past = ((TJ && TJ.history) || []).filter(h => h.end && h.end < today && tierOk(h.tier)).sort((a, b) => b.end.localeCompare(a.end));
  const shown = TOURS_ALL ? past : past.slice(0, 15);
  const prow = h => `<a class="past" href="${tourHref(h.page)}">
      <div class="past-h"><b>${esc(h.name)}</b>${tierPill(h.tier)}<span class="dim" style="font-size:12px">${dmy(h.start)} – ${dmy(h.end)}${h.prize ? ' · ' + usd(h.prize) : ''}</span></div>
      ${h.winner ? `<div class="past-w">${tlogo(h.winner, 26)}<span><b>${esc(h.winner.name)}</b>${h.runner ? `<span class="dim"> · Finale gegen ${esc(h.runner.name)}</span>` : ''}</span></div>` : '<div class="dim" style="font-size:13px">Sieger noch nicht eingetragen</div>'}</a>`;
  out += '<div style="height:14px"></div>' + card('Vergangene Turniere', !TJ ? '<div class="empty">lädt …</div>' : shown.length ? shown.map(prow).join('') : '<div class="empty">Noch keine Daten — sie kommen mit dem nächsten Datenlauf.</div>',
    past.length ? `${past.length} im letzten Jahr` : '');
  if (past.length > shown.length) out += `<div style="text-align:center;margin-top:12px"><button class="btn" id="dToursAll">Alle ${past.length} zeigen</button></div>`;
  return out;
}
function viewTransfers() {
  const list = (DATA.transfers || []).filter(t => !ui.favOnly || isFav(t.from.name) || isFav(t.to.name));
  const rows = list.map(transferRow).join('');
  const chip = `<div class="row" style="gap:8px;margin-bottom:14px"><button class="chip ${ui.favOnly ? 'on' : ''}" id="dFavOnly" ${favs.size ? '' : 'disabled'}>★ Meine Teams${favs.size ? ` (${favs.size})` : ''}</button></div>`;
  return chip + card('Transfers', rows || '<div class="empty">Keine Transfers für diese Auswahl.</div>',
    `<a href="https://liquipedia.net/dota2/Portal:Transfers" target="_blank" rel="noopener">Liquipedia</a>`);
}
function viewNews() {
  const list = DATA.news || [];
  if (!list.length) return card('News', '<div class="empty">Keine News.</div>');
  return list.map(n => `<a class="card" href="${esc(n.url)}" target="_blank" rel="noopener" style="display:block;color:inherit;margin-bottom:12px">
      <div style="padding:14px 16px"><div class="row dim" style="gap:8px;font-size:12px;margin-bottom:6px">${new Date(n.date * 1000).toLocaleDateString('de-DE', { timeZone: TZ, day: '2-digit', month: 'long', year: 'numeric' })}${n.patch ? ' <span class="pill teal">Patch</span>' : ''}</div>
      <div style="font-weight:700;font-size:16px;margin-bottom:6px">${esc(n.title)}</div>
      ${n.text ? `<div class="dim" style="font-size:13px;line-height:1.5">${esc(n.text)}${n.text.length >= 300 ? ' …' : ''}</div>` : ''}</div></a>`).join('');
}


// ── Live tab: running pro games straight from OpenDota (/api/live) ───────
// Read by the browser itself every 30 s while the tab is open and visible -
// not via the 2-hourly data run. Games carry the tournament's broadcast delay
// (usually 2-15 min); the clock runs on between two reads. Heroes come from
// OpenDota's constants, cached per device for a week.
const LIVE_API = 'https://api.opendota.com/api/live';
const HEROES_API = 'https://api.opendota.com/api/constants/heroes';
const STEAM_CDN = 'https://cdn.cloudflare.steamstatic.com';
const LIVE_EVERY = 30e3, ENDED_SHOW = 15 * 60;
const LV = { games: null, at: 0, err: '', busy: false, timer: null, heroes: null, all: false };
try { const h = JSON.parse(localStorage.getItem('dh.heroes')); if (h && Date.now() - h.at < 7 * 864e5) LV.heroes = h.map; } catch (e) {}

async function loadHeroes() {
  if (LV.heroes) return;
  try {
    const r = await fetch(HEROES_API); const d = await r.json();
    LV.heroes = {};
    for (const h of Object.values(d)) LV.heroes[h.id] = { name: h.localized_name, img: STEAM_CDN + String(h.img || '').split('?')[0] };
    try { localStorage.setItem('dh.heroes', JSON.stringify({ at: Date.now(), map: LV.heroes })); } catch (e) {}
  } catch (e) { LV.heroes = null; }
}
async function pollLive(force) {
  if (LV.busy || (!force && Date.now() - LV.at < LIVE_EVERY - 1000)) return;
  LV.busy = true;
  try {
    const r = await fetch(LIVE_API, { cache: 'no-store' });
    if (!r.ok) throw new Error('OpenDota ' + r.status);
    const d = await r.json();
    const now = Date.now() / 1000;
    // league games only (pro/tournament), running or ended a short while ago
    LV.games = d.filter(g => g.league_id && (g.team_name_radiant || g.team_name_dire)
      && (!g.deactivate_time || now - g.deactivate_time < ENDED_SHOW));
    LV.err = '';
  } catch (e) { LV.err = e.message || 'nicht erreichbar'; }
  LV.at = Date.now(); LV.busy = false;
  await loadHeroes();
  if (LV.onTab) render();
}
function liveStart() {
  LV.onTab = true;
  if (!LV.timer) LV.timer = setInterval(() => { if (!document.hidden && LV.onTab) pollLive(); }, 5000);
  pollLive();
}
function liveStop() { LV.onTab = false; if (LV.timer) { clearInterval(LV.timer); LV.timer = null; } }

const nkey = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// the schedule match a live game belongs to: same two teams (OpenDota id or
// name) within 8 h. Names differ between the sites ("1win" vs "1w Team"), so a
// match that is live in the schedule also counts when one of the two teams fits.
function schedFor(g) {
  if (!DATA) return null;
  const now = Date.now() / 1000;
  const side = (id, name) => ({ id, k: nkey(name) });
  const A = side(g.team_id_radiant, g.team_name_radiant), B = side(g.team_id_dire, g.team_name_dire);
  const same = (t, x) => (x.id && t.od === x.id) || (x.k && (nkey(t.name) === x.k || nkey(t.short) === x.k));
  let half = null;
  for (const m of DATA.matches || []) {
    if (Math.abs(now - m.ts) > 8 * 3600) continue;
    const [p, q] = m.teams;
    if ((same(p, A) && same(q, B)) || (same(p, B) && same(q, A))) return m;
    if (!half && m.state === 'live' && [p, q].some(t => same(t, A) || same(t, B))) half = m;
  }
  return half;
}
// logo and short name (for phones) of a team, from the schedule data
function teamByName(name) {
  const k = nkey(name), out = { logo: '', short: '' };
  for (const m of (DATA && DATA.matches) || []) for (const t of m.teams) if (nkey(t.name) === k || nkey(t.short) === k) {
    out.logo = out.logo || t.logo; out.short = out.short || t.short;
  }
  return out;
}
const clock = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const kgold = n => (Math.abs(n) >= 1000 ? (Math.abs(n) / 1000).toFixed(1).replace('.', ',') + 'k' : String(Math.abs(n)));

function liveCard(g) {
  const ended = !!g.deactivate_time;
  const now = Date.now() / 1000;
  const t = ended ? g.game_time : g.game_time + Math.max(0, Math.min(120, now - (g.last_update_time || now)));
  const sm = schedFor(g);
  const team = (name, side) => Object.assign({ name: name || (side ? 'Dire' : 'Radiant') }, teamByName(name),
    (side ? g.team_id_dire : g.team_id_radiant) ? { od: side ? g.team_id_dire : g.team_id_radiant } : {});
  const tname0 = x => x.short && x.short !== x.name ? `<span class="hide-s">${esc(x.name)}</span><span class="only-s">${esc(x.short)}</span>` : esc(x.name);
  const tname = x => x.od ? `<a href="#/team/${esc(x.od)}" style="color:inherit">${tname0(x)}</a>` : tname0(x);
  const R = team(g.team_name_radiant, 0), Dd = team(g.team_name_dire, 1);
  const lead = g.radiant_lead || 0, pct = Math.min(50, Math.abs(lead) / 400);   // 20k = full half
  const bar = `<div style="position:relative;height:8px;border-radius:4px;background:var(--line-2);margin:10px 16px 4px;overflow:hidden">
      <div style="position:absolute;top:0;bottom:0;${lead >= 0 ? `right:50%;width:${pct}%;background:var(--radiant)` : `left:50%;width:${pct}%;background:var(--dire)`}"></div>
      <div style="position:absolute;left:50%;top:-2px;bottom:-2px;width:2px;background:var(--muted)"></div></div>
    <div class="dim" style="text-align:center;font-size:12px">${lead ? `+${kgold(lead)} Gold ${esc(lead > 0 ? R.name : Dd.name)}` : 'Gold gleich'}</div>`;
  const heroes = side => {
    const ps = (g.players || []).filter(p => p.team === side);
    return `<div class="row" style="gap:6px;flex-wrap:wrap;${side ? 'justify-content:flex-end' : ''}">${ps.map(p => {
      const h = LV.heroes && LV.heroes[p.hero_id];
      return `<${p.account_id ? `a href="#/spieler/${esc(p.account_id)}"` : 'div'} style="display:block;color:inherit;width:58px;text-align:center" title="${esc((h ? h.name : 'Held wird gewählt') + (p.name ? ' · ' + p.name : ''))}">
        ${h ? `<img src="${esc(h.img)}" alt="${esc(h.name)}" loading="lazy" style="width:58px;height:33px;object-fit:cover;border-radius:4px;display:block">`
            : '<div style="width:58px;height:33px;border-radius:4px;background:var(--line-2)"></div>'}
        <div style="font-size:12px;line-height:1.2;margin-top:4px;overflow-wrap:anywhere" class="${p.name ? '' : 'dim'}">${esc(p.name || (h ? h.name : '—'))}</div></${p.account_id ? 'a' : 'div'}>`;
    }).join('')}</div>`;
  };
  const head = `<div class="row" style="gap:8px;flex-wrap:wrap;padding:12px 16px 0;font-size:12px">
      ${ended ? '<span class="pill">beendet</span>' : '<span class="pill live">LIVE</span>'}
      <span class="dim">${esc(sm ? sm.tourName : 'Liga ' + g.league_id)}</span>${sm ? tierPill(sm.tier) : ''}
      ${sm && sm.bo ? `<span class="dim">Bo${sm.bo}${sm.teams[0].score || sm.teams[1].score ? ' · Serie ' + esc(sm.teams[0].score || '0') + ':' + esc(sm.teams[1].score || '0') : ''}</span>` : ''}
      <span class="dim" style="margin-left:auto">👁 ${(g.spectators || 0).toLocaleString('de-DE')}</span></div>`;
  const score = `<div class="row" style="padding:10px 16px 0;gap:10px">
      <span class="row" style="flex:1;justify-content:flex-end;gap:8px;min-width:0"><b style="overflow-wrap:anywhere;line-height:1.2;text-align:right">${tname(R)}</b>${tlogo(R, 28)}</span>
      <span style="text-align:center;min-width:92px"><div style="font-size:24px;font-weight:800;font-variant-numeric:tabular-nums"><span class="rad">${g.radiant_score || 0}</span> : <span class="dire">${g.dire_score || 0}</span></div>
        <div class="dim" style="font-size:12px;font-variant-numeric:tabular-nums">${t > 0 ? clock(t) : 'Draft'}</div></span>
      <span class="row" style="flex:1;gap:8px;min-width:0">${tlogo(Dd, 28)}<b style="overflow-wrap:anywhere;line-height:1.2">${tname(Dd)}</b></span></div>`;
  const foot = `<div class="row dim" style="gap:10px;flex-wrap:wrap;padding:8px 16px 12px;font-size:12px">
      <span>${g.delay ? `Übertragung ~${Math.round(g.delay / 60)} min verzögert` : ''}</span>
      ${sm && ui.tab !== 'game' ? `<a href="${gameHref(sm)}" style="margin-left:auto">Serie & Statistik ›</a>` : ''}
      ${sm && sm.stream && !ended ? `<a href="${esc(sm.stream)}" target="_blank" rel="noopener" style="${ui.tab === 'game' ? 'margin-left:auto' : ''}">▶ Stream</a>` : ''}
      ${ended ? `<a href="https://www.opendota.com/matches/${esc(g.match_id)}" target="_blank" rel="noopener" style="margin-left:auto">Spiel auf OpenDota ›</a>` : ''}</div>`;
  return `<section class="card" style="margin-bottom:14px${ended ? ';opacity:.7' : ''}">${head}${score}${bar}
    <div class="row" style="gap:12px;padding:12px 16px 0;justify-content:space-between;flex-wrap:wrap">${heroes(0)}${heroes(1)}</div>${foot}</section>`;
}
function viewLive() {
  liveStart();
  if (LV.games === null) return LV.err ? card('Live', `<div class="empty">OpenDota gerade nicht erreichbar (${esc(LV.err)}).</div>`) : '<div class="empty">lädt Live-Spiele …</div>';
  const known = g => !!schedFor(g) && tierOk(schedFor(g).tier);
  const list = LV.games.filter(g => LV.all || known(g))
    .sort((a, b) => (!!a.deactivate_time - !!b.deactivate_time) || (b.spectators || 0) - (a.spectators || 0));
  const hidden = LV.games.length - list.length;
  const ago = Math.round((Date.now() - LV.at) / 1000);
  const tools = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">
      ${[['1', 'Tier 1'], ['12', 'Tier 1–2'], ['all', 'Alle Tiers']].map(([k, l]) => `<button class="chip ${ui.tier === k && !LV.all ? 'on' : ''}" data-ltier="${k}">${l}</button>`).join('')}
      <button class="chip ${LV.all ? 'on' : ''}" id="lAll">Alle Ligaspiele</button>
      <button class="btn sm" id="lRefresh">↻ Aktualisieren</button>
      <span class="dim" style="font-size:12px">${LV.err ? 'Fehler: ' + esc(LV.err) + ' · ' : ''}vor ${ago} s · alle 30 s</span></div>`;
  const empty = card('Live', `<div class="empty">${LV.games.length ? `Gerade kein Spiel aus dem Spielplan live${hidden ? ` — ${hidden} ${hidden === 1 ? 'weiteres Ligaspiel' : 'weitere Ligaspiele'} unter „Alle Ligaspiele“` : ''}.` : 'Gerade läuft kein Turnierspiel.'}</div>`);
  return tools + (list.length ? list.map(liveCard).join('') : empty);
}

// ── Teams: list, team page, player page ──────────────────────────────────
// The list comes from the schedule data. A team page adds OpenDota, read by
// the browser when it opens: rating and record, the last pro games, and a
// statline per player from OpenDota's SQL explorer (the team's last 40 games).
// A player page: their last 50 pro games, hero pool, averages. Cached 20 min.
const OD = 'https://api.opendota.com/api';
const OD_FRESH = 20 * 60e3, OD_RETRY = 60e3;
const ODC = new Map();
let curKeys = new Set(), curTitle = '';
function odGet(key, fetcher, fresh) {
  let e = ODC.get(key);
  if (!e) ODC.set(key, e = { at: 0, data: null, err: '', busy: false });
  curKeys.add(key);
  if (!e.busy && Date.now() - e.at > (e.data ? (fresh || OD_FRESH) : e.err ? OD_RETRY : 0)) {
    e.busy = true;
    fetcher().then(d => { e.data = d; e.err = ''; }).catch(err => { e.err = err.message || 'nicht erreichbar'; })
      .finally(() => { e.at = Date.now(); e.busy = false; if (curKeys.has(key)) render(); });
  }
  return e;
}
async function odJson(path) {
  const r = await fetch(OD + path);
  if (!r.ok) throw new Error('OpenDota ' + r.status);
  return r.json();
}
async function odSql(q) {
  const d = await odJson('/explorer?sql=' + encodeURIComponent(q.replace(/\s+/g, ' ')));
  if (d.err) throw new Error('OpenDota: ' + d.err);
  return d.rows || [];
}
// ids come from the address bar: digits only before they go into SQL
const teamData = id => odGet('team:' + id, async () => {
  const [info, games, rows] = await Promise.all([odJson(`/teams/${id}`).catch(() => null), odJson(`/teams/${id}/matches`),
    odSql(`SELECT m.match_id, m.start_time, m.radiant_win, (pm.player_slot < 128) AS rad, pm.account_id, np.name,
        pm.hero_id, pm.kills, pm.deaths, pm.assists, pm.gold_per_min gpm, pm.xp_per_min xpm, pm.last_hits lh
      FROM matches m JOIN player_matches pm USING (match_id) LEFT JOIN notable_players np ON np.account_id = pm.account_id
      WHERE m.match_id IN (SELECT match_id FROM matches WHERE radiant_team_id = ${id} OR dire_team_id = ${id} ORDER BY start_time DESC LIMIT 40)
        AND ((m.radiant_team_id = ${id} AND pm.player_slot < 128) OR (m.dire_team_id = ${id} AND pm.player_slot >= 128))
      ORDER BY m.start_time DESC`)]);
  await loadHeroes();
  return { info, games: (games || []).slice(0, 40), rows };
});
const playerData = id => odGet('player:' + id, async () => {
  const [prof, rows] = await Promise.all([odJson(`/players/${id}`).catch(() => null),
    odSql(`SELECT m.match_id, m.start_time, m.duration, m.radiant_win, (pm.player_slot < 128) AS rad, pm.hero_id,
        pm.kills, pm.deaths, pm.assists, pm.gold_per_min gpm, pm.xp_per_min xpm, pm.last_hits lh, l.name league,
        tr.name rname, td.name dname, m.radiant_team_id rid, m.dire_team_id did, tr.logo_url rlogo, td.logo_url dlogo
      FROM player_matches pm JOIN matches m USING (match_id) LEFT JOIN leagues l USING (leagueid)
        LEFT JOIN teams tr ON tr.team_id = m.radiant_team_id LEFT JOIN teams td ON td.team_id = m.dire_team_id
      WHERE pm.account_id = ${id} ORDER BY m.start_time DESC LIMIT 50`)]);
  await loadHeroes();
  return { prof: prof && prof.profile, rows };
});

const won = r => !!r.rad === !!r.radiant_win;
function statline(rows) {
  const n = rows.length; if (!n) return null;
  const s = k => rows.reduce((a, r) => a + (r[k] || 0), 0) / n;
  const K = s('kills'), D = s('deaths'), A = s('assists');
  return { n, w: rows.filter(won).length, K, D, A, kda: (K + A) / Math.max(1, D), gpm: s('gpm'), xpm: s('xpm'), lh: s('lh') };
}
const f1 = x => x.toFixed(1).replace('.', ',');
const pct = (a, n) => n ? Math.round(100 * a / n) + '%' : '–';
const heroImg = (id, w) => {
  const h = LV.heroes && LV.heroes[id], ht = Math.round(w * 9 / 16);
  return h ? `<img src="${esc(h.img)}" alt="${esc(h.name)}" title="${esc(h.name)}" loading="lazy" style="width:${w}px;height:${ht}px;object-fit:cover;border-radius:3px;flex:none;vertical-align:middle">`
    : `<span title="Held ${esc(id)}" style="width:${w}px;height:${ht}px;border-radius:3px;background:var(--line-2);display:inline-block;flex:none;vertical-align:middle"></span>`;
};
const heroName = id => (LV.heroes && LV.heroes[id] && LV.heroes[id].name) || 'Held ' + id;
const dshort = ts => new Date(ts * 1000).toLocaleDateString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit' });
const mins = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const teamHref = t => t && t.od ? `#/team/${t.od}` : t && real(t.name) ? `#/team/n:${encodeURIComponent(t.name)}` : '';
// the schedule/transfer entry of a team (name as Liquipedia writes it, logo, wiki page)
function schedTeam(pred) {
  let best = null;
  const look = t => { if (t && t.name && pred(t) && (!best || (!best.logo && t.logo) || (!best.od && t.od))) best = Object.assign({}, best, t); };
  for (const m of DATA.matches || []) m.teams.forEach(look);
  for (const tr of DATA.transfers || []) { look(tr.from); look(tr.to); }
  return best;
}
const loadingCard = (title, e) => card(title, `<div class="empty">${e.err ? `OpenDota gerade nicht erreichbar (${esc(e.err)}) — neuer Versuch in einer Minute.` : 'lädt von OpenDota …'}</div>`);

function viewTeams() {
  const map = new Map();
  for (const m of DATA.matches || []) for (const t of m.teams) {
    if (!real(t.name)) continue;
    const e = map.get(t.name) || { t, tier: 9, next: null, last: null };
    if (!e.t.od && t.od) e.t = t;
    if (!e.t.logo && t.logo) e.t = Object.assign({}, e.t, { logo: t.logo });
    e.tier = Math.min(e.tier, m.tier || 9);
    if ((m.state === 'upcoming' || m.state === 'live') && (!e.next || m.ts < e.next.ts)) e.next = m;
    if (m.state === 'done' && (!e.last || m.ts > e.last.ts)) e.last = m;
    map.set(t.name, e);
  }
  const list = [...map.values()].filter(e => isFav(e.t.name) || tierOk(e.tier === 9 ? null : e.tier))
    .sort((a, b) => isFav(b.t.name) - isFav(a.t.name) || a.tier - b.tier || a.t.name.localeCompare(b.t.name, 'de'));
  const when = ts => new Date(ts * 1000).toLocaleString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const vs = (m, me) => { const o = m.teams.find(x => x.name !== me) || {}; return esc(o.short || o.name || 'TBD'); };
  const rows = list.map(e => {
    const me = e.t.name, i = e.last ? e.last.teams.findIndex(x => x.name === me) : -1;
    const sub = e.next ? (e.next.state === 'live' ? `<span class="pill live" style="font-size:10px">LIVE</span> gegen ${vs(e.next, me)}` : `Nächstes: ${when(e.next.ts)} gegen ${vs(e.next, me)}`)
      : e.last ? `Zuletzt: ${e.last.win === i ? 'Sieg' : 'Niederlage'} ${esc(e.last.teams[i].score || '0')}:${esc(e.last.teams[1 - i].score || '0')} gegen ${vs(e.last, me)}` : '';
    return `<a class="row" href="${teamHref(e.t)}" data-tname="${esc((me + ' ' + (e.t.short || '')).toLowerCase())}" style="gap:12px;padding:10px 16px;border-bottom:1px solid var(--line);color:inherit;${isFav(me) ? 'background:var(--gold-soft);' : ''}">
      ${tlogo(e.t, 32)}<span style="flex:1;min-width:0"><b>${isFav(me) ? '★ ' : ''}${esc(me)}</b>${e.t.short && e.t.short !== me ? ` <span class="dim" style="font-size:12px">${esc(e.t.short)}</span>` : ''}
      <div class="dim" style="font-size:12px;margin-top:2px">${sub}</div></span>${tierPill(e.tier === 9 ? null : e.tier)}<span class="dim">›</span></a>`;
  }).join('');
  const tierRow = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">${[['1', 'Tier 1'], ['12', 'Tier 1–2'], ['all', 'Alle']].map(([k, l]) => `<button class="chip ${ui.tier === k ? 'on' : ''}" data-dtier="${k}">${l}</button>`).join('')}
    <input id="tSearch" type="search" placeholder="Team suchen …" style="flex:1;min-width:160px;max-width:280px"></div>`;
  return tierRow + card('Teams', rows || '<div class="empty">Keine Teams für diese Auswahl.</div>', `${list.length} Teams aus Spielplan und Ergebnissen`);
}

function teamPlayers(rows) {
  const latest = rows.length ? rows[0].match_id : null;
  const by = new Map();
  for (const r of rows) {
    const p = by.get(r.account_id) || { id: r.account_id, name: r.name, rows: [] };
    p.name = p.name || r.name; p.rows.push(r); by.set(r.account_id, p);
  }
  const all = [...by.values()].map(p => Object.assign(p, { s: statline(p.rows), now: p.rows[0].match_id === latest }));
  return { now: all.filter(p => p.now).sort((a, b) => b.s.gpm - a.s.gpm), past: all.filter(p => !p.now).sort((a, b) => b.s.n - a.s.n) };
}
// one player per row: full name (wraps, never cut), last heroes, stats in a grid
function playerRows(players, withHeroes, link) {
  return players.map(p => {
    const s = p.s, tag = link === false ? 'div' : 'a';
    const st = (l, v, cls) => `<div${cls ? ` class="${cls}"` : ''}><span>${l}</span><b>${v}</b></div>`;
    return `<${tag} class="prow"${tag === 'a' ? ` href="#/spieler/${p.id}"` : ''}><div class="prow-h"><span class="pname">${esc(p.name || 'Spieler ' + p.id)}</span>
      ${withHeroes ? `<span class="heroes" title="letzte Helden, neuester links">${p.rows.slice(0, 5).map(r => heroImg(r.hero_id, 46)).join('')}</span>` : ''}</div>
      <div class="pstats">${st('Spiele', s.n)}${st('Siege', pct(s.w, s.n))}${st('K / D / A', `<i class="k">${f1(s.K)}</i> / <i class="d">${f1(s.D)}</i> / ${f1(s.A)}`, 'kda')}
        ${st('KDA', f1(s.kda))}${st('GPM', Math.round(s.gpm))}${st('XPM', Math.round(s.xpm))}${st('Last Hits', Math.round(s.lh))}</div></${tag}>`;
  }).join('');
}
function heroPool(rows, max) {
  const by = new Map();
  for (const r of rows) { const h = by.get(r.hero_id) || { id: r.hero_id, n: 0, w: 0, k: 0, d: 0, a: 0 }; h.n++; h.w += won(r); h.k += r.kills; h.d += r.deaths; h.a += r.assists; by.set(r.hero_id, h); }
  const top = [...by.values()].sort((a, b) => b.n - a.n || b.w - a.w).slice(0, max);
  return `<div class="row" style="flex-wrap:wrap;gap:14px 10px;padding:14px 16px;align-items:flex-start">${top.map(h => `<div class="hero-t">${heroImg(h.id, 84)}
    <div class="hn">${esc(heroName(h.id))}</div><div class="hs">${h.n}× · <span class="${h.w / h.n >= .5 ? 'rad' : 'dire'}">${pct(h.w, h.n)}</span></div></div>`).join('')}</div>`;
}
function transferRow(t) {
  const team = (x, fallback) => x.name ? `<a href="${teamHref(x)}" style="display:inline-flex;align-items:center;gap:6px;color:inherit;min-width:0">${tlogo(x, 20)}<span><b style="overflow-wrap:anywhere">${esc(x.name)}</b>${x.note ? ` <span class="dim">(${esc(x.note)})</span>` : ''}</span></a>` : `<span class="dim">${fallback}</span>`;
  const hl = isFav(t.from.name) || isFav(t.to.name);
  return `<div style="padding:11px 16px;border-bottom:1px solid rgba(255,255,255,.05);${hl ? 'background:var(--gold-soft);' : ''}">
    <div class="row" style="gap:10px;align-items:baseline"><span class="dim" style="width:64px;flex:none;white-space:nowrap;font-variant-numeric:tabular-nums">${dmy(t.date)}</span>
      <b style="flex:1;min-width:0;font-size:15px;overflow-wrap:anywhere">${t.players.map(esc).join(', ')}</b>
      ${t.ref ? `<a href="${esc(t.ref)}" target="_blank" rel="noopener" class="dim" style="font-size:12px;flex:none">Quelle ›</a>` : ''}</div>
    <div class="row tr-teams" style="flex-wrap:wrap;gap:6px 10px;margin-top:6px;font-size:13px">${team(t.from, 'ohne Team')}<span class="dim">→</span>${team(t.to, 'ohne Team')}</div></div>`;
}

function viewTeam(arg) {
  let id = null, st = null;
  if (/^\d{1,10}$/.test(arg)) { id = +arg; st = schedTeam(t => t.od === id); }
  else if (arg.startsWith('n:')) { const n = arg.slice(2); st = schedTeam(t => t.name === n) || { name: n }; id = st.od || null; }
  else { curTitle = 'Team'; return card('Team', '<div class="empty">Unbekanntes Team.</div>'); }
  const od = id ? teamData(id) : null, D = od && od.data, info = D && D.info;
  const name = (st && st.name) || (info && info.name) || (od && od.busy ? 'Team' : 'Team ' + id);
  curTitle = name;
  const T = { name, short: (st && st.short) || (info && info.tag) || '', logo: (st && st.logo) || (info && info.logo_url) || '' };
  const lp = (st && st.page) || name;
  const g = D ? D.games : [];
  const meta = [T.short && T.short !== name ? esc(T.short) : '',
    info && info.rating ? `OpenDota-Rating ${Math.round(info.rating)}` : '',
    info && (info.wins || info.losses) ? `${info.wins}–${info.losses} in allen Profispielen` : ''].filter(Boolean).join(' · ');
  const head = `<section class="card" style="margin-bottom:14px"><div class="row" style="gap:16px;padding:16px;flex-wrap:wrap">${tlogo(T, 72)}
    <div style="flex:1;min-width:200px"><div class="dim" style="font-size:13px">${meta || (id ? '' : 'Nur Spielplan-Daten — OpenDota kennt das Team unter diesem Namen nicht.')}</div>
    ${g.length ? `<div class="row" style="gap:3px;margin-top:8px" title="letzte ${Math.min(20, g.length)} Spiele, neuestes links">${g.slice(0, 20).map(x => `<span style="width:12px;height:12px;border-radius:2px;background:${x.radiant === x.radiant_win ? 'var(--radiant)' : 'var(--dire)'}"></span>`).join('')}
      <span class="dim" style="font-size:12px;margin-left:6px">${g.slice(0, 20).filter(x => x.radiant === x.radiant_win).length} Siege aus ${Math.min(20, g.length)}</span></div>` : ''}
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
      ${real(name) ? `<button class="btn sm" id="tFav" data-name="${esc(name)}">${isFav(name) ? '★ Nicht mehr folgen' : '☆ Team folgen'}</button>` : ''}
      <a class="btn sm" href="${esc(lpLink(lp))}" target="_blank" rel="noopener">Liquipedia ›</a>
      ${id ? `<a class="btn sm" href="https://www.opendota.com/teams/${id}" target="_blank" rel="noopener">OpenDota ›</a>` : ''}</div></div></div></section>`;

  const mine = (DATA.matches || []).filter(m => m.teams.some(t => t.name === name));
  const next = mine.filter(m => m.state === 'upcoming' || m.state === 'live').slice(0, 5);
  const last = mine.filter(m => m.state === 'done' || m.state === 'pending').sort((a, b) => b.ts - a.ts).slice(0, 5);
  let out = head;
  if (next.length) out += byDay(next, 'Nächste Spiele', null) + '<div style="height:14px"></div>';

  if (od && !D) out += loadingCard('Lineup', od) + '<div style="height:14px"></div>';
  else if (D && D.rows.length) {
    const P = teamPlayers(D.rows);
    out += card('Lineup', playerRows(P.now, true) + `<div class="dim" style="font-size:12px;padding:8px 16px 12px;border-top:1px solid rgba(255,255,255,.05)">Spieler aus dem letzten Spiel, Schnitt über ihre Spiele unter den letzten ${new Set(D.rows.map(r => r.match_id)).size} des Teams · sortiert nach GPM (grob Position 1 → 5) · Tippen = Spielerseite</div>`,
      `<span class="dim">OpenDota</span>`) + '<div style="height:14px"></div>';
    if (P.past.length) out += card('Aushilfen & frühere Spieler', playerRows(P.past, false), `${P.past.length}`) + '<div style="height:14px"></div>';
    out += card('Meistgespielte Helden', heroPool(D.rows, 12), `letzte ${new Set(D.rows.map(r => r.match_id)).size} Spiele`) + '<div style="height:14px"></div>';
  }
  if (last.length) out += byDay(last, 'Letzte Serien', null) + '<div style="height:14px"></div>';
  if (g.length) {
    const rows = g.slice(0, 15).map(x => {
      const w = x.radiant === x.radiant_win, us = x.radiant ? x.radiant_score : x.dire_score, them = x.radiant ? x.dire_score : x.radiant_score;
      const opp = { name: x.opposing_team_name || 'Unbekannt', logo: x.opposing_team_logo, od: x.opposing_team_id };
      return `<tr><td class="dim" style="white-space:nowrap">${dshort(x.start_time)}</td>
        <td class="fill"><a class="row" href="${teamHref(opp)}" style="gap:6px;color:inherit;display:inline-flex">${tlogo(opp, 20)}<b>${esc(opp.name)}</b></a><span class="only-s"><div class="dim" style="font-size:12px">${esc(x.league_name || '')}</div></span></td>
        <td class="dim hide-s" style="font-size:12px">${esc(x.league_name || '')}</td>
        <td><span class="pill ${w ? 'teal' : 'loss'}">${w ? 'Sieg' : 'Niederlage'}</span></td>
        <td class="num hide-s">${us}:${them}</td><td class="num hide-s dim">${mins(x.duration)}</td>
        <td><a href="https://www.opendota.com/matches/${esc(x.match_id)}" target="_blank" rel="noopener" class="dim">›</a></td></tr>`;
    }).join('');
    out += card('Letzte Spiele', `<div style="overflow-x:auto"><table class="tight"><thead><tr><th>Datum</th><th>Gegner</th><th class="hide-s">Turnier</th><th></th><th class="num hide-s">Kills</th><th class="num hide-s">Dauer</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`, 'einzelne Spiele · OpenDota') + '<div style="height:14px"></div>';
  }
  const trs = (DATA.transfers || []).filter(t => t.from.name === name || t.to.name === name);
  if (trs.length) out += card('Transfers', trs.map(transferRow).join(''), 'Liquipedia');
  return out;
}

function viewPlayer(arg) {
  if (!/^\d{1,12}$/.test(arg)) { curTitle = 'Spieler'; return card('Spieler', '<div class="empty">Unbekannter Spieler.</div>'); }
  const id = +arg;
  const e = playerData(id), D = e.data;
  if (!D) { curTitle = 'Spieler'; return loadingCard('Spieler', e); }
  const pr = D.prof || {}, rows = D.rows;
  const name = pr.name || pr.personaname || 'Spieler ' + id;
  curTitle = name;
  const r0 = rows[0];
  const team = r0 ? (r0.rad ? { name: r0.rname, od: r0.rid, logo: r0.rlogo } : { name: r0.dname, od: r0.did, logo: r0.dlogo }) : null;
  const sched = team && team.od ? schedTeam(t => t.od === team.od) : null;
  if (sched) Object.assign(team, { name: sched.name, logo: sched.logo || team.logo });
  const head = `<section class="card" style="margin-bottom:14px"><div class="row" style="gap:16px;padding:16px;flex-wrap:wrap">
    ${pr.avatarfull ? `<img src="${esc(pr.avatarfull)}" alt="" style="width:72px;height:72px;border-radius:12px;object-fit:cover;flex:none">` : initials({ name }, 72)}
    <div style="flex:1;min-width:200px">${pr.personaname && pr.personaname !== name ? `<div class="dim" style="font-size:13px">Steam: ${esc(pr.personaname)}${pr.loccountrycode ? ' · ' + esc(pr.loccountrycode) : ''}</div>` : ''}
      ${team && team.name ? `<a class="row" href="${teamHref(team)}" style="gap:8px;margin-top:8px;color:inherit;display:inline-flex">${tlogo(team, 24)}<b>${esc(team.name)}</b><span class="dim">›</span></a>
        <div class="dim" style="font-size:12px">Team im letzten Profispiel (${dshort(r0.start_time)})</div>` : ''}
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <a class="btn sm" href="${esc(lpLink(name))}" target="_blank" rel="noopener">Liquipedia ›</a>
        <a class="btn sm" href="https://www.opendota.com/players/${id}" target="_blank" rel="noopener">OpenDota ›</a></div></div></div></section>`;
  if (!rows.length) return head + card('Profispiele', '<div class="empty">OpenDota hat keine Profispiele von diesem Spieler.</div>');
  const lines = [[`Letzte ${Math.min(10, rows.length)}`, rows.slice(0, 10)], [`Letzte ${rows.length}`, rows]].filter((x, i) => i === 0 || rows.length > 10)
    .map(([label, rs]) => ({ id, name: label, rows: rs, s: statline(rs) }));
  const stat = playerRows(lines, false, false);
  const games = rows.slice(0, 25).map(r => {
    const opp = r.rad ? { name: r.dname, od: r.did, logo: r.dlogo } : { name: r.rname, od: r.rid, logo: r.rlogo };
    return `<tr><td class="dim" style="white-space:nowrap">${dshort(r.start_time)}</td>
      <td style="white-space:nowrap">${heroImg(r.hero_id, 44)} <span class="hide-s">${esc(heroName(r.hero_id))}</span></td>
      <td><span class="pill ${won(r) ? 'teal' : 'loss'}">${won(r) ? 'Sieg' : 'Niederlage'}</span></td>
      <td class="num" style="white-space:nowrap">${r.kills}/${r.deaths}/${r.assists}</td><td class="num hide-s">${r.gpm}</td>
      <td class="fill">${opp.name ? `<a class="row" href="${teamHref(opp)}" style="gap:6px;color:inherit;display:inline-flex">${tlogo(opp, 18)}${esc(opp.name)}</a>` : '<span class="dim">—</span>'}
        <div class="dim" style="font-size:12px">${esc(r.league || '')}</div></td>
      <td><a href="https://www.opendota.com/matches/${esc(r.match_id)}" target="_blank" rel="noopener" class="dim">›</a></td></tr>`;
  }).join('');
  return head + card('Statline', stat, 'Schnitt · Profispiele · OpenDota') + '<div style="height:14px"></div>'
    + card('Heldenpool', heroPool(rows, 12), `letzte ${rows.length} Profispiele`) + '<div style="height:14px"></div>'
    + card('Letzte Spiele', `<div style="overflow-x:auto"><table class="tight"><thead><tr><th>Datum</th><th>Held</th><th></th><th class="num">K/D/A</th><th class="num hide-s">GPM</th><th>Gegner</th><th></th></tr></thead><tbody>${games}</tbody></table></div>`, `${Math.min(25, rows.length)} von ${rows.length}`);
}
function title() { return curTitle; }

// ── Game page (#/spiel/<schedule id>): the series and every game in it ───
// The games come from OpenDota: the team's match list, cut to the series'
// time window and opponent; each game's full stats (draft, gold graph,
// scoreboard with items) load when its tab is opened.
const gameHref = m => '#/spiel/' + encodeURIComponent(m.id);
const tourHref = page => '#/turnier/' + encodeURIComponent(page);
const whenTs = ts => new Date(ts * 1000).toLocaleString('de-DE', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const ITEM_CDN = STEAM_CDN + '/apps/dota2/images/dota_react/items/';
let ITEMS = null;
try { const x = JSON.parse(localStorage.getItem('dh.items')); if (x && Date.now() - x.at < 7 * 864e5) ITEMS = x.map; } catch (e) {}
async function loadItems() {
  if (ITEMS) return;
  try { ITEMS = await odJson('/constants/item_ids'); localStorage.setItem('dh.items', JSON.stringify({ at: Date.now(), map: ITEMS })); } catch (e) {}
}
const itemImg = (id, cls) => {
  if (!id) return `<span class="it empty ${cls || ''}"></span>`;
  const n = ITEMS && ITEMS[id];
  const label = n ? n.replace(/^recipe_/, 'Rezept: ').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Item ' + id;
  return n ? `<img class="it ${cls || ''}" src="${ITEM_CDN}${esc(n)}.png" alt="${esc(label)}" title="${esc(label)}" loading="lazy">` : `<span class="it empty ${cls || ''}" title="${esc(label)}"></span>`;
};
const GI = {};          // selected game per series
const CH = {};          // gold graph data per chart id, for the hover

function seriesGames(m) {
  const [A, B] = m.teams;
  const base = A.od ? A : B.od ? B : null;
  if (!base) return null;
  const other = base === A ? B : A;
  return odGet('series:' + m.id, async () => {
    const list = await odJson(`/teams/${base.od}/matches`);
    const k = nkey(other.name), ks = nkey(other.short);
    const vs = g => (other.od && g.opposing_team_id === other.od) || (k && nkey(g.opposing_team_name) === k) || (ks.length > 2 && nkey(g.opposing_team_name) === ks);
    const from = m.ts - 2 * 3600, to = m.ts + (m.bo || 3) * 100 * 60;
    const all = (list || []).filter(vs);
    return { base, other, games: all.filter(g => g.start_time >= from && g.start_time <= to).sort((x, y) => x.start_time - y.start_time),
      h2h: all.filter(g => g.start_time < from).slice(0, 10) };
  }, m.state === 'live' ? 2 * 60e3 : OD_FRESH);
}
const matchData = id => odGet('match:' + id, async () => {
  const d = await odJson('/matches/' + id);
  await Promise.all([loadHeroes(), loadItems()]);
  return d;
}, 6 * 3600e3);

// a team of an OpenDota match, named as the schedule names it
function odTeam(t, fallback) {
  t = t || {};
  const s = t.team_id ? schedTeam(x => x.od === t.team_id) : null;
  return { name: (s && s.name) || t.name || fallback, short: (s && s.short) || t.tag || '', logo: (s && s.logo) || t.logo_url || '', od: t.team_id };
}

function goldChart(d, rt, dt) {
  const g = d.radiant_gold_adv, xp = d.radiant_xp_adv || [];
  if (!g || g.length < 3) return '<div class="empty">Den Gold-Verlauf gibt es, sobald OpenDota das Replay ausgewertet hat.</div>';
  const W = 760, H = 230, L = 52, R = 14, T = 16, B = 28;
  const max = Math.max(1000, ...g.map(Math.abs));
  const step = max > 20000 ? 10000 : max > 8000 ? 5000 : 2000, top = Math.ceil(max / step) * step;
  const X = i => L + i * (W - L - R) / (g.length - 1), Y = v => T + (top - v) * (H - T - B) / (2 * top);
  const pts = g.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const area = `${X(0)},${Y(0)} ${pts} ${X(g.length - 1).toFixed(1)},${Y(0)}`;
  const id = 'gc' + d.match_id;
  CH[id] = { g, xp, X, rn: rt.short || rt.name, dn: dt.short || dt.name, W, L, R, T, B, H, Y };
  const grid = [];
  for (let v = -top; v <= top; v += step) grid.push(`<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.35)'}" stroke-width="1"/>
    <text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="gx-l">${v ? (v > 0 ? '+' : '−') + Math.abs(v / 1000) + 'k' : '0'}</text>`);
  const ticks = [];
  for (let mn = 0; mn < g.length; mn += 10) ticks.push(`<text x="${X(mn)}" y="${H - 8}" text-anchor="middle" class="gx-l">${mn}′</text>`);
  return `<div class="gwrap"><svg viewBox="0 0 ${W} ${H}" class="gchart" data-gchart="${id}" role="img" aria-label="Gold-Vorsprung über die Spielzeit">
    <defs><clipPath id="${id}a"><rect x="0" y="0" width="${W}" height="${Y(0)}"/></clipPath><clipPath id="${id}b"><rect x="0" y="${Y(0)}" width="${W}" height="${H}"/></clipPath></defs>
    ${grid.join('')}${ticks.join('')}
    <polygon points="${area}" fill="var(--radiant)" opacity=".22" clip-path="url(#${id}a)"/><polygon points="${area}" fill="var(--dire)" opacity=".22" clip-path="url(#${id}b)"/>
    <polyline points="${pts}" fill="none" stroke="var(--radiant)" stroke-width="2" stroke-linejoin="round" clip-path="url(#${id}a)"/>
    <polyline points="${pts}" fill="none" stroke="var(--dire)" stroke-width="2" stroke-linejoin="round" clip-path="url(#${id}b)"/>
    <text x="${L + 8}" y="${T + 12}" class="gx-n">▲ ${esc(rt.name)} vorne (Radiant)</text><text x="${L + 8}" y="${H - B - 8}" class="gx-n">▼ ${esc(dt.name)} vorne (Dire)</text>
    <line class="gx-c" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/><circle class="gx-d" r="5" style="display:none"/>
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="gx-hit"/></svg><div class="gtip" style="display:none"></div></div>`;
}

function gameDetail(d, gi) {
  const rt = odTeam(d.radiant_team, 'Radiant'), dt = odTeam(d.dire_team, 'Dire');
  const win = d.radiant_win ? rt : dt;
  const sum = `<div class="row" style="flex-wrap:wrap;gap:8px 14px;padding:14px 16px;font-size:14px">
      <span class="pill ${d.radiant_win ? 'teal' : 'loss'}">Sieg ${esc(win.name)}</span>
      <span>Kills <b class="rad">${d.radiant_score}</b> : <b class="dire">${d.dire_score}</b></span>
      <span class="dim">Dauer ${mins(d.duration)}</span><span class="dim">${dshort(d.start_time)} ${hm(d.start_time)}</span>
      <a href="https://www.opendota.com/matches/${esc(d.match_id)}" target="_blank" rel="noopener" style="margin-left:auto">OpenDota ›</a></div>`;
  const pb = (d.picks_bans || []).slice().sort((a, b) => a.order - b.order);
  const draft = side => {
    const t = side ? dt : rt, mine = pb.filter(x => x.team === side);
    return `<div class="draft"><div class="draft-t"><span class="${side ? 'dire' : 'rad'}">${side ? 'Dire' : 'Radiant'}</span> · <b>${esc(t.name)}</b></div>
      <div class="draft-h"><span class="draft-l">Picks</span>${mine.filter(x => x.is_pick).map(x => `<span class="dh">${heroImg(x.hero_id, 72)}<span>${esc(heroName(x.hero_id))}</span></span>`).join('')}</div>
      ${mine.some(x => !x.is_pick) ? `<div class="draft-h bans"><span class="draft-l">Bans</span>${mine.filter(x => !x.is_pick).map(x => `<span class="dh ban" title="${esc(heroName(x.hero_id))}">${heroImg(x.hero_id, 46)}</span>`).join('')}</div>` : ''}</div>`;
  };
  const k = n => n >= 1000 ? f1(n / 1000) + 'k' : String(n || 0);
  const st = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
  const board = side => {
    const t = side ? dt : rt, won = d.radiant_win === !side;
    const ps = (d.players || []).filter(p => (p.player_slot < 128) === !side);
    const rows = ps.map(p => `<div class="prow">
      <div class="prow-h">${heroImg(p.hero_id, 80)}
        <span style="flex:1;min-width:140px">${p.account_id ? `<a class="pname" href="#/spieler/${esc(p.account_id)}">${esc(p.name || p.personaname || 'Spieler')}</a>` : `<span class="pname">${esc(p.name || p.personaname || 'Spieler')}</span>`}
          <div class="dim" style="font-size:13px">${esc(heroName(p.hero_id))} · Level ${p.level || '?'}</div></span>
        <span class="kda-big"><i class="k">${p.kills}</i> / <i class="d">${p.deaths}</i> / ${p.assists}</span></div>
      <div class="items">${[0, 1, 2, 3, 4, 5].map(i => itemImg(p['item_' + i])).join('')}<span class="it-gap"></span>${itemImg(p.item_neutral, 'nt')}
        ${[0, 1, 2].some(i => p['backpack_' + i]) ? `<span class="it-gap"></span>${[0, 1, 2].map(i => itemImg(p['backpack_' + i], 'bp')).join('')}` : ''}</div>
      <div class="pstats">${st('LH / DN', `${p.last_hits} / ${p.denies}`)}${st('GPM', p.gold_per_min)}${st('XPM', p.xp_per_min)}${st('Net Worth', k(p.net_worth))}
        ${st('Schaden', k(p.hero_damage))}${st('Türme', k(p.tower_damage))}${st('Heilung', k(p.hero_healing))}</div></div>`).join('');
    return card(`<span class="${side ? 'dire' : 'rad'}">${side ? 'Dire' : 'Radiant'}</span> · ${esc(t.name)}`, rows, won ? '<span class="pill teal">Sieg</span>' : '<span class="pill loss">Niederlage</span>');
  };
  return card(`Spiel ${gi + 1}`, sum) + '<div style="height:14px"></div>'
    + (pb.length ? card('Draft', draft(0) + draft(1)) + '<div style="height:14px"></div>' : '')
    + card('Gold-Vorsprung', goldChart(d, rt, dt), 'über die Spielzeit') + '<div style="height:14px"></div>'
    + board(0) + '<div style="height:14px"></div>' + board(1);
}

function viewGame(arg) {
  const m = (DATA.matches || []).find(x => x.id === arg);
  if (!m) { curTitle = 'Spiel'; liveStop(); return card('Spiel', '<div class="empty">Dieses Spiel ist nicht (mehr) im Spielplan.</div>'); }
  const [A, B] = m.teams, done = m.state === 'done', live = m.state === 'live';
  curTitle = `${A.short || A.name} vs ${B.short || B.name}`;
  const t = tourOf(m), tour = t.main || m.tour;
  const side = (x, i) => {
    const lost = done && m.win !== null && m.win !== i;
    const inner = `${tlogo(x, 64)}<b>${esc(x.name)}</b>`;
    return real(x.name) ? `<a href="${teamHref(x)}" class="gm-team" style="${lost ? 'opacity:.55' : ''}">${inner}<span class="dim" style="font-size:12px">Teamseite ›</span></a>` : `<span class="gm-team">${inner}</span>`;
  };
  const score = done || live || A.score || B.score ? `${esc(A.score || '0')} : ${esc(B.score || '0')}` : 'vs';
  const status = live ? '<span class="pill live">LIVE</span>' : m.state === 'pending' ? '<span class="pill">Ergebnis folgt</span>' : done ? '<span class="pill">beendet</span>' : '<span class="pill">kommt</span>';
  let out = `<section class="card" style="margin-bottom:14px">
    <div class="row dim" style="flex-wrap:wrap;gap:8px 12px;padding:12px 16px 0;font-size:13px">${status}
      <a href="${tourHref(tour)}">${esc(m.tourName || t.name || m.tour)}</a>${tierPill(m.tier)}${m.bo ? `<span>Bo${m.bo}</span>` : ''}<span>${esc(whenTs(m.ts))}</span>
      ${m.stream && !done ? `<a href="${esc(m.stream)}" target="_blank" rel="noopener" style="margin-left:auto">▶ Stream</a>` : ''}</div>
    <div class="gm-head">${side(A, 0)}<div class="gm-score">${score}</div>${side(B, 1)}</div></section>`;

  if (live) {
    liveStart();
    const g = (LV.games || []).find(x => !x.deactivate_time && schedFor(x) === m);
    if (g) out += liveCard(g);
  } else liveStop();

  const S = seriesGames(m);
  if (!S) out += card('Spiele', '<div class="empty">OpenDota kennt diese Teams nicht unter ihrem Namen — keine Spielstatistik.</div>');
  else if (!S.data) out += loadingCard('Spiele', S);
  else {
    const gs = S.data.games;
    const winName = g => (g.radiant === g.radiant_win ? S.data.base : S.data.other);
    if (!gs.length) {
      out += card('Spiele', `<div class="empty">${m.state === 'upcoming' ? 'Noch nicht gespielt — unten der direkte Vergleich.' : live ? 'Das erste Spiel läuft noch — die Statistik kommt, sobald es vorbei ist (OpenDota braucht ein paar Minuten).' : 'OpenDota hat zu dieser Serie (noch) keine Spiele.'}</div>`);
    } else {
      const gi = Math.min(GI[m.id] ?? gs.length - 1, gs.length - 1);
      const chips = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">${gs.map((g, i) => {
        const w = winName(g);
        return `<button class="chip ${i === gi ? 'on' : ''}" data-gi="${i}" data-gm="${esc(m.id)}">Spiel ${i + 1} · ${esc(w.short || w.name)}</button>`;
      }).join('')}${live ? '<span class="dim" style="font-size:12px">laufende Spiele erscheinen hier, wenn sie vorbei sind</span>' : ''}</div>`;
      const md = matchData(gs[gi].match_id);
      out += chips + (md.data ? gameDetail(md.data, gi) : loadingCard(`Spiel ${gi + 1}`, md));
    }
    if (m.state === 'upcoming' || !gs.length) {
      const h = S.data.h2h;
      out += '<div style="height:14px"></div>' + card('Direkter Vergleich', h.length ? `<table class="tight"><tbody>${h.map(g => {
        const w = winName(g);
        return `<tr><td class="dim" style="white-space:nowrap">${dshort(g.start_time)}${new Date(g.start_time * 1000).getFullYear() % 100}</td>
          <td class="fill"><b>${esc(w.name)}</b> gewinnt<div class="dim" style="font-size:12px">${esc(g.league_name || '')}</div></td>
          <td><a href="https://www.opendota.com/matches/${esc(g.match_id)}" target="_blank" rel="noopener" class="dim">›</a></td></tr>`;
      }).join('')}</tbody></table>` : '<div class="empty">Keine früheren Spiele gegeneinander bei OpenDota.</div>', 'einzelne Spiele');
    }
  }
  return out;
}

// ── Tournament page (#/turnier/<page>): bracket, standings, placements ───
let TJ = null, tjLoading = false, tjAt = 0, TOURS_ALL = false;
async function loadTours() {
  if (tjLoading || (TJ && Date.now() - tjAt < 10 * 60e3)) return;
  tjLoading = true;
  const d = await U.getJson('data/tours.json', true);
  tjLoading = false; tjAt = Date.now();
  TJ = d || { history: [], details: {} };
  render();
}
// the schedule match a bracket box stands for
function schedMatch(mt) {
  const [x, y] = mt.teams;
  return (DATA.matches || []).find(m => (mt.id && m.id === mt.id)
    || (x && y && real(x.name) && real(y.name) && mt.ts && Math.abs(m.ts - mt.ts) < 6 * 3600
      && m.teams.some(t => t.name === x.name) && m.teams.some(t => t.name === y.name))) || null;
}
function bracketView(b) {
  const box = mt => {
    const [x = {}, y = {}] = mt.teams, sm = schedMatch(mt), decided = x.win || y.win;
    const row = tm => `<div class="bk-t ${tm.win ? 'win' : decided ? 'lose' : ''}">${real(tm.name) ? tlogo(tm, 22) : '<span class="bk-ph"></span>'}<span class="bk-n">${esc(tm.name || 'TBD')}</span><b class="bk-s">${esc(tm.score || '')}</b></div>`;
    const when = !decided && mt.ts ? `<div class="bk-d">${esc(whenTs(mt.ts))}</div>` : '';
    return sm ? `<a class="bk-m" href="${gameHref(sm)}">${row(x)}${row(y)}${when}</a>` : `<div class="bk-m">${row(x)}${row(y)}${when}</div>`;
  };
  const lane = (title, rounds) => rounds && rounds.length ? `<div class="bk-lane">${title ? `<div class="bk-lt">${title}</div>` : ''}<div class="bk-cols">${rounds.map(r =>
    `<div class="bk-col"><div class="bk-rn">${esc(r.name)}</div><div class="bk-ms">${r.matches.map(box).join('')}</div></div>`).join('')}</div></div>` : '';
  const dbl = b.lower && b.lower.length;
  return card('Bracket', lane(dbl ? 'Upper Bracket' : '', b.upper) + lane('Lower Bracket', b.lower) + lane('Finale', b.final), 'Tippen = Spielstatistik');
}
function standingsView(s, i) {
  return card(i ? `Tabelle ${i + 1}` : 'Gruppenphase', `<div style="overflow-x:auto"><table class="tight"><thead><tr><th>#</th><th>Team</th>${s.cols.map((c, j) => `<th class="num ${j > 1 ? 'hide-s' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${s.rows.map(r =>
    `<tr><td class="dim">${esc(r.place)}</td><td class="fill"><a class="row" href="${teamHref(r)}" style="gap:8px;color:inherit">${tlogo(r, 22)}<b>${esc(r.name)}</b></a></td>${r.vals.map((v, j) => `<td class="num ${j > 1 ? 'hide-s' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
}
function placesView(ps) {
  let last = '';
  return card('Platzierungen', `<table class="tight"><tbody>${ps.map(p => {
    const first = p.place !== last; last = p.place;
    const medal = /^1\b/.test(p.place) ? 'gold' : /^2\b/.test(p.place) ? 'silver' : '';
    return `<tr><td style="white-space:nowrap">${first ? `<span class="pill ${medal}">${esc(p.place)}.</span>` : ''}</td>
      <td class="fill"><a class="row" href="${teamHref(p)}" style="gap:8px;color:inherit">${tlogo(p, 22)}<b>${esc(p.name)}</b></a></td><td class="num dim">${first ? esc(p.prize) : ''}</td></tr>`;
  }).join('')}</tbody></table>`, 'Preisgeld');
}
function viewTour(page) {
  if (!TJ) loadTours();
  const h = TJ && (TJ.history || []).find(x => x.page === page);
  const sub = Object.entries(DATA.tournaments || {}).filter(([k, t]) => (t.main || k) === page).map(([, t]) => t);
  const t0 = (DATA.tournaments || {})[page] || sub[0] || {};
  const name = t0.name || (h && h.name) || page.replace(/\//g, ' ');
  curTitle = name;
  const tier = t0.tier ?? (h && h.tier), start = t0.start || (h && h.start), end = t0.end || (h && h.end), prize = t0.prize || (h && h.prize);
  const det = TJ && (TJ.details || {})[page];
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
  let out = `<section class="card" style="margin-bottom:14px"><div style="padding:14px 16px">
    <div class="row" style="flex-wrap:wrap;gap:8px 12px;font-size:14px">${tierPill(tier)}<span>${dmy(start)} – ${dmy(end)}</span>${prize ? `<span>${usd(prize)} Preisgeld</span>` : ''}
      ${start && start > today ? '<span class="pill">kommt</span>' : end && end < today ? '<span class="pill">vorbei</span>' : '<span class="pill teal">läuft</span>'}</div>
    <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">
      ${sub.length ? `<button class="btn sm" data-tplan="${esc(page)}">Spiele im Spielplan</button>` : ''}
      <a class="btn sm" href="${esc(lpLink(page))}" target="_blank" rel="noopener">Liquipedia ›</a></div></div>
    ${h && h.winner ? `<div class="champ">${tlogo(h.winner, 56)}<div style="flex:1;min-width:0"><div class="eyebrow">Sieger</div>
      <a href="${teamHref(h.winner)}" style="color:inherit;font-size:22px;font-weight:800">${esc(h.winner.name)}</a>
      ${h.runner ? `<div class="dim" style="font-size:13px">Finale gegen <a href="${teamHref(h.runner)}" style="color:inherit">${esc(h.runner.name)}</a></div>` : ''}</div></div>` : ''}</section>`;
  const ms = (DATA.matches || []).filter(m => (tourOf(m).main || m.tour) === page);
  const next = ms.filter(m => m.state === 'live' || m.state === 'upcoming').slice(0, 8);
  const last = ms.filter(m => m.state === 'done' || m.state === 'pending').sort((a, b) => b.ts - a.ts).slice(0, 8);
  if (next.length) out += byDay(next, 'Nächste Spiele', null) + '<div style="height:14px"></div>';
  if (det && det.brackets) out += det.brackets.map(bracketView).join('<div style="height:14px"></div>') + '<div style="height:14px"></div>';
  if (det && det.standings) out += det.standings.map(standingsView).join('<div style="height:14px"></div>') + '<div style="height:14px"></div>';
  if (last.length) out += byDay(last, 'Letzte Ergebnisse', null) + '<div style="height:14px"></div>';
  if (det && det.places && det.places.length) out += placesView(det.places);
  if (!det) out += card('Bracket', `<div class="empty">${!TJ ? 'lädt …' : start && start > today ? 'Bracket und Tabellen erscheinen, sobald das Turnier läuft.'
    : `Bracket und Tabellen für dieses Turnier werden nach und nach geladen (ein paar Turniere pro Datenlauf, alle 30 min). Bis dahin: <a href="${esc(lpLink(page))}" target="_blank" rel="noopener">Liquipedia ›</a>`}</div>`);
  return out;
}

const TITLES = { live: 'Live', plan: 'Spielplan', teams: 'Teams', tours: 'Turniere', transfers: 'Transfers', news: 'News' };
function view(tab, arg) {
  ui.tab = tab;
  curKeys = new Set();
  if (tab !== 'live' && tab !== 'game') liveStop();
  if (!DATA) { load(); return '<div class="empty">lädt …</div>'; }
  if (Date.now() - loadedAt > 10 * 60e3) load(true);
  else normalize();
  let head = pageHead('Dota 2 Pro-Szene', TITLES[ui.tab] || 'Spielplan');
  if (DATA.missing) return head + card('Dota 2', '<div class="empty">Noch keine Daten — sie kommen mit dem nächsten Lauf (alle 30 Minuten).</div>');
  let body;
  if (ui.tab === 'team' || ui.tab === 'player') {
    body = ui.tab === 'team' ? viewTeam(arg) : viewPlayer(arg);
    head = pageHead('<a href="#/teams">‹ Alle Teams</a>', esc(curTitle));
  }
  else if (ui.tab === 'game') { body = viewGame(arg); head = pageHead('<a href="#/">‹ Spielplan</a>', esc(curTitle)); }
  else if (ui.tab === 'tour') { body = viewTour(arg); head = pageHead('<a href="#/turniere">‹ Turniere</a>', esc(curTitle)); }
  else if (ui.tab === 'live') body = viewLive();
  else if (ui.tab === 'teams') body = viewTeams();
  else if (ui.tab === 'tours') body = viewTours();
  else if (ui.tab === 'transfers') body = viewTransfers();
  else if (ui.tab === 'news') body = viewNews();
  else body = viewPlan();
  const when = DATA.updated ? new Date(DATA.updated).toLocaleString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return head + body + `<div class="dim" style="font-size:12px;margin-top:14px">Daten: <a href="https://liquipedia.net/dota2/" target="_blank" rel="noopener">Liquipedia</a> (CC BY-SA 3.0), Steam und OpenDota · Stand ${esc(when)} · Zeiten in deutscher Zeit</div>`;
}

// ── calendar export ──────────────────────────────────────────────────────
function exportIcs() {
  const list = matchesFiltered(['upcoming']);
  if (!list.length) { toast('Keine kommenden Spiele in dieser Auswahl.'); return; }
  const f = ts => new Date(ts * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const escI = s => String(s).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dota 2 Hub//DE', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Dota 2'];
  const stamp = f(Date.now() / 1000);
  for (const m of list) {
    const hours = m.bo ? Math.max(1, m.bo) : 2;
    lines.push('BEGIN:VEVENT', `UID:dota-${m.id}@dota-hub`, `DTSTAMP:${stamp}`, `DTSTART:${f(m.ts)}`, `DTEND:${f(m.ts + hours * 3600)}`,
      `SUMMARY:${escI(`${m.teams[0].name} vs ${m.teams[1].name}${m.bo ? ' (Bo' + m.bo + ')' : ''}`)}`,
      `DESCRIPTION:${escI((m.tourName || m.tour) + (m.stream ? '\nStream: ' + m.stream : ''))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  a.download = 'dota2-spielplan.ics';
  document.body.appendChild(a); a.click(); a.remove();
  toast(`${list.length} Spiele exportiert.`);
}

function bind() {
  const re = () => { save(); render(); };
  document.querySelectorAll('[data-dtier]').forEach(b => b.onclick = () => { ui.tier = b.dataset.dtier; ui.tour = ''; re(); });
  document.querySelectorAll('[data-dhref]').forEach(b => b.onclick = e => { if (e.target.closest('a')) return; location.hash = b.dataset.dhref; });
  document.querySelectorAll('[data-tplan]').forEach(b => b.onclick = () => { ui.tour = b.dataset.tplan; save(); location.hash = '#/'; });
  document.querySelectorAll('[data-gi]').forEach(b => b.onclick = () => { GI[b.dataset.gm] = +b.dataset.gi; render(); });
  document.querySelectorAll('[data-gchart]').forEach(bindChart);
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  document.querySelectorAll('[data-ltier]').forEach(b => b.onclick = () => { ui.tier = b.dataset.ltier; LV.all = false; re(); });
  on('lAll', 'onclick', () => { LV.all = !LV.all; render(); });
  on('lRefresh', 'onclick', () => pollLive(true));
  on('dTeam', 'onchange', e => { ui.team = e.target.value; re(); });
  on('dFav', 'onclick', () => { if (isFav(ui.team)) favs.delete(ui.team); else favs.add(ui.team); if (!favs.size) ui.favOnly = false; re(); });
  on('dFavOnly', 'onclick', () => { ui.favOnly = !ui.favOnly; re(); });
  on('dTourClear', 'onclick', () => { ui.tour = ''; re(); });
  on('dIcs', 'onclick', exportIcs);
  on('dMoreRes', 'onclick', () => { RES_ALL = true; render(); });
  on('dToursAll', 'onclick', () => { TOURS_ALL = true; render(); });
  on('dJumpRes', 'onclick', e => { e.preventDefault(); const el = $('dota-res'); if (el) el.scrollIntoView({ behavior: 'smooth' }); });
  on('tFav', 'onclick', e => { const n = e.target.dataset.name; if (isFav(n)) favs.delete(n); else favs.add(n); re(); });
  on('tSearch', 'oninput', e => { const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('[data-tname]').forEach(r => { r.style.display = !q || r.dataset.tname.includes(q) ? '' : 'none'; }); });
  on('dJump', 'onclick', e => { e.preventDefault(); const el = $('dota-next'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
}

// gold graph: crosshair + tooltip under the pointer (mouse and touch)
function bindChart(svg) {
  const c = CH[svg.dataset.gchart]; if (!c) return;
  const tip = svg.parentNode.querySelector('.gtip'), cx = svg.querySelector('.gx-c'), dot = svg.querySelector('.gx-d');
  const show = ev => {
    const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * c.W / r.width;
    const i = Math.max(0, Math.min(c.g.length - 1, Math.round((x - c.L) / ((c.W - c.L - c.R) / (c.g.length - 1)))));
    const v = c.g[i], xv = c.xp[i];
    cx.setAttribute('x1', c.X(i)); cx.setAttribute('x2', c.X(i)); cx.style.display = '';
    dot.setAttribute('cx', c.X(i)); dot.setAttribute('cy', c.Y(v)); dot.style.display = '';
    const lead = (n, what) => n ? `+${kgold(n)} ${what} ${esc(n > 0 ? c.rn : c.dn)}` : `${what} gleich`;
    tip.innerHTML = `<b>Minute ${i}</b><br>${lead(v, 'Gold')}${xv !== undefined ? '<br>' + lead(xv, 'XP') : ''}`;
    tip.style.display = '';
    const px = c.X(i) * r.width / c.W;
    tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, px + 12)) + 'px';
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => { tip.style.display = 'none'; cx.style.display = 'none'; dot.style.display = 'none'; });
}

// a live Tier 1-2 match right now (for the dot in the menu)
function liveNow() {
  if (LV.games) return LV.games.some(g => !g.deactivate_time && schedFor(g) && tierOk(schedFor(g).tier));
  return !!DATA && (DATA.matches || []).some(m => m.state === 'live' && tierOk(m.tier));
}

function updated() { return DATA && DATA.updated; }

return { view, bind, load, liveNow, updated, title };
};
