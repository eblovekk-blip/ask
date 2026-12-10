#!/usr/bin/env python3
"""뉴스 탭(/ask/news/)에 경제 뉴스 한 건을 더한다.

    python3 news/add.py --title "고물가·AI 자금난에 흔들린 미국 vs 현금 363조 쌓인 한국 반도체" \
        --source "매일경제 2선" --author 핏자 \
        --subtitle "다우 -3.13%·나스닥 -3.03% 급락, 삼전·닉스 유보금 363조 원" \
        --summary-file tmp/summary.txt \
        --link "뉴욕증시 급락 원문|https://stock.mk.co.kr/news/view/1215533" \
        --question "..." [--date 2026-12-11] [--push]

- news/data.json 의 items 맨 앞에 넣는다(같은 날짜·제목이 이미 있으면 그 자리를 갱신한다).
- --summary 는 여러 줄을 그대로 넘길 수 있고, 길면 --summary-file 로 파일에서 읽어도 된다.
- --link "라벨|URL" 은 여러 번 줄 수 있다(최대 8개).
- --push 를 주면 git add/commit/push 까지 한다(GitHub Pages 배포는 푸시 뒤 1~2분).
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
DATA = os.path.join(HERE, "data.json")
KST = timezone(timedelta(hours=9))
AUTHORS = ("핏자", "레미")


def load(path):
    if not os.path.isfile(path):
        return {"updated": "", "items": []}
    with open(path, encoding="utf-8") as f:
        j = json.load(f)
    return j if isinstance(j, dict) else {"items": j}


def item_id(date, title):
    h = hashlib.md5(("%s|%s" % (date, title)).encode("utf-8")).hexdigest()[:6]
    return "n-%s-%s" % (date, h)


def parse_links(raw):
    out = []
    for s in raw or []:
        if "|" in s:
            label, url = s.split("|", 1)
        else:
            label, url = "원문 보기", s
        label, url = label.strip(), url.strip()
        if not re.match(r"^https?://", url):
            sys.exit("--link 의 주소는 http(s)로 시작해야 해요: " + url)
        out.append({"label": label or "원문 보기", "url": url})
    return out[:8]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--title", required=True)
    ap.add_argument("--source", default="", help="출처 (매일경제, KB 모닝코멘트, 트럼프 스톡커 …)")
    ap.add_argument("--author", default="핏자", choices=list(AUTHORS))
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--summary", help="본문(호호주주 분석·요약). 줄바꿈·빈 줄 그대로 저장")
    g.add_argument("--summary-file", help="본문을 담은 텍스트 파일 경로")
    ap.add_argument("--subtitle", default="", help="제목 아래 한 줄")
    ap.add_argument("--question", default="", help="오늘의 꼬리 질문")
    ap.add_argument("--link", action="append", default=[], help='"라벨|URL" 꼴로 여러 번')
    ap.add_argument("--date", default=datetime.now(KST).date().isoformat())
    ap.add_argument("--push", action="store_true", help="커밋·푸시까지 한다")
    a = ap.parse_args()

    if not re.match(r"^\d{4}-\d{2}-\d{2}$", a.date):
        sys.exit("--date 는 YYYY-MM-DD 형식이어야 해요")
    title = a.title.strip()
    if not title:
        sys.exit("--title 이 비었어요")

    if a.summary_file:
        if not os.path.isfile(a.summary_file):
            sys.exit("본문 파일이 없어요: " + a.summary_file)
        with open(a.summary_file, encoding="utf-8") as f:
            summary = f.read().strip("\n")
    else:
        summary = (a.summary or "").replace("\r\n", "\n").strip("\n")
    if not summary.strip():
        sys.exit("본문(--summary / --summary-file)이 비었어요")

    j = load(DATA)
    item = {
        "id": item_id(a.date, title),
        "date": a.date,
        "author": a.author,
        "source": a.source.strip(),
        "title": title,
        "subtitle": a.subtitle.strip(),
        "summary": summary,
        "links": parse_links(a.link),
        "question": a.question.strip(),
        "created_at": datetime.now(KST).replace(microsecond=0).isoformat(),
    }

    items = j.get("items", [])
    same = [i for i, x in enumerate(items)
            if x.get("date") == a.date and x.get("title") == title]
    if same:
        old = items[same[0]]
        item["created_at"] = old.get("created_at") or item.created_at   # 처음 올린 시각 유지
        items[same[0]] = item
        print("갱신: %s · %s" % (a.date, title))
    else:
        items.insert(0, item)
        print("추가: %s · %s · %s" % (a.date, title, a.author))

    items.sort(key=lambda x: (x.get("date", ""), x.get("created_at", "")), reverse=True)
    j["items"] = items
    j["updated"] = max([x.get("date", "") for x in items] or [a.date])

    with open(DATA, "w", encoding="utf-8") as f:
        json.dump(j, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("  본문 %d자 · 링크 %d개 · data.json 항목 %d건" % (
        len(summary), len(item["links"]), len(items)))

    if a.push:
        msg = "📰 뉴스: %s %s" % (a.date, title)
        for cmd in (["git", "add", "news"],
                    ["git", "commit", "-m", msg],
                    ["git", "push", "origin", "main"]):
            r = subprocess.run(cmd, cwd=REPO)
            if r.returncode:
                sys.exit("실패: " + " ".join(cmd))
        print("푸시 완료 — 1~2분 뒤 https://eblovekk-blip.github.io/ask/news/ 에 반영")


if __name__ == "__main__":
    main()
