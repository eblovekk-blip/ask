#!/usr/bin/env python3
"""그림 탭(/ask/draw/)에 연습 그림을 한 장 더한다.

    python3 draw/add.py --src downloads/diary-sketch-20261211.png \
        --title "빨간 목도리 곰돌이" --category 캐릭터 \
        --point "동그란 머리에 반달 귀 두 개..." [--date 2026-12-11] [--push]

- 그림은 draw/images/{날짜}-{char|person}.jpg 로 줄여 저장한다(긴 변 1600px, JPEG q88).
- draw/data.json 의 items 맨 앞에 넣는다(같은 날짜·제목이 이미 있으면 덮어쓴다).
- --push 를 주면 git add/commit/push 까지 한다(GitHub Pages 배포는 푸시 뒤 1~2분).
"""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import date

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
DATA = os.path.join(HERE, "data.json")
IMAGES = os.path.join(HERE, "images")
SLUG = {"캐릭터": "char", "사람": "person"}


def load(path):
    with open(path, encoding="utf-8") as f:
        j = json.load(f)
    return j if isinstance(j, dict) else {"items": j}


def shrink(src, dst):
    im = Image.open(src).convert("RGB")
    w, h = im.size
    m = max(w, h)
    if m > 1600:
        r = 1600.0 / m
        im = im.resize((round(w * r), round(h * r)), Image.LANCZOS)
    im.save(dst, "JPEG", quality=88, optimize=True, progressive=True)
    return im.size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="원본 그림 파일 경로")
    ap.add_argument("--title", required=True)
    ap.add_argument("--category", required=True, choices=list(SLUG))
    ap.add_argument("--point", default="", help="따라 그리기 포인트 한두 줄")
    ap.add_argument("--date", default=date.today().isoformat())
    ap.add_argument("--push", action="store_true", help="커밋·푸시까지 한다")
    a = ap.parse_args()

    if not re.match(r"^\d{4}-\d{2}-\d{2}$", a.date):
        sys.exit("--date 는 YYYY-MM-DD 형식이어야 해요")
    if not os.path.isfile(a.src):
        sys.exit("그림 파일이 없어요: " + a.src)

    os.makedirs(IMAGES, exist_ok=True)
    j = load(DATA)
    # 같은 날짜·제목을 다시 넣는 경우 말고는 파일 이름이 겹치지 않게 한다
    taken = {x.get("image", "").split("/")[-1] for x in j.get("items", [])
             if not (x.get("date") == a.date and x.get("title") == a.title)}
    stem = "%s-%s" % (a.date, SLUG[a.category])
    name, n = stem + ".jpg", 2
    while name in taken:
        name = "%s-%d.jpg" % (stem, n)
        n += 1

    size = shrink(a.src, os.path.join(IMAGES, name))
    item = {
        "date": a.date,
        "title": a.title,
        "category": a.category,
        "image": "images/" + name,
        "point": a.point,
    }

    items = [x for x in j.get("items", [])
             if not (x.get("date") == a.date and x.get("title") == a.title)]
    items.insert(0, item)
    items.sort(key=lambda x: x.get("date", ""), reverse=True)
    j["items"] = items
    j["updated"] = max([x.get("date", "") for x in items] or [a.date])

    with open(DATA, "w", encoding="utf-8") as f:
        json.dump(j, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print("추가: %s · %s · %s (%dx%d, %dKB)" % (
        a.title, a.category, item["image"], size[0], size[1],
        os.path.getsize(os.path.join(IMAGES, name)) // 1024))

    if a.push:
        msg = "🎨 그림: %s %s 추가" % (a.date, a.title)
        for cmd in (["git", "add", "draw"],
                    ["git", "commit", "-m", msg],
                    ["git", "push", "origin", "main"]):
            r = subprocess.run(cmd, cwd=REPO)
            if r.returncode:
                sys.exit("실패: " + " ".join(cmd))
        print("푸시 완료 — 1~2분 뒤 https://eblovekk-blip.github.io/ask/draw/ 에 반영")


if __name__ == "__main__":
    main()
