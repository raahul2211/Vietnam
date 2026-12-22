#!/usr/bin/env python3
"""Check the site before and after a push.

  python3 scripts/check.py          files here: valid data, no missing photos, nothing private
  python3 scripts/check.py --live   also: the live site serves exactly these files (waits up to 4 min)

Exit 1 means broken: don't push. GAP lines are things a run should fill in when it can.
"""
import hashlib, json, re, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://raahul2211.github.io/Vietnam/"
bad, gaps = [], []
J = {}
for n in ("data.json", "feed.json", "photos.json", "manifest.webmanifest"):
    try:
        J[n] = json.loads((ROOT / n).read_text("utf-8"))
    except Exception as e:
        bad.append(f"{n} can't be read: {e}")
if bad:
    sys.exit("BROKEN " + "\nBROKEN ".join(bad))
d, f, p = J["data.json"], J["feed.json"], J["photos.json"]
for k in p["photos"]:
    for x in (f"img/{k}.webp", f"img/t/{k}.webp"):
        if not (ROOT / x).is_file():
            bad.append("missing file " + x)
    if not all(p["photos"][k].get(z) for z in ("cap", "by", "lic", "page")):
        bad.append("photo without a credit: " + k)
for where in ("stops", "days"):
    for s, ks in p[where].items():
        bad += [f"{where}/{s} uses unknown photo {k}" for k in ks if k not in p["photos"]]
bad += [f"dish {s} uses unknown photo {k}" for s, k in p["dishes"].items() if k not in p["photos"]]
trip = (ROOT / "js/trip.js").read_text("utf-8")
base = {m[1]: m[0] for m in re.finditer(r'\{id:"([\w-]+)",day:"[^\n]*', trip)}
hidden = {k for k, v in d["items"].items() if v.get("hidden")}
types = {"flight", "hotel", "cruise", "bus", "car", "food", "coffee", "craft", "sight", "shop", "ticket", "spa"}
for i in (set(base) | set(d["items"])) - hidden:
    v = d["items"].get(i, {})
    new = i not in base
    if new and not (v.get("day") and v.get("title")):
        gaps.append(f"{i}: no day or title, so it doesn't show")
        continue
    if v.get("day") and not re.fullmatch(r"202[67]-\d\d-\d\d", v["day"]):
        bad.append(f"{i}: bad day {v['day']}")
    if v.get("time") and not re.fullmatch(r"\d{1,2}:\d\d(am|pm)|Night", v["time"]):
        bad.append(f"{i}: bad time {v['time']}")
    if v.get("type") and v["type"] not in types:
        bad.append(f"{i}: unknown type {v['type']}")
    if not p["stops"].get(i):
        gaps.append(f"{i}: no photo")
    if new and v.get("q") and i not in p["ll"]:
        gaps.append(f"{i}: no map pin")
    if new and i not in p.get("guide", {}):
        gaps.append(f"{i}: no guide notes")
priv = [(r"\bH-[A-Z0-9]{8,}\b", "hotel booking code"), (r"\bseats? \d+[A-K]\b", "seat number"), (r"https?://claude\.ai", "claude.ai link"), (r"\bpaid:\d", "price paid"), (r"\bcode:\"", "booking code")]
files = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
for n in files:
    if n.endswith((".json", ".js", ".html", ".md", ".css", ".webmanifest")) and not n.startswith(("vendor/", "scripts/", "tests/")) and (ROOT / n).is_file():
        t = (ROOT / n).read_text("utf-8")
        bad += [f"{n} contains a {w}" for r, w in priv if re.search(r, t)]
        if "\u2014" in t:
            bad.append(f"{n} contains an em dash")
if "--live" in sys.argv and not bad:
    want = ["index.html", "css/app.css", "js/app.js", "js/trip.js", "sw.js", "data.json", "feed.json", "photos.json"]
    h = lambda b: hashlib.sha256(b).hexdigest()
    for t in range(16):
        off = []
        for n in want:
            try:
                b = urllib.request.urlopen(f"{SITE}{n}?t={int(time.time())}", timeout=30).read()
                if h(b) != h((ROOT / n).read_bytes()):
                    off.append(n)
            except Exception as e:
                off.append(f"{n} ({e})")
        if not off:
            break
        time.sleep(15)
    bad += ["live site is behind or missing: " + n for n in off]
    for k in p["photos"] if not off else []:
        for x in (f"img/{k}.webp", f"img/t/{k}.webp"):
            try:
                if urllib.request.urlopen(urllib.request.Request(SITE + x, method="HEAD"), timeout=30).status != 200:
                    bad.append("live photo missing: " + x)
            except Exception as e:
                bad.append(f"live photo missing: {x} ({e})")
print("\n".join(["BROKEN " + b for b in bad] + ["GAP " + g for g in sorted(gaps)]) or "All good")
print(f"{len(p['photos'])} photos, {len((set(base) | set(d['items'])) - hidden)} stops, {len(bad)} broken, {len(gaps)} gaps")
sys.exit(1 if bad else 0)
