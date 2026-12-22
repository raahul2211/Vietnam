#!/usr/bin/env python3
"""Give a stop photos, a map pin or guide notes, so bookings that arrive by email look like the rest.

  python3 scripts/photos.py find "Category:Hoi An Market"          list openly licensed photos in a Commons category
  python3 scripts/photos.py add KEY "File:Name.jpg" "Caption" CITY STOP [STOP...]
  python3 scripts/photos.py pin STOP "Street address, City"          look the address up on OpenStreetMap
  python3 scripts/photos.py guide STOP '{"f":["fact"],"l":"look for","p":"photo spot","x":"tip"}'

CITY is hanoi, halong, hoian, danang or saigon. Needs Pillow for add. Look at each photo before you push it.
Only add facts you have checked. Commons limits requests: when it says wait, this waits.
"""
import io, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IDX = ROOT / "photos.json"
UA = {"User-Agent": "VietnamTripPage/1.0 (https://github.com/raahul2211/Vietnam)"}
OK = re.compile(r"^(CC (BY|0)|CC0|Public|No rest|Attribution|Copyrighted free)", re.I)
strip = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()


def get(url, data=None):
    for _ in range(12):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503):
                raise
            time.sleep(int(e.headers.get("Retry-After") or 15) + 1)
    sys.exit("The server is still busy. Try on the next run.")


def commons(**p):
    p.update(format="json", action="query", formatversion=2, prop="imageinfo", iiprop="url|size|extmetadata|mime", iiurlwidth=1280)
    r = json.loads(get("https://commons.wikimedia.org/w/api.php", urllib.parse.urlencode(p).encode()))
    for pg in r.get("query", {}).get("pages", []):
        i = (pg.get("imageinfo") or [None])[0]
        if i:
            m = i.get("extmetadata", {})
            v = lambda k: strip(m.get(k, {}).get("value", ""))
            yield {"title": pg["title"], "w": i["width"], "h": i["height"], "mime": i["mime"], "url": i["thumburl"], "page": i["descriptionurl"], "by": v("Artist")[:80] or "see source page", "lic": v("LicenseShortName"), "licurl": v("LicenseUrl").replace("http://", "https://"), "desc": v("ImageDescription")[:120]}


def main(a):
    d = json.loads(IDX.read_text("utf-8"))
    if a[0] == "find":
        for p in commons(generator="categorymembers", gcmtitle=a[1], gcmtype="file", gcmlimit=40):
            if p["mime"] in ("image/jpeg", "image/png") and p["w"] >= 1000 and OK.match(p["lic"]):
                print(p["title"], "|", f"{p['w']}x{p['h']}", "|", p["lic"], "|", p["desc"])
        return
    if a[0] == "add":
        from PIL import Image, ImageOps
        key, title, cap, city, stops = a[1], a[2], a[3], a[4], a[5:]
        if not re.fullmatch(r"[a-z0-9-]+", key) or city not in ("hanoi", "halong", "hoian", "danang", "saigon"):
            sys.exit("Bad key or city")
        p = next(commons(titles=title), None)
        if not p or not OK.match(p["lic"]):
            sys.exit("Not found, or not an open license")
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(get(p["url"])))).convert("RGB")
        big, small = im.copy(), im.copy()
        big.thumbnail((1400, 1400)); small.thumbnail((520, 520))
        big.save(ROOT / f"img/{key}.webp", quality=74, method=6); small.save(ROOT / f"img/t/{key}.webp", quality=68, method=6)
        d["photos"][key] = {"cap": cap, "by": p["by"], "lic": p["lic"], "licurl": p["licurl"], "page": p["page"], "city": city, "w": big.width, "h": big.height, "c": "#%02x%02x%02x" % im.resize((1, 1)).getpixel((0, 0))}
        for s in stops:
            L = d["stops"].setdefault(s, [])
            if key not in L:
                L.append(key)
    elif a[0] == "pin":
        r = json.loads(get("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": a[2], "format": "json", "limit": 1, "countrycodes": "vn"})))
        if not r:
            sys.exit("Address not found, no pin added")
        d["ll"][a[1]] = [round(float(r[0]["lat"]), 5), round(float(r[0]["lon"]), 5)]
        print("Pinned to:", r[0]["display_name"])
    elif a[0] == "guide":
        g = json.loads(a[2])
        d.setdefault("guide", {})[a[1]] = {k: g[k] for k in ("f", "l", "p", "x") if g.get(k)}
    else:
        sys.exit(__doc__)
    IDX.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print("Saved")


if len(sys.argv) < 3:
    sys.exit(__doc__)
main(sys.argv[1:])
