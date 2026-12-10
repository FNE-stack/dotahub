// Dota 2 Hub - the page shell: menu, routes, helpers. The pages themselves
// are in dota-ui.js, the data in data/dota.json (scripts/fetch_dota.py).
(function () {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const card = (title, body, right) => `<section class="card"><div class="card-h"><h2>${title}</h2>${right ? `<span class="r">${right}</span>` : ''}</div>${body}</section>`;
const pageHead = (eyebrow, title, right) => `<div class="row" style="justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:12px"><div><div class="eyebrow">${eyebrow}</div><h1 style="font-size:40px">${title}</h1></div>${right || ''}</div>`;
async function getJson(p, optional) {
  try {
    // minute-granular cache-bust: fresh commits show up without a hard reload
    const r = await fetch(p + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
    if (!r.ok) throw new Error(p + ' ' + r.status);
    return await r.json();
  } catch (e) { if (optional) return null; throw e; }
}
function toast(html) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div>${html}</div>`;
  $('toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, 4000);
}

const ICONS = {
  live: '<circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4M3.5 3.5a12 12 0 0 0 0 17M20.5 3.5a12 12 0 0 1 0 17"/>',
  plan: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  results: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  tours: '<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6"/>',
  transfers: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  teams: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M16 4.6a3.2 3.2 0 0 1 0 6.3M18 14a6 6 0 0 1 3 6"/>',
  news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${ICONS[n]}</svg>`;
// [route, tab, menu label, phone label] - results are part of the Spielplan
const ROUTES = [['/live', 'live', 'Live', 'Live'], ['/', 'plan', 'Spielplan', 'Spielplan'],
  ['/teams', 'teams', 'Teams', 'Teams'], ['/turniere', 'tours', 'Turniere', 'Turniere'], ['/transfers', 'transfers', 'Transfers', 'Wechsel'], ['/news', 'news', 'News', 'News']];
const path = () => ((location.hash || '#/').replace(/^#/, '').split('?')[0]) || '/';

const DT = window.DotaInit({ U: { getJson }, esc, card, pageHead, render: () => render(), toast });
let routeKey = null;
function render() {
  const p = path();
  if (p === '/ergebnisse') { location.replace('#/'); return; }   // old tab, now part of the Spielplan
  // pages below a tab: #/team/<id>, #/spieler/<id> (Teams), #/spiel/<id> (Spielplan), #/turnier/<page> (Turniere)
  const sub = p.match(/^\/(team|spieler|spiel|turnier)\/(.+)$/);
  const PARENT = { team: 'teams', spieler: 'teams', spiel: 'plan', turnier: 'tours' };
  const TAB = { team: 'team', spieler: 'player', spiel: 'game', turnier: 'tour' };
  const r = sub ? ROUTES.find(x => x[1] === PARENT[sub[1]]) : ROUTES.find(x => x[0] === p) || ROUTES[1];   // unknown -> Spielplan
  const live = DT.liveNow() ? '<span class="live-dot"></span>' : '';
  const items = ROUTES.map(([h, k, l, sl]) => [`#${h}`, l + (k === 'live' ? live : ''), k, h === r[0], sl + (k === 'live' ? live : '')]);
  $('nav').innerHTML = items.map(([h, l, , on]) => `<a href="${h}" class="${on ? 'on' : ''}">${l}</a>`).join('');
  $('tabbar').innerHTML = items.map(([h, , k, on, sl]) => `<a href="${h}" class="${on ? 'on' : ''}">${icon(k)}${sl}</a>`).join('');
  $('view').innerHTML = sub ? DT.view(TAB[sub[1]], decodeURIComponent(sub[2])) : DT.view(r[1]);
  DT.bind();
  document.title = 'Dota 2 Hub — ' + (sub && DT.title() || r[2]);
  if (routeKey !== p) { routeKey = p; scrollTo(0, 0); }
}
addEventListener('hashchange', render);
// come back to the tab after a while: the data may have moved on
addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
// keep scroll position on the re-render (a game page is long)
setInterval(() => { if (!document.hidden && (path() === '/live' || Date.now() % 60e3 < 15e3)) { const y = scrollY; render(); scrollTo(0, y); } }, 15e3);
render();
})();
