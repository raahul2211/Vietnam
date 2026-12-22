#!/usr/bin/env python3
"""Build the public trip site from the private page.

  python3 build.py --data DIR [--page page.html]

DIR holds JSON files saved from the page's database: items/*.json, todo/*.json, meta/*.json.
--page rebuilds index.html too (only needed when the page's design or base plan changes).
Booking codes, prices paid, seats and trip memories never reach the output; the build
stops without writing anything if one would.
"""
import argparse, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ITEM = ["day", "time", "type", "status", "title", "sub", "cancel", "q", "hidden", "who", "opt", "order", "cost", "m"]
SEAT = re.compile(r"\s*·\s*(?:Mom's |Raahul's )?seats? \d+[A-K](?:(?:,| and) \d+[A-K])*", re.I)
SECRET = re.compile(r"\bH-[A-Z0-9]{4,}(?:-[A-Z0-9]+)*\b|\bseats? \d+[A-K]\b|\b\d{3}-\d{3}-\d{3}\b")
secrets = set()


def load(d, name):
    out = {}
    for f in sorted((d / name).glob("*.json")):
        v = json.loads(f.read_text("utf-8"))
        if isinstance(v.get("data"), dict) and ("id" in v or "version" in v):
            v = v["data"]
        out[f.stem] = v
    return out


def note(v):
    if isinstance(v, str) and len(v) >= 5 and re.search(r"\d", v) or isinstance(v, str) and re.fullmatch(r"[A-Z]{6}", v):
        secrets.add(v)


def data(d):
    items = {}
    for k, v in load(d, "items").items():
        note(v.get("code")), note(v.get("alt"))
        o = {f: v[f] for f in ITEM if v.get(f) is not None}
        for f, t in o.items():
            if isinstance(t, str):
                o[f] = SEAT.sub("", t)
        items[k] = o
    meta = load(d, "meta")
    if not items or "sync" not in meta:
        sys.exit("No items or meta/sync found in " + str(d))
    pick = lambda m, ks: {k: m[k] for k in ks if k in m}
    return {
        "items": items,
        "todo": {k: v["done"] for k, v in load(d, "todo").items() if isinstance(v.get("done"), bool)},
        "rate": pick(meta.get("rate", {}), ["rate", "src", "at"]),
        "sync": pick(meta["sync"], ["at"]),
    }


LOADER = """
const pull = async () => {
  try {
    const j = await (await fetch("data.json", {cache:"no-cache"})).json();
    extra = j.items || {};
    let own = {}; try { own = JSON.parse(localStorage.getItem("vn-done") || "{}"); } catch (e) {}
    Object.assign(done, j.todo || {}, own);
    if (j.rate && j.rate.rate) { lastMetaRate = j.rate; autoRate(+j.rate.rate, j.rate.src || "Vietcombank", j.rate.at || ""); }
    if (j.sync && j.sync.at) $("foot").textContent = "Plan last checked " + j.sync.at + ".";
    all();
  } catch (e) {}
};
pull(); document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
"""


def page(src):
    for m in re.finditer(r'\b(?:code|alt):"([^"]+)"', src):
        note(m.group(1))

    def sub(pat, rep, flags=re.S):
        nonlocal src
        src, n = re.subn(pat, lambda _: rep, src, flags=flags)
        if not n:
            sys.exit("The page changed; this rule no longer matches: " + pat)

    sub(r'<meta name="claude:[^>]*>\n?', "")
    sub(r"<meta charset=utf8>", '<meta charset="utf-8"><meta name="robots" content="noindex">')
    sub(r',(?:code|alt):"[^"]*"', "")
    sub(r",(?:paid|total|owed):[\d.]+", "")
    sub(SEAT.pattern, "", re.I)
    sub(r'<section id="wallet".*?</section>\s*', "")
    sub(r'<a href="#wallet">Wallet</a>', "")
    sub(r'"mem","wallet","know"', '"mem","know"')
    sub(r"drawRes\(\); drawWallet\(\); drawMem\(\);", "drawRes(); drawMem();")
    sub(r"Keep each hotel's number in the Wallet\.", "Each hotel's number is on its stop.")
    sub(r"</style>", "#gcode{display:none!important}</style>")
    sub(r"const isGh = [^;]+;", "const isGh = true;")
    sub(r'if \(isGh\) fetch\("https://open\.er-api[^\n]*\n', "")
    sub(r"New bookings from Raahul's Gmail are added to the claude\.ai version each morning\.", "")
    sub(r"\n\(async \(\) => \{\n  try \{\n    if \(!window\.claude.*?\n\}\)\(\);\n", LOADER)
    return src


ap = argparse.ArgumentParser()
ap.add_argument("--data", type=Path, required=True)
ap.add_argument("--page", type=Path)
a = ap.parse_args()
out = {"data.json": json.dumps(data(a.data), ensure_ascii=False, indent=1, sort_keys=True) + "\n"}
if a.page:
    out["index.html"] = page(a.page.read_text("utf-8"))
for name, text in out.items():
    bad = [s for s in secrets if s in text] + SECRET.findall(text)
    if bad:
        sys.exit(f"Stopped: {len(bad)} private value(s) would end up in {name}. Nothing written.")
for name, text in out.items():
    (ROOT / name).write_text(text, "utf-8")
print("Wrote", ", ".join(out), "| private values checked:", len(secrets))
