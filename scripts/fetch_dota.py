#!/usr/bin/env python3
"""
fetch_dota.py - Dota 2 pro scene for the Dota 2 Hub: schedule, results,
tournaments, transfers, official news.

Writes data/dota.json:
  matches      upcoming + finished pro matches (Bo, teams, logos, score, stream)
  tournaments  every tournament those matches belong to (tier, dates, prize)
  transfers    the latest notable roster moves
  news         Valve's official Dota 2 announcements and patch notes

Sources (all public, no login):
  Liquipedia (liquipedia.net/dota2, CC BY-SA 3.0) - matches, tiers, transfers.
    Their API rules: a descriptive User-Agent, gzip, at most one `parse`
    request per 30 s and one other request per 2 s. A run makes 2 parses and
    a few batched queries, every 30 min.
  Steam Web API (ISteamNews, app 570) - official news, no key needed.
  OpenDota (/api/teams) - team logos and ids (for the team pages). Liquipedia refuses image requests
    from other sites (403), so its logos are never linked; OpenDota's point
    to Valve's CDN, which allows it. Teams without one show their initials.

Finished matches are kept for KEEP_DAYS, so results build up over time even
though Liquipedia's ticker only lists the latest ones. Tournament tiers are
cached in the file and only looked up for tournaments not seen before.

Never fails the workflow: on any error the old data for that part stays.

    python scripts/fetch_dota.py
    python scripts/fetch_dota.py --dry-run
"""
import argparse, datetime, gzip, html, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

LP = "https://liquipedia.net"
API = LP + "/dota2/api.php"
OD_TEAMS = "https://api.opendota.com/api/teams"
STEAM_NEWS = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=570&count=40&maxlength=400&format=json"
UA = "Dota2-Hub/1.0 (private fan schedule; github.com/FNE-stack/dotahub)"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "dota.json")
TOURS_OUT = os.path.join(ROOT, "data", "tours.json")   # brackets, standings, past winners (scripts/tours.py)
KEEP_DAYS = 45          # finished matches older than this are dropped
TOUR_KEEP_DAYS = 60     # tournaments that ended longer ago are dropped
PARSE_GAP = 31          # seconds between two `parse` requests (Liquipedia rule)
QUERY_GAP = 2.5         # seconds between other Liquipedia requests

_last = {"parse": 0.0, "query": 0.0}


def get(url, kind=None, retries=3):
    """GET with gzip; kind = 'parse' / 'query' applies Liquipedia's rate limit."""
    if kind:
        gap = PARSE_GAP if kind == "parse" else QUERY_GAP
        wait = _last[kind] + gap - time.time()
        if wait > 0:
            time.sleep(wait)
    delay = 10
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
            if kind:
                _last[kind] = time.time()
            return json.loads(raw.decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            if kind:
                _last[kind] = time.time()
            if attempt == retries - 1:
                raise
            print(f"  retry in {delay}s: {e}")
            time.sleep(delay)
            delay *= 3


def parse_page(page):
    j = get(API + "?" + urllib.parse.urlencode({"action": "parse", "page": page, "format": "json", "prop": "text"}), "parse")
    if "error" in j:
        raise RuntimeError(j["error"].get("info", j["error"]))
    return j["parse"]["text"]["*"]


def wikitexts(titles):
    """{requested title: wikitext} for up to 50 titles per request."""
    out = {}
    titles = list(dict.fromkeys(titles))
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        j = get(API + "?" + urllib.parse.urlencode({"action": "query", "prop": "revisions", "rvprop": "content",
                                                     "rvslots": "main", "format": "json", "redirects": "1",
                                                     "titles": "|".join(chunk)}), "query")
        q = j.get("query", {})
        back = {}
        for m in q.get("normalized", []) + q.get("redirects", []):
            back[m["to"]] = back.get(m["from"], m["from"])
        for p in q.get("pages", {}).values():
            c = (p.get("revisions") or [{}])[0].get("slots", {}).get("main", {}).get("*")
            if c is None:
                continue
            t = p["title"]
            out[back.get(t, t)] = c
            out[t] = c
    return out


# ── helpers ──────────────────────────────────────────────────────────────
def txt(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def img(src):
    if not src:
        return ""
    if src.startswith("//"):
        return "https:" + src
    return LP + src if src.startswith("/") else src


def page_of(href):
    """'/dota2/EPL/Masters/4/Play-In#December_10' -> 'EPL/Masters/4/Play-In'"""
    if not href or not href.startswith("/dota2/") or "index.php" in href:
        return ""
    return urllib.parse.unquote(href[len("/dota2/"):].split("#")[0]).replace("_", " ")


def field(wt, key):
    m = re.search(r"\|\s*" + key + r"\s*=\s*([^\n|}]*)", wt)
    return m.group(1).strip() if m else ""


def iso_date(s):
    s = (s or "").strip()
    return s if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else ""


# ── matches (Liquipedia:Matches - the site's match ticker) ───────────────
def parse_team(block):
    name = re.search(r'<div class="team-name">(.*?)</div>', block, re.S)
    short = re.search(r'<div class="team-shortname">(.*?)</div>', block, re.S)
    lg = re.search(r'<img[^>]*src="([^"]+)"', block)
    page = re.search(r'<a href="(/dota2/[^"]+)"', block)
    name = txt(name.group(1)) if name else ""
    logo = img(lg.group(1)) if lg else ""
    if "Dota_2_default" in logo or "Logo_filler" in logo:
        logo = ""
    score = re.search(r'opponent-score">([^<]*)<', block)
    return {"name": name or "TBD", "short": txt(short.group(1)) if short else "",
            "logo": logo, "page": page_of(page.group(1)) if page else "",
            "score": (score.group(1).strip() if score else "")}


def parse_matches(h):
    out = []
    # the page holds an "upcoming" ticker (incl. live) and a "recent" one
    sections = [(m.start(), m.group(1)) for m in re.finditer(r'data-match-ticker-type="(\w+)"', h)]
    for idx, (start, kind) in enumerate(sections):
        end = sections[idx + 1][0] if idx + 1 < len(sections) else len(h)
        part = h[start:end]
        for c in part.split('<div class="match-ticker-card"')[1:]:
            ts = re.search(r'data-match-timestamp="(\d+)"', c)
            if not ts:
                continue
            head = re.search(r'match-ticker-card&#95;&#95;header.*?<div>(.*?)</div>', c, re.S)
            bo = re.search(r"Bo(\d+)", txt(head.group(1)) if head else "")
            opp = re.split(r'<div class="match-ticker-card&#95;&#95;opponent(?: winner)?">', c)[1:3]
            teams = [parse_team(o) for o in opp]
            if len(teams) < 2:
                continue
            tn = re.search(r'match-ticker-card-tournament-name"><a href="([^"]+)"[^>]*>(.*?)</a>', c, re.S)
            ticon = re.search(r'league-icon-small-image (?:darkmode|lightmode)"><a[^>]*><img[^>]*src="([^"]+)"', c)
            # prefer the dark-mode icon (the site is dark)
            dicon = re.search(r'league-icon-small-image darkmode"><a[^>]*><img[^>]*src="([^"]+)"', c)
            stream = re.search(r'href="(/dota2/Special:Stream/[^"]+)"', c)
            mid = re.search(r'title=Match:(ID_[\w-]+)', c)
            finished = kind == "recent" or 'data-finished="finished"' in c[:400]
            t = int(ts.group(1))
            scores = [x["score"] for x in teams]
            if kind == "upcoming" and not finished and t <= time.time() and any(s not in ("", "0") for s in scores):
                state = "live"
            elif finished:
                state = "done"
            elif t <= time.time():
                state = "live"
            else:
                state = "upcoming"
            out.append({
                "id": mid.group(1) if mid else f"{t}-{teams[0]['name']}-{teams[1]['name']}",
                "ts": t, "bo": int(bo.group(1)) if bo else None, "state": state,
                "teams": teams,
                "tour": page_of(tn.group(1)) if tn else "", "tourName": txt(tn.group(2)) if tn else "",
                "tourIcon": img((dicon or ticon).group(1)) if (dicon or ticon) else "",
                "stream": LP + html.unescape(stream.group(1)) if stream else "",
            })
    return out


def dedupe(ms):
    """One entry per match. Liquipedia gives a match its page id (ID_...) only
    some of the time; without one it got a made-up id, so the same match could
    be stored twice. Same start + same two teams = same match; the finished
    one with a page id wins."""
    best = {}
    for m in ms:
        names = [t["name"] for t in m["teams"]]
        k = (m["ts"], tuple(sorted(names))) if "TBD" not in names else m["id"]
        o = best.get(k)
        rank = lambda x: (x["state"] == "done", x["id"].startswith("ID_"))
        if o is None or rank(m) > rank(o):
            best[k] = m
    return list(best.values())


def winner(m):
    try:
        a, b = int(m["teams"][0]["score"]), int(m["teams"][1]["score"])
    except (ValueError, TypeError):
        return None
    return 0 if a > b else 1 if b > a else None


# ── tournament tiers (infobox of the tournament page or its parent) ──────
def tournament_info(pages, known):
    want = [p for p in pages if p and p not in known]
    if not want:
        return
    print(f"  looking up {len(want)} tournament(s)")
    cand = {}
    for p in want:
        parts = p.split("/")
        cand[p] = ["/".join(parts[:i]) for i in range(len(parts), 0, -1)][:3]
    texts = wikitexts([c for cs in cand.values() for c in cs])
    for p, cs in cand.items():
        # the infobox of the page itself, else of the nearest parent with a
        # tier (stages like ".../Group Stage Round 4-6" have none); the page
        # with the tier is the "main" tournament everything is grouped under
        info, main = {}, p
        for c in cs:
            wt = texts.get(c)
            if not wt:
                continue
            got = {k: field(wt, f) for k, f in (("tier", "liquipediatier"), ("type", "liquipediatiertype"), ("name", "name"),
                                                ("start", "sdate"), ("end", "edate"), ("prize", "prizepoolusd"))}
            if got["tier"]:
                main = c
                info = {k: v for k, v in got.items() if v} | {k: v for k, v in info.items() if k == "type" and v}
                break
            for k, v in got.items():
                if v and k not in info:
                    info[k] = v
        info["main"] = main
        tier = re.match(r"\d+", info.get("tier", ""))
        known[p] = {
            "tier": int(tier.group(0)) if tier else None,
            "type": info.get("type", ""),
            "name": txt(info.get("name", "")),
            "start": iso_date(info.get("start")), "end": iso_date(info.get("end")),
            "prize": re.sub(r"[^\d]", "", info.get("prize", "")) and int(re.sub(r"[^\d]", "", info.get("prize", ""))) or None,
            "main": info.get("main", p),
        }


# ── transfers (Portal:Transfers) ─────────────────────────────────────────
def transfer_team(cell):
    t = re.search(r'data-highlighting-class="([^"]+)"', cell)
    lg = re.findall(r'<img[^>]*src="([^"]+)"', cell)
    dark = [x for x in lg if "darkmode" in x] or lg
    note = re.search(r'<span style="font-style:italic[^"]*">\(([^)]*)\)</span>', cell)
    return {"name": html.unescape(t.group(1)) if t else "", "logo": img(dark[0]) if dark and t else "",
            "note": txt(note.group(1)) if note else ""}


def parse_transfers(h):
    out = []
    for row in re.split(r'<div class="divRow mainpage-transfer', h)[1:]:
        d = re.search(r'<div class="divCell Date">([^<]*)</div>', row)
        if not d:
            continue
        cells = {}
        for m in re.finditer(r'<div class="divCell (\w+)(?: (\w+))?"', row):
            cells.setdefault(m.group(2) or m.group(1), m.start())
        def cell(name):
            if name not in cells:
                return ""
            s = cells[name]
            nxt = [v for v in cells.values() if v > s]
            return row[s:min(nxt) if nxt else len(row)]
        names = re.findall(r'<span class="name"[^>]*>(?:<a[^>]*>)?([^<]+)', cell("Name"))
        flags = re.findall(r'<span class="flag"><img alt="([^"]*)"', cell("Name"))
        ref = re.search(r'<div class="divCell Ref[^"]*">.*?<a[^>]*href="(https?://[^"]+)"', row, re.S)
        old, new = transfer_team(cell("OldTeam")), transfer_team(cell("NewTeam"))
        if not names:
            continue
        out.append({"date": d.group(1).strip(), "players": [txt(n).replace("_", " ") for n in names],
                    "flags": flags[:len(names)], "from": old, "to": new,
                    "ref": html.unescape(ref.group(1)) if ref else ""})
    return out


# ── team logos (OpenDota) ─────────────────────────────────────────────────
def norm(n):
    return re.sub(r"[^a-z0-9]", "", (n or "").lower())


def team_logos():
    """name/tag -> {"logo", "id"} from OpenDota; the id opens the team page."""
    teams = get(OD_TEAMS)
    by = {}
    for t in sorted(teams, key=lambda t: t.get("rating") or 0):   # best-rated wins a clash
        for k in (norm(t.get("name")), norm(t.get("tag"))):
            if len(k) >= 2:
                by[k] = {"logo": t.get("logo_url") or "", "id": t.get("team_id")}
    return by


def logo_putter(logos):
    """t -> sets t["logo"] and t["od"] (OpenDota team id) from the index"""
    def put(t):
        if not t or not t.get("name") or t["name"] == "TBD":
            if t is not None:
                t["logo"] = ""
            return
        k = norm(t["name"])
        f = logos.get(k) or (logos.get(norm(t.get("short"))) if len(norm(t.get("short"))) >= 3 else None) or {}
        t["logo"] = f.get("logo", "")
        if f.get("id"):
            t["od"] = f["id"]
        else:
            t.pop("od", None)
    return put


def set_tour_logos(tj, logos):
    put = logo_putter(logos)
    for h in tj.get("history", []):
        put(h.get("winner"))
        put(h.get("runner"))
    for d in tj.get("details", {}).values():
        for b in d.get("brackets", []):
            for lane in b.values():
                for rd in lane:
                    for m in rd["matches"]:
                        for t in m["teams"]:
                            put(t)
        for st in d.get("standings", []):
            for r in st["rows"]:
                put(r)
        for r in d.get("places", []):
            put(r)


def set_logos(data, logos):
    def find(t):
        return logos.get(norm(t.get("name"))) or (logos.get(norm(t.get("short"))) if len(norm(t.get("short"))) >= 3 else None) or {}
    def put(t):
        f = find(t) if t.get("name") and t["name"] != "TBD" else {}
        t["logo"] = f.get("logo", "")
        if f.get("id"):
            t["od"] = f["id"]
        else:
            t.pop("od", None)
    for m in data["matches"]:
        m["tourIcon"] = ""
        for t in m["teams"]:
            put(t)
    for tr in data["transfers"]:
        for side in ("from", "to"):
            put(tr[side])


# ── news (Steam) ─────────────────────────────────────────────────────────
def fetch_news():
    j = get(STEAM_NEWS)
    out = []
    for n in j.get("appnews", {}).get("newsitems", []):
        # Valve's own posts only; the feed also mirrors outside sites in other languages
        if n.get("feedname") != "steam_community_announcements":
            continue
        body = re.sub(r"\[/?[^\]]+\]", " ", n.get("contents", ""))   # BBCode
        body = re.sub(r"\{STEAM_CLAN_\w*IMAGE\}\S*", " ", body)
        body = re.sub(r"https?://\S+", " ", body)
        body = re.sub(r"\s+", " ", txt(body)).strip()
        out.append({"date": n["date"], "title": n.get("title", ""), "url": n.get("url", ""),
                    "text": body[:300], "patch": bool(re.search(r"\bupdate\b|\bpatch\b|gameplay", n.get("title", ""), re.I))})
    return out


# ── main ─────────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    try:
        old = json.load(open(OUT, encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    data = {"source": "Liquipedia (CC BY-SA 3.0) · Steam", "sourceUrl": LP + "/dota2/"}
    now = time.time()

    # matches
    matches = {m["id"]: m for m in old.get("matches", [])}
    try:
        fresh = parse_matches(parse_page("Liquipedia:Matches"))
        print(f"matches: {len(fresh)} from the ticker")
        seen = set()
        for m in fresh:
            seen.add(m["id"])
            matches[m["id"]] = m
        # an upcoming/live match that left the upcoming list without showing up
        # as a result was most likely moved or dropped - forget it
        for k, m in list(matches.items()):
            if k not in seen and m["state"] != "done" and m["ts"] < now - 6 * 3600:
                del matches[k]
    except Exception as e:
        print(f"matches: kept old ({e})")
    cut = now - KEEP_DAYS * 86400
    data["matches"] = sorted(dedupe(m for m in matches.values() if m["ts"] >= cut), key=lambda m: m["ts"])

    # tournaments
    tours = dict(old.get("tournaments", {}))
    try:
        tournament_info({m["tour"] for m in data["matches"]}, tours)
    except Exception as e:
        print(f"tournaments: lookup failed ({e})")
    used = {m["tour"] for m in data["matches"]}
    tcut = datetime.date.fromtimestamp(now - TOUR_KEEP_DAYS * 86400).isoformat()
    data["tournaments"] = {k: v for k, v in tours.items() if k in used or (v.get("end") or "9") >= tcut}
    for m in data["matches"]:
        m["tier"] = (data["tournaments"].get(m["tour"]) or {}).get("tier")
        m["win"] = winner(m) if m["state"] == "done" else None

    # transfers
    try:
        tr = parse_transfers(parse_page("Portal:Transfers"))
        print(f"transfers: {len(tr)}")
        data["transfers"] = tr or old.get("transfers", [])
    except Exception as e:
        print(f"transfers: kept old ({e})")
        data["transfers"] = old.get("transfers", [])

    # news
    try:
        nw = fetch_news()
        print(f"news: {len(nw)}")
        data["news"] = nw or old.get("news", [])
    except Exception as e:
        print(f"news: kept old ({e})")
        data["news"] = old.get("news", [])

    try:
        logos = team_logos()
    except Exception as e:
        print(f"logos: none this time ({e})")
        logos = {}
    set_logos(data, logos)

    # tournament pages: brackets, standings, placements, past winners
    try:
        old_t = json.load(open(TOURS_OUT, encoding="utf-8"))
    except (OSError, ValueError):
        old_t = {}
    try:
        import tours
        mains = {}
        for t in data["tournaments"].values():
            if t.get("main") and (t.get("tier") or 9) <= 2:
                mains.setdefault(t["main"], t)
        tj = tours.update(parse_page, old_t, mains)
        set_tour_logos(tj, logos)
        if tj != old_t and not a.dry_run:
            with open(TOURS_OUT, "w", encoding="utf-8", newline="\n") as f:
                json.dump(tj, f, ensure_ascii=False, separators=(",", ":"))
            print(f"wrote {TOURS_OUT}")
    except Exception as e:
        print(f"tours: kept old ({e})")

    cmp_old = {k: v for k, v in old.items() if k != "updated"}
    if cmp_old == data:
        print("no changes")
        return
    data = {"updated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), **data}
    if a.dry_run:
        print(json.dumps(data, ensure_ascii=False, indent=1)[:3000])
        return
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
