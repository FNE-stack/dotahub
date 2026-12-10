// ═══════════════════════════════════════════════════════════════════════════
// Dota 2 Hub: the five pages (schedule, results, tournaments, transfers, news).
//
// Schedule (with live matches and stream links), results, tournaments,
// transfers and Valve's official news, from data/dota/dota.json
// (scripts/fetch_dota.py: Liquipedia + Steam, every 2 h). Teams you follow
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

// The data is a snapshot from the last run (every 2 h), so "live" and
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
const tierPill = t => t ? `<span class="pill ${t === 1 ? 'gold' : t === 2 ? 'teal' : ''}" style="font-size:10px">${TIER_LABEL[t] || 'Tier ' + t}</span>` : '';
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
    const name = `<b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${star}${t.short && t.short !== t.name
      ? `<span class="hide-s">${long}</span><span class="only-s">${esc(t.short)}</span>` : long}</b>`;
    const attrs = real(t.name) ? `data-dteam="${esc(t.name)}" title="${esc(t.name)}" style="cursor:pointer;` : 'style="';
    return `<span class="row" ${attrs}flex:1;gap:8px;min-width:0;${right ? 'justify-content:flex-end;' : ''}${lost ? 'opacity:.5' : ''}">${right ? name + tlogo(t, 24) : tlogo(t, 24) + name}</span>`;
  };
  const mid = m.state === 'pending' ? '<span class="dim" style="font-size:11px">Ergebnis folgt</span>' : done ? `<b>${esc(a.score || '0')}:${esc(b.score || '0')}</b>`
    : live ? `<span class="pill live">LIVE${a.score || b.score ? ` ${esc(a.score || '0')}:${esc(b.score || '0')}` : ''}</span>`
    : `<span class="dim">${m.bo ? 'Bo' + m.bo : 'vs'}</span>`;
  const t = tourOf(m);
  const sub = `<div class="row dim" style="gap:6px;font-size:11px;padding:0 16px 8px 72px;margin-top:-4px;flex-wrap:wrap">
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
      <td class="fill"><b>${esc(g.name || g.key)}</b>${g.type ? ` <span class="dim" style="font-size:11px">${esc(g.type)}</span>` : ''}<div class="dim" style="font-size:11px">${dmy(g.start)} – ${dmy(g.end)}${g.up ? ` · ${g.up} Spiele offen` : ''}</div></td>
      <td>${tierPill(g.tier)}</td><td class="num hide-s">${usd(g.prize)}</td><td>${lab[status(g)]}</td>
      <td class="hide-s" style="white-space:nowrap"><a href="${esc(lpLink(g.key))}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Liquipedia ›</a></td></tr>`).join('');
  const tierRow = `<div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:14px">${[['1', 'Tier 1'], ['12', 'Tier 1–2'], ['all', 'Alle']].map(([k, l]) => `<button class="chip ${ui.tier === k ? 'on' : ''}" data-dtier="${k}">${l}</button>`).join('')}</div>`;
  return tierRow + card('Turniere', rows ? `<table class="tight"><thead><tr><th>Turnier</th><th>Stufe</th><th class="num hide-s">Preisgeld</th><th></th><th class="hide-s"></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">Keine Turniere für diese Auswahl.</div>',
    'Tippen = Spiele dieses Turniers');
}
function viewTransfers() {
  const list = (DATA.transfers || []).filter(t => !ui.favOnly || isFav(t.from.name) || isFav(t.to.name));
  const team = (t, fallback) => t.name ? `<span class="row" style="gap:6px;display:inline-flex">${tlogo(t, 18)}<b>${esc(t.name)}</b>${t.note ? ` <span class="dim">(${esc(t.note)})</span>` : ''}</span>` : `<span class="dim">${fallback}</span>`;
  const rows = list.map(t => {
    const hl = isFav(t.from.name) || isFav(t.to.name);
    return `<div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line);gap:10px;flex-wrap:wrap;${hl ? 'background:var(--gold-soft);' : ''}">
      <span class="dim" style="width:52px;font-variant-numeric:tabular-nums">${dmy(t.date)}</span>
      <span style="flex:1;min-width:200px"><b>${t.players.map(esc).join(', ')}</b><div style="margin-top:4px;font-size:13px" class="row">${team(t.from, 'ohne Team')} <span class="dim" style="margin:0 6px">→</span> ${team(t.to, 'ohne Team')}</div></span>
      ${t.ref ? `<a href="${esc(t.ref)}" target="_blank" rel="noopener" class="dim" style="font-size:12px">Quelle ›</a>` : ''}</div>`;
  }).join('');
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

const TITLES = { plan: 'Spielplan', results: 'Ergebnisse', tours: 'Turniere', transfers: 'Transfers', news: 'News' };
function view(tab) {
  ui.tab = tab;
  if (!DATA) { load(); return '<div class="empty">lädt …</div>'; }
  if (Date.now() - loadedAt > 10 * 60e3) load(true);
  else normalize();
  const liveN = (DATA.matches || []).filter(m => m.state === 'live' && tierOk(m.tier)).length;
  const tabs = [['plan', 'Spielplan' + (liveN ? ' <span class="live-dot"></span>' : '')], ['results', 'Ergebnisse'], ['tours', 'Turniere'], ['transfers', 'Transfers'], ['news', 'News']];
  void tabs;
  const head = pageHead('Dota 2 Pro-Szene', TITLES[ui.tab] || 'Spielplan');
  if (DATA.missing) return head + card('Dota 2', '<div class="empty">Noch keine Daten — sie kommen mit dem nächsten Stats-Lauf (alle 2 Stunden).</div>');
  let body;
  if (ui.tab === 'results') body = viewResults();
  else if (ui.tab === 'tours') body = viewTours();
  else if (ui.tab === 'transfers') body = viewTransfers();
  else if (ui.tab === 'news') body = viewNews();
  else body = viewPlan();
  const when = DATA.updated ? new Date(DATA.updated).toLocaleString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return head + body + `<div class="dim" style="font-size:11px;margin-top:14px">Daten: <a href="https://liquipedia.net/dota2/" target="_blank" rel="noopener">Liquipedia</a> (CC BY-SA 3.0), Steam und OpenDota · Stand ${esc(when)} · Zeiten in deutscher Zeit</div>`;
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
  document.querySelectorAll('[data-dteam]').forEach(b => b.onclick = () => { ui.team = ui.team === b.dataset.dteam ? '' : b.dataset.dteam; re(); scrollTo(0, 0); });
  document.querySelectorAll('[data-dtour]').forEach(b => b.onclick = () => { ui.tour = b.dataset.dtour; save(); if (ui.tab === 'tours') location.hash = '#/'; else render(); scrollTo(0, 0); });
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  on('dTeam', 'onchange', e => { ui.team = e.target.value; re(); });
  on('dFav', 'onclick', () => { if (isFav(ui.team)) favs.delete(ui.team); else favs.add(ui.team); if (!favs.size) ui.favOnly = false; re(); });
  on('dFavOnly', 'onclick', () => { ui.favOnly = !ui.favOnly; re(); });
  on('dTourClear', 'onclick', () => { ui.tour = ''; re(); });
  on('dIcs', 'onclick', exportIcs);
  on('dJump', 'onclick', e => { e.preventDefault(); const el = $('dota-next'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
}

// a live Tier 1-2 match right now (for the dot in the menu)
function liveNow() { return !!DATA && (DATA.matches || []).some(m => m.state === 'live' && (m.tier === 1 || m.tier === 2)); }

function updated() { return DATA && DATA.updated; }

return { view, bind, load, liveNow, updated };
};
