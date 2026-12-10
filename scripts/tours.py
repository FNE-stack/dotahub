"""Tournament pages for the Dota 2 Hub: data/tours.json.

  history   past and coming tier 1-2 tournaments with winner and runner-up,
            from Liquipedia's "Tier 1/2 Tournaments" lists (every 6 h)
  details   per tournament page: brackets (upper/lower lane, rounds),
            group standings and the prize placements

Liquipedia allows one page parse per 30 s, so each run reads only a few
pages: running tournaments again every run, a finished one once more after
it ended (then it is final and kept), and older ones a couple per run.
Called from fetch_dota.py; it never fails the run - on an error the old
entry is kept.
"""
import datetime
import html
import re
import time
from html.parser import HTMLParser

HISTORY_EVERY = 6 * 3600
HISTORY_DAYS = 400           # keep finished tournaments of about the last year
DETAIL_PARSES = 5            # tournament pages per run (30 s each)
BACKFILL_DAYS = 400          # finished tournaments that get a detail page (the whole list, a few per run)
VOID = {"img", "br", "hr", "input", "meta", "link", "source", "wbr", "col", "area", "base", "embed", "param", "track"}


# ── a tiny DOM, enough to walk Liquipedia's nested bracket divs ──────────
class Node:
    __slots__ = ("tag", "cls", "attrs", "kids", "data")

    def __init__(self, tag, attrs=(), data=""):
        self.tag, self.attrs, self.kids, self.data = tag, dict(attrs), [], data
        self.cls = set((self.attrs.get("class") or "").split())

    def find(self, c):
        for k in self.kids:
            if c in k.cls:
                yield k
            yield from k.find(c)

    def first(self, c):
        return next(self.find(c), None)

    def child(self, c):
        return next((k for k in self.kids if c in k.cls), None)

    def cells(self):
        return [k for k in self.kids if k.tag in ("td", "th")]

    def text(self):
        return re.sub(r"\s+", " ", self.data + "".join(k.text() for k in self.kids)).strip()

    def hrefs(self):
        out = [self.attrs["href"]] if self.attrs.get("href") else []
        for k in self.kids:
            out += k.hrefs()
        return out


class _P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root")
        self.stack = [self.root]

    def handle_starttag(self, t, a):
        n = Node(t, a)
        self.stack[-1].kids.append(n)
        if t not in VOID:
            self.stack.append(n)

    def handle_endtag(self, t):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == t:
                del self.stack[i:]
                break

    def handle_data(self, d):
        self.stack[-1].kids.append(Node("#text", data=d))


def dom(h):
    p = _P()
    p.feed(h)
    return p.root


def page_of(href):
    href = html.unescape(href or "")
    if not href.startswith("/dota2/") or "index.php" in href:
        return ""
    return urllib_unquote(href[len("/dota2/"):]).replace("_", " ").split("#")[0]


def urllib_unquote(s):
    import urllib.parse
    return urllib.parse.unquote(s)


def team_name(n):
    """name of a team cell (the full name, not the short one shown on phones)"""
    if n is None:
        return ""
    for c in ("team-name", "name"):
        for x in n.find(c):
            if "visible-xs" in x.cls:
                continue
            t = x.text()
            if t:
                return t
    return n.text()


def team_short(n):
    x = n.first("team-shortname") if n else None
    if x is None and n is not None:
        x = next((y for y in n.find("name") if "visible-xs" in y.cls), None)
    return x.text() if x else ""


# ── brackets ─────────────────────────────────────────────────────────────
def _match(m):
    ents = [k for k in m.kids if "brkts-opponent-entry" in k.cls][:2]
    teams = []
    for e in ents:
        sc = e.first("brkts-opponent-score-inner")
        win = "brkts-opponent-win" in e.cls or any("brkts-opponent-win" in x.cls for x in e.find("brkts-opponent-entry-left"))
        teams.append({"name": team_name(e).replace("\xa0", " "), "short": team_short(e),
                      "score": sc.text() if sc else "", "win": win})
    ts = m.first("timer-object")
    rid = next((re.search(r"(ID_[\w-]+)", h).group(1) for h in m.hrefs() if re.search(r"Match:ID_", h)), "")
    rm = re.search(r"R(\d+)-M(\d+)$", rid)
    return {"teams": teams, "ts": int(ts.attrs["data-timestamp"]) if ts is not None and ts.attrs.get("data-timestamp", "").isdigit() else None,
            "id": rid, "r": int(rm.group(1)) if rm else 0, "m": int(rm.group(2)) if rm else 0}


def bracket(b):
    heads = []
    for hd in b.find("brkts-header"):
        opt = hd.first("brkts-header-option")
        heads.append(html.unescape((opt.text() if opt else hd.text())))
    lanes = {"upper": [], "lower": [], "final": []}

    def walk(body, lane):
        feeders = _feeders(body)
        for i, b2 in enumerate(feeders):
            # the grand final's first feeder is the upper bracket, the second the lower
            walk(b2, lane or ("upper" if i == 0 else "lower"))
        c = body.child("brkts-round-center")
        m = c.first("brkts-match") if c else None
        if m is not None:
            lanes[lane or "final"].append(_match(m))

    body = b.child("brkts-round-body") or b.first("brkts-round-body")
    if body is None:
        return None
    double = any(re.search(r"lower", h, re.I) for h in heads)
    if double:
        walk(body, None)
    else:
        allm = []
        _collect(body, allm)
        lanes = {"upper": allm, "lower": [], "final": []}
    # rounds: matches grouped by their R number, named after the headers
    up_heads = [h for h in heads if not re.search(r"lower", h, re.I)]
    lo_heads = [h for h in heads if re.search(r"lower", h, re.I)]
    if double and lanes["final"]:
        fin_head = next((h for h in up_heads if re.search(r"grand", h, re.I)), up_heads[-1] if up_heads else "Grand Final")
        up_heads = [h for h in up_heads if h != fin_head]
    else:
        fin_head = ""

    def rounds(ms, names):
        rs = sorted({m["r"] for m in ms})
        out = []
        for i, r in enumerate(rs):
            out.append({"name": names[i] if len(names) == len(rs) else f"Runde {i + 1}",
                        "matches": sorted((m for m in ms if m["r"] == r), key=lambda m: m["m"])})
        return out
    res = {"upper": rounds(lanes["upper"], up_heads), "lower": rounds(lanes["lower"], lo_heads),
           "final": [{"name": fin_head, "matches": lanes["final"]}] if lanes["final"] else []}
    for lane in res.values():
        for rd in lane:
            for m in rd["matches"]:
                m.pop("r", None)
                m.pop("m", None)
    return res if any(res.values()) else None


def _feeders(body):
    """the round bodies feeding this match (Liquipedia nests them in
    brkts-round-upper / brkts-round-lower wrappers, whatever the lane)"""
    out = []
    for k in body.kids:
        if "brkts-round-upper" in k.cls or "brkts-round-lower" in k.cls:
            out += [b2 for b2 in k.kids if "brkts-round-body" in b2.cls]
    return out


def _collect(body, out):
    for b2 in _feeders(body):
        _collect(b2, out)
    c = body.child("brkts-round-center")
    m = c.first("brkts-match") if c else None
    if m is not None:
        out.append(_match(m))


# ── standings, prize placements ──────────────────────────────────────────
def standings(t):
    head = t.first("table2__row--head")
    cols = [c.text() for c in head.cells()] if head else []
    keep = [i for i, c in enumerate(cols) if i > 1 and c and not re.match(r"(Round|Week|Day)\b", c)][:5]
    rows = []
    for r in t.find("table2__row--body"):
        cs = r.cells()
        if len(cs) < 2:
            continue
        place = re.sub(r"\D+$", "", cs[0].text())
        tm = r.first("block-team")
        name = team_name(tm) if tm is not None else cs[1].text()
        if not name:
            continue
        rows.append({"place": place, "name": name, "short": team_short(tm) if tm is not None else "",
                     "vals": [cs[i].text() if i < len(cs) else "" for i in keep]})
    return {"cols": [cols[i] for i in keep], "rows": rows} if rows else None


def placements(sec):
    out, place = [], ""
    for r in sec.find("table2__row--body"):
        p = r.first("prizepooltable-place")
        if p is not None:
            place = p.text()
        for tm in r.find("prizepooltable-col-team"):
            name = team_name(tm)
            if name and name != "TBD":
                prize = next((c.text() for c in r.cells() if c.text().startswith("$")), "")
                out.append({"place": place, "name": name, "short": team_short(tm), "prize": prize if p is not None else ""})
    return out


def section(root, h_id, stop_ids):
    """the nodes between <h2 id=h_id> and the next h2 (flat walk at the top level)"""
    top = root.first("mw-parser-output") or root
    nodes, on = [], False
    for k in top.kids:
        ids = [x.attrs.get("id") for x in [k] + list(_all(k)) if x.tag in ("h2",)]
        if any(i == h_id for i in ids):
            on = True
            continue
        if on and any(i for i in ids):
            break
        if on:
            nodes.append(k)
    box = Node("div")
    box.kids = nodes
    return box


def _all(n):
    for k in n.kids:
        yield k
        yield from _all(k)


def detail(h):
    root = dom(h)
    out = {}
    br = [x for x in (bracket(b) for b in root.find("brkts-bracket")) if x]
    if br:
        out["brackets"] = br
    st = []
    for t in root.find("table2"):
        if any(c.startswith("standings") for c in t.cls):
            s = standings(t)
            if s:
                st.append(s)
    if st:
        out["standings"] = st
    pp = placements(section(root, "Prize_Pool", ()))
    if pp:
        out["places"] = pp
    return out


# ── the Tier 1 / Tier 2 lists (history with winners) ─────────────────────
MON = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def date_range(s, year):
    """'Dec 07 - 19, 2027' / 'Nov 28 - Dec 07, 2026' -> (start, end) iso"""
    s = s.replace("–", "-").replace("—", "-").replace("�", "-")
    y = re.search(r"(\d{4})\s*$", s)
    y = int(y.group(1)) if y else year
    m = re.match(r"([A-Za-z]{3})\w*\s+(\d{1,2})\s*-\s*(?:([A-Za-z]{3})\w*\s+)?(\d{1,2})", s)
    if not m:
        m1 = re.match(r"([A-Za-z]{3})\w*\s+(\d{1,2})", s)
        if not m1:
            return "", ""
        mo = MON.get(m1.group(1).lower())
        if not mo:
            return "", ""
        try:
            d = datetime.date(y, mo, int(m1.group(2))).isoformat()
        except ValueError:
            return "", ""
        return d, d
    a_mon, a_day, b_mon, b_day = MON.get(m.group(1).lower()), int(m.group(2)), m.group(3), int(m.group(4))
    b_mon = MON.get(b_mon.lower()) if b_mon else a_mon
    if not a_mon or not b_mon:
        return "", ""
    a_y = y - 1 if b_mon < a_mon else y
    try:
        return datetime.date(a_y, a_mon, a_day).isoformat(), datetime.date(y, b_mon, b_day).isoformat()
    except ValueError:
        return "", ""


def listing(h, tier):
    root = dom(h)
    out = []
    for t in root.find("tournaments-listing"):
        head = t.first("table2__row--head")
        cols = [c.text().lower() for c in head.cells()] if head else []
        ix = lambda name: next((i for i, c in enumerate(cols) if c.startswith(name)), None)
        it, idt, ip, iw, ir = ix("tournament"), ix("date"), ix("prize"), ix("winner"), ix("runner")
        for r in t.find("table2__row--body"):
            cs = r.cells()
            cs = cs[max(0, len(cs) - len(cols)):]        # rows carry an extra icon cell in front
            if it is None or len(cs) <= max(i for i in (it, idt, ip, iw, ir) if i is not None):
                continue
            tc = cs[it]
            page = next((page_of(x) for x in tc.hrefs() if page_of(x) and not page_of(x).startswith("Category:")), "")
            if not page:
                continue
            start, end = date_range(cs[idt].text(), datetime.date.today().year) if idt is not None else ("", "")
            if not start:
                continue                                  # cancelled / undated (old rows)
            prize = re.sub(r"[^\d]", "", cs[ip].text()) if ip is not None else ""

            def tm(i):
                if i is None:
                    return None
                b = cs[i].first("block-team")
                n = team_name(b) if b is not None else cs[i].text()
                return {"name": n, "short": team_short(b) if b is not None else ""} if n and n != "TBD" else None
            out.append({"page": page, "name": tc.text(), "tier": tier, "start": start, "end": end,
                        "prize": int(prize) if prize else None, "winner": tm(iw), "runner": tm(ir)})
    return out


# ── one run ──────────────────────────────────────────────────────────────
def update(parse_page, old, current, now=None):
    """old: previous tours.json; current: {page: info} of tournaments in the
    schedule (main pages). Returns the new tours.json content."""
    now = now or time.time()
    today = datetime.date.fromtimestamp(now).isoformat()
    out = {"history": old.get("history", []), "historyAt": old.get("historyAt", 0),
           "details": dict(old.get("details", {}))}
    if now - out["historyAt"] > HISTORY_EVERY:
        hist = []
        try:
            for tier in (1, 2):
                hist += listing(parse_page(f"Tier {tier} Tournaments"), tier)
            cut = datetime.date.fromtimestamp(now - HISTORY_DAYS * 86400).isoformat()
            hist = [x for x in hist if x["start"] and (x["end"] or x["start"]) >= cut]
            seen, uniq = set(), []
            for x in sorted(hist, key=lambda x: x["start"] or "", reverse=True):
                if x["page"] not in seen:
                    seen.add(x["page"])
                    uniq.append(x)
            out["history"], out["historyAt"] = uniq, now
            print(f"tours: history {len(uniq)}")
        except Exception as e:
            print(f"tours: history kept ({e})")

    # which pages to (re)read this run
    info = {x["page"]: x for x in out["history"]}
    for p, t in current.items():
        info.setdefault(p, {"page": p, "start": t.get("start") or "", "end": t.get("end") or "", "tier": t.get("tier")})
    det = out["details"]

    def due(p):
        x, d = info[p], det.get(p)
        start, end = x.get("start") or "", x.get("end") or ""
        if d and d.get("final"):
            return None
        if start and start > today:
            return None                                   # not started yet
        if not end or end >= today or (d is None) or d.get("at", 0) < _ts(end) + 86400:
            running = not end or end >= today
            if d is None and not running and end < datetime.date.fromtimestamp(now - BACKFILL_DAYS * 86400).isoformat():
                return None                               # too old to backfill
            return (0 if p in current else 1, 0 if running else 1, -(_ts(end) if end else now))
        return None
    todo = sorted((k for k in (due(p) and p for p in info) if k), key=due)
    for p in todo[:DETAIL_PARSES]:
        try:
            d = detail(parse_page(p))
            end = info[p].get("end") or ""
            d["at"] = now
            d["final"] = bool(end and end < datetime.date.fromtimestamp(now - 86400).isoformat())
            det[p] = d
            print(f"tours: {p} - {len(d.get('brackets', []))} brackets, {len(d.get('standings', []))} tables, {len(d.get('places', []))} places")
        except Exception as e:
            print(f"tours: {p} kept ({e})")
    keep = set(info)
    out["details"] = {k: v for k, v in det.items() if k in keep}
    return out


def _ts(iso):
    try:
        return time.mktime(datetime.date.fromisoformat(iso).timetuple())
    except ValueError:
        return 0
