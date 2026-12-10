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
    const name = `<b style="overflow-wrap:anywhere;line-height:1.2;${right ? 'text-align:right' : ''}">${star}${t.short && t.short !== t.name
      ? `<span class="hide-s">${long}</span><span class="only-s">${esc(t.short)}</span>` : long}</b>`;
    const attrs = real(t.name) ? `data-dhref="${teamHref(t)}" title="${esc(t.name)} – Teamseite" style="cursor:pointer;` : 'style="';
    return `<span class="row" ${attrs}flex:1;gap:8px;min-width:0;${right ? 'justify-content:flex-end;' : ''}${lost ? 'opacity:.5' : ''}">${right ? name + tlogo(t, 24) : tlogo(t, 24) + name}</span>`;
  };
  const mid = m.state === 'pending' ? '<span class="dim" style="font-size:12px">Ergebnis folgt</span>' : done ? `<b>${esc(a.score || '0')}:${esc(b.score || '0')}</b>`
    : live ? `<span class="pill live">LIVE${a.score || b.score ? ` ${esc(a.score || '0')}:${esc(b.score || '0')}` : ''}</span>`
    : `<span class="dim">${m.bo ? 'Bo' + m.bo : 'vs'}</span>`;
  const t = tourOf(m);
  const sub = `<div class="row dim" style="gap:6px;font-size:12px;padding:0 16px 8px 72px;margin-top:-4px;flex-wrap:wrap">
    ${m.tourIcon ? `<img src="${esc(m.tourIcon)}" alt="" style="height:12px;width:auto" loading="lazy">` : ''}
    <span data-dtour="${esc(t.main || m.tour)}" style="cursor:pointer">${esc(m.tourName || t.name || m.tour)}</span>${tierPill(m.tier)}
    ${m.stream && !done ? `<a href="${esc(m.stream)}" target="_blank" rel="noopener" style="margin-left:auto">▶ Stream</a>` : ''}</div>`;
  return `<div ${opts && opts.id ? `id="${opts.id}"` : ''} style="border-bottom:1px solid var(--line);${live ? 'background:rgba(255,46,59,.07);' : opts && opts.next ? 'background:var(--teal-soft);' : hl ? 'background:var(--gold-soft);' : ''}">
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
    </div>`;
}

// ── tabs ─────────────────────────────────────────────────────────────────
function viewPlan() {
  const list = matchesFiltered(['live', 'upcoming']);
  const next = list.find(m => m.state === 'upcoming');
  const live = list.filter(m => m.state === 'live');
  if (!list.length) return tools(false) + card('Spielplan', `<div class="empty">${filtersOn() ? 'Keine Spiele für diese Auswahl.' : 'Gerade keine angesetzten Spiele.'}</div>`);
  return tools(true) + (live.length ? byDay(live, '<span class="live-dot"></span> Läuft gerade', null) + '<div style="height:14px"></div>' : '')
    + byDay(list.filter(m => m.state === 'upcoming'), 'Kommende Spiele', next && next.id);
}
function viewResults() {
  const list = matchesFiltered(['done', 'pending']).sort((a, b) => b.ts - a.ts);
  if (!list.length) return tools(false) + card('Ergebnisse', `<div class="empty">${filtersOn() ? 'Keine Ergebnisse für diese Auswahl.' : 'Noch keine Ergebnisse gesammelt.'}</div>`);
  return tools(false) + byDay(list, 'Ergebnisse', null);
}
function filtersOn() { return ui.team || ui.favOnly || ui.tour || ui.tier !== 'all'; }
function viewTours() {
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
  const all = [...groups.values()].filter(g => tierOk(g.tier));
  const status = g => g.live ? 'live' : g.start && g.start > today ? 'soon' : g.end && g.end < today ? 'done' : 'on';
  const order = { live: 0, on: 1, soon: 2, done: 3 };
  all.sort((a, b) => order[status(a)] - order[status(b)] || (a.tier || 9) - (b.tier || 9) || a.start.localeCompare(b.start));
  const lab = { live: '<span class="pill live">LIVE</span>', on: '<span class="pill teal">läuft</span>', soon: '<span class="pill">kommt</span>', done: '<span class="pill" style="opacity:.6">vorbei</span>' };
  const rows = all.map(g => `<tr class="click" data-dtour="${esc(g.key)}">
      <td class="fill"><b>${esc(g.name || g.key)}</b>${g.type ? ` <span class="dim" style="font-size:12px">${esc(g.type)}</span>` : ''}<div class="dim" style="font-size:12px">${dmy(g.start)} – ${dmy(g.end)}${g.up ? ` · ${g.up} Spiele offen` : ''}</div></td>
      <td>${tierPill(g.tier)}</td><td class="num hide-s">${usd(g.prize)}</td><td>${lab[status(g)]}</td>
      <td class="hide-s" style="white-space:nowrap"><a href="${esc(lpLink(g.key))}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Liquipedia ›</a></td></tr>`).join('');
  const tierRow = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">${[['1', 'Tier 1'], ['12', 'Tier 1–2'], ['all', 'Alle']].map(([k, l]) => `<button class="chip ${ui.tier === k ? 'on' : ''}" data-dtier="${k}">${l}</button>`).join('')}</div>`;
  return tierRow + card('Turniere', rows ? `<table class="tight"><thead><tr><th>Turnier</th><th>Stufe</th><th class="num hide-s">Preisgeld</th><th></th><th class="hide-s"></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">Keine Turniere für diese Auswahl.</div>',
    'Tippen = Spiele dieses Turniers');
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
      ${sm && sm.stream && !ended ? `<a href="${esc(sm.stream)}" target="_blank" rel="noopener" style="margin-left:auto">▶ Stream</a>` : ''}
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
let curKey = null, curTitle = '';
function odGet(key, fetcher) {
  let e = ODC.get(key);
  if (!e) ODC.set(key, e = { at: 0, data: null, err: '', busy: false });
  if (!e.busy && Date.now() - e.at > (e.data ? OD_FRESH : e.err ? OD_RETRY : 0)) {
    e.busy = true;
    fetcher().then(d => { e.data = d; e.err = ''; }).catch(err => { e.err = err.message || 'nicht erreichbar'; })
      .finally(() => { e.at = Date.now(); e.busy = false; if (curKey === key) render(); });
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
  curKey = id ? 'team:' + id : null;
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
  curKey = 'player:' + id;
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

const TITLES = { live: 'Live', plan: 'Spielplan', results: 'Ergebnisse', teams: 'Teams', tours: 'Turniere', transfers: 'Transfers', news: 'News' };
function view(tab, arg) {
  ui.tab = tab;
  curKey = null;
  if (tab !== 'live') liveStop();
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
  else if (ui.tab === 'live') body = viewLive();
  else if (ui.tab === 'teams') body = viewTeams();
  else if (ui.tab === 'results') body = viewResults();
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
  document.querySelectorAll('[data-dtour]').forEach(b => b.onclick = () => { ui.tour = b.dataset.dtour; save(); if (ui.tab === 'tours') location.hash = '#/'; else render(); scrollTo(0, 0); });
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  document.querySelectorAll('[data-ltier]').forEach(b => b.onclick = () => { ui.tier = b.dataset.ltier; LV.all = false; re(); });
  on('lAll', 'onclick', () => { LV.all = !LV.all; render(); });
  on('lRefresh', 'onclick', () => pollLive(true));
  on('dTeam', 'onchange', e => { ui.team = e.target.value; re(); });
  on('dFav', 'onclick', () => { if (isFav(ui.team)) favs.delete(ui.team); else favs.add(ui.team); if (!favs.size) ui.favOnly = false; re(); });
  on('dFavOnly', 'onclick', () => { ui.favOnly = !ui.favOnly; re(); });
  on('dTourClear', 'onclick', () => { ui.tour = ''; re(); });
  on('dIcs', 'onclick', exportIcs);
  on('tFav', 'onclick', e => { const n = e.target.dataset.name; if (isFav(n)) favs.delete(n); else favs.add(n); re(); });
  on('tSearch', 'oninput', e => { const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('[data-tname]').forEach(r => { r.style.display = !q || r.dataset.tname.includes(q) ? '' : 'none'; }); });
  on('dJump', 'onclick', e => { e.preventDefault(); const el = $('dota-next'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
}

// a live Tier 1-2 match right now (for the dot in the menu)
function liveNow() {
  if (LV.games) return LV.games.some(g => !g.deactivate_time && schedFor(g) && tierOk(schedFor(g).tier));
  return !!DATA && (DATA.matches || []).some(m => m.state === 'live' && tierOk(m.tier));
}

function updated() { return DATA && DATA.updated; }

return { view, bind, load, liveNow, updated, title };
};
