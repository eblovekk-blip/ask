#!/usr/bin/env python3
"""매경 지면 기사 갱신: 섹션별 RSS에서 '포토' 기사를 빼고 3개씩 골라 data.json 저장."""
import json, re, sys, urllib.request, xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
PAPER=[("경제·금융","30100041"),("증권","50200011"),("기업·경영","50100032"),("부동산","50300009")]
PER=3
def get(u):
    r=urllib.request.Request(u,headers={"User-Agent":"Mozilla/5.0 (compatible; mk-daily/1.0)"})
    return urllib.request.urlopen(r,timeout=30).read()
def txt(h):
    return re.sub(r"\s+"," ",re.sub(r"<[^>]+>","",h or "")).strip()
def is_photo(t):
    return re.sub(r"^[\s\[\(【]+","",t).startswith("포토")
def feed(i):
    root=ET.fromstring(get("https://www.mk.co.kr/rss/%s/"%i))
    out=[]
    for it in root.iter("item"):
        t=txt(it.findtext("title"));l=(it.findtext("link") or "").strip()
        if not t or not l or is_photo(t): continue
        out.append({"t":t,"l":l,"d":txt(it.findtext("description"))[:200],"p":it.findtext("pubDate") or ""})
    return out
seen=set();secs=[]
for name,i in PAPER:
    try: items=feed(i)
    except Exception as e:
        print("feed fail",i,e,file=sys.stderr); continue
    pick=[]
    for x in items:
        if x["l"] in seen: continue
        seen.add(x["l"]);pick.append(x)
        if len(pick)==PER: break
    if pick: secs.append({"name":name,"items":pick})
if not secs: sys.exit("no articles fetched; keeping old data.json")
kst=datetime.now(timezone(timedelta(hours=9)))
json.dump({"updated":kst.strftime("%Y-%m-%d %H:%M"),"sections":secs},open("mk/data.json","w"),ensure_ascii=False,indent=1)
print("ok",sum(len(s["items"]) for s in secs))
