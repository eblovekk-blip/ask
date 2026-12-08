#!/usr/bin/env python3
"""매경 지면 기사 갱신: 매경 e신문(종이신문) A섹션 지면 기사 중 섹션별 3개를 골라 data.json 저장.

소스:
  1) e신문 지면 목록: digital.mk.co.kr /new/ 에서 최신 발행일을 찾고,
     ajax/getPaperArticleInfo.php(로그인 불필요 JSON)로 A섹션 전체 지면 기사 제목·면 번호 수집.
  2) 기사 링크 해결: mk.co.kr RSS(섹션 4개+전체+헤드라인) 제목 매칭,
     못 찾으면 mk.co.kr 검색(?word=) 결과에서 유사 제목 매칭.
  - 지면 순서(면→기사 순)가 선정 순서. '포토' 제목 제외.
  - e신문 수집이 실패하면 종전 RSS 최신순 방식으로 폴백.
"""
import json, re, sys, html, time, urllib.request, urllib.parse, xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"}
KST = timezone(timedelta(hours=9))
PAPER = [("경제·금융", "30100041"), ("증권", "50200011"), ("기업·경영", "50100032"), ("부동산", "50300009")]
EXTRA_FEEDS = ["40300001", "30000001"]  # 전체뉴스, 헤드라인
SLUG = {"economy": "경제·금융", "financial": "경제·금융", "stock": "증권", "business": "기업·경영", "realestate": "부동산"}
PER = 3
MAX_SEARCH = 80

def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read()

def norm(t):
    t = html.unescape(t or "")
    t = re.sub(r"<[^>]+>", "", t)
    return re.sub(r"[^0-9A-Za-z가-힣一-鿿]+", "", t).lower()

def clean(t):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", t or ""))).strip()

def is_photo(t):
    return re.sub(r"^[\s\[\(【]+", "", clean(t)).startswith("포토")

def slug_sec(u):
    m = re.search(r"/news/([a-z_]+)/", u or "")
    return SLUG.get(m.group(1)) if m else None

def feed(fid):
    root = ET.fromstring(get("https://www.mk.co.kr/rss/%s/" % fid))
    out = []
    for it in root.iter("item"):
        t = clean(it.findtext("title")); l = (it.findtext("link") or "").strip()
        if not t or not l or is_photo(t): continue
        out.append({"t": t, "l": l, "d": clean(it.findtext("description"))[:200]})
    return out

def latest_paper_date():
    idx = get("https://digital.mk.co.kr/new/").decode("utf-8", "replace")
    today = datetime.now(KST).date()
    dates = []
    for y, m, d in re.findall(r"index\.php\?MKC=M0&TM=D1&YC=(\d{4})&MC=(\d{2})&DC=(\d{2})", idx):
        dt = datetime(int(y), int(m), int(d)).date()
        if dt <= today:
            dates.append(dt)
    if not dates:
        raise RuntimeError("no paper date found")
    return max(dates)

def paper_articles(dt):
    u = ("https://digital.mk.co.kr/new/ajax/getPaperArticleInfo.php?service_type=M0&type=text"
         "&year=%04d&month=%02d&day=%02d&section=A&TM=D1" % (dt.year, dt.month, dt.day))
    arr = json.loads(get(u))
    out = []
    for a in arr:
        t = clean(a["title"])
        if not t or is_photo(t): continue
        out.append({"t": t, "page": a["page"], "idx": a["articleIndex"]})
    out.sort(key=lambda x: (x["page"], x["idx"]))
    return out

# RSS 링크 풀: norm(제목) -> (url, 섹션 or None, 요약)
linkmap = {}
rss_by_sec = {}
for name, fid in PAPER:
    try:
        items = feed(fid)
    except Exception as e:
        print("rss fail", name, e, file=sys.stderr); items = []
    rss_by_sec[name] = items
    for x in items:
        linkmap.setdefault(norm(x["t"]), (x["l"], name, x["d"]))
for fid in EXTRA_FEEDS:
    try:
        for x in feed(fid):
            n = norm(x["t"])
            if n not in linkmap:
                linkmap[n] = (x["l"], None, x["d"])
    except Exception as e:
        print("rss fail", fid, e, file=sys.stderr)

searches = 0
def resolve(title):
    """지면 기사 제목 -> (url, 섹션, 요약) 또는 None"""
    global searches
    n = norm(title)
    if n in linkmap:
        u, s, d = linkmap[n]
        return (u, s or slug_sec(u), d)
    if searches >= MAX_SEARCH:
        return None
    searches += 1
    time.sleep(0.15)
    q = re.sub(r"\s+", " ", html.unescape(title))[:40]
    try:
        s = get("https://www.mk.co.kr/search/?word=" + urllib.parse.quote(q)).decode("utf-8", "replace")
    except Exception as e:
        print("search fail", e, file=sys.stderr); return None
    cands = []
    for m in re.finditer(r'<li class="news_node"[^>]*>\s*<a href="(https://www\.mk\.co\.kr/news/[^"]+)"(.*?)</li>', s, re.S):
        url, blk = m.group(1), m.group(2)
        tm = re.search(r'<h3 class="news_ttl">(.*?)</h3>', blk, re.S)
        if not tm: continue
        nt = norm(tm.group(1))
        if not nt: continue
        score = SequenceMatcher(None, n, nt).ratio()
        if n in nt or nt in n: score = max(score, 0.9)
        dm = re.search(r'<p class="news_desc">(.*?)</p>', blk, re.S)
        cands.append((score, url, slug_sec(url), clean(dm.group(1))[:200] if dm else ""))
    cands.sort(key=lambda c: -c[0])
    for c in cands:  # 섹션 분류 가능한 것 우선
        if c[0] >= 0.55 and c[2]: return (c[1], c[2], c[3])
    if cands and cands[0][0] >= 0.75:
        return (cands[0][1], cands[0][2], cands[0][3])
    return None

secs = []
paper_day = ""
try:
    dt = latest_paper_date()
    paper_day = dt.isoformat()
    arts = paper_articles(dt)
    print("paper", paper_day, "articles", len(arts))
    bucket = {name: [] for name, _ in PAPER}
    for a in arts:
        r = resolve(a["t"])
        if not r: continue
        u, sec, d = r
        if not sec: continue
        if len(bucket[sec]) < PER and all(x["l"] != u for x in bucket[sec]):
            bucket[sec].append({"t": a["t"], "l": u, "d": d, "pg": "A%d면" % a["page"]})
        if all(len(v) >= PER for v in bucket.values()): break
    for name, _ in PAPER:
        items = bucket[name]
        if len(items) < PER:  # 지면 매칭이 부족하면 RSS 최신순으로 보충
            for x in rss_by_sec.get(name, []):
                if len(items) >= PER: break
                if all(y["l"] != x["l"] for y in items):
                    items.append({"t": x["t"], "l": x["l"], "d": x["d"]})
        if items:
            secs.append({"name": name, "items": items})
except Exception as e:
    print("epaper fail, RSS fallback:", e, file=sys.stderr)

if not secs:  # e신문 실패 시 종전 방식
    seen = set()
    for name, _ in PAPER:
        pick = []
        for x in rss_by_sec.get(name, []):
            if x["l"] in seen: continue
            seen.add(x["l"]); pick.append(x)
            if len(pick) == PER: break
        if pick: secs.append({"name": name, "items": pick})
if not secs:
    sys.exit("no articles fetched; keeping old data.json")
kst = datetime.now(KST)
json.dump({"updated": kst.strftime("%Y-%m-%d %H:%M"), "paper": paper_day, "sections": secs},
          open("mk/data.json", "w"), ensure_ascii=False, indent=1)
print("ok", sum(len(s["items"]) for s in secs), "searches", searches)
