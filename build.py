#!/usr/bin/env python3
"""Update the public site's data from the private page's database. Never touches the design.

  python3 build.py --data DIR --page private.html [--run run.json]

DIR    items/*.json, todo/*.json, meta/*.json (meta/todos holds new or reworded to-dos) exported from the private page (never "mem").
--page the private page's saved HTML. Only read, to learn its booking codes so the check below can catch them.
--run  what this run found, for the site's Today and Gmail updates screens:
       {"note": "one line", "ok": true,
        "log":   [{"kind": "booked|changed|cancelled|waiting|rate|info", "text": "...", "id": "<stop id>"}],
        "needs": [{"text": "...", "why": "...", "id": "<stop id>", "todo": "<to-do id>", "until": "YYYY-MM-DD"}]}
       needs replaces the whole "Needs you" list, so always send every need that is still open.

Writes data.json and feed.json. If a booking code, price paid, seat, email address, ID number or
claude.ai link would end up in either file, it stops and writes nothing.
"""
import argparse, json, re, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ITEM = ["day", "time", "type", "status", "title", "sub", "cancel", "q", "hidden", "who", "opt", "order", "cost", "m", "end", "leg", "spare", "fix", "inc"]
TODO = ["t", "how", "due", "for", "u", "ul", "tel", "tl", "hidden"]
SEAT = re.compile(r"\s*·\s*(?:Mom's |Raahul's )?seats? \d+[A-K](?:(?:,| and) \d+[A-K])*", re.I)
SECRET = [(re.compile(p, f), n) for p, f, n in [
    (r"\bH-[A-Z0-9]{4,}(?:-[A-Z0-9]+)*\b", 0, "hotel booking code"), (r"\bseats? \d+[A-K]\b", re.I, "seat number"),
    (r"\b\d{3}-\d{3}-\d{3}\b", 0, "booking number"), (r"claude\.ai", re.I, "claude.ai link"),
    (r"[\w.+-]+@[\w-]+\.\w+", 0, "email address"), (r"\b(?:booking|confirmation|reservation|order|code|pnr|ref(?:erence)?)\s*(?:no\.?|number|code)?\s*[:#]\s*[A-Z0-9-]{5,}", re.I, "booking code"),
    (r"\b(?:passport|visa)\s*(?:no\.?|number)?\s*[:#]\s*[A-Z0-9]{6,}", re.I, "ID number"), (r"\b(?:\d[ -]?){13,19}\b", 0, "card number"),
    (r"\b(?:paid|charged)\s+(?:US)?\$\s?\d", re.I, "price paid")]]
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
    if isinstance(v, str) and (len(v) >= 5 and re.search(r"\d", v) or re.fullmatch(r"[A-Z]{6}", v)):
        secrets.add(v)


def money(v):
    if isinstance(v, (int, float)) and v >= 20:
        secrets.update({f"${v:,.2f}", f"{v:.2f}"} | ({f"${v:,.0f}"} if v == int(v) else set()))


def text(o, keys):
    return {k: SEAT.sub("", o[k]) if isinstance(o[k], str) else o[k] for k in keys if o.get(k) is not None}


def data(d):
    items = {}
    for k, v in load(d, "items").items():
        for f in ("code", "alt"):
            note(v.get(f))
        for f in ("paid", "total", "owed"):
            money(v.get(f))
        items[k] = text(v, ITEM)
    meta, todo = load(d, "meta"), load(d, "todo")
    if not items or "sync" not in meta:
        sys.exit("Stopped: no items or meta/sync found in " + str(d))
    pick = lambda m, ks: {k: m[k] for k in ks if k in m}
    return {
        "items": items,
        "todo": {k: v["done"] for k, v in todo.items() if isinstance(v.get("done"), bool)},
        # wording comes only from meta/todos: other people can write to the todo collection
        "todos": {k: t for k, v in (meta.get("todos") or {}).items() if isinstance(v, dict) and (t := text(v, TODO))},
        "rate": pick(meta.get("rate", {}), ["rate", "src", "at"]),
        "sync": pick(meta["sync"], ["at"]),
    }


def feed(run):
    f = ROOT / "feed.json"
    old = json.loads(f.read_text("utf-8")) if f.exists() else {}
    vn = datetime.now(timezone.utc) + timedelta(hours=7)
    clean = lambda o, ks: {k: str(o[k])[:300] for k in ks if o.get(k)}
    log = [{"at": e.get("at") or vn.strftime("%Y-%m-%d"), **clean(e, ["kind", "text", "id"])} for e in run.get("log", []) if e.get("text")]
    seen, merged = set(), []
    for e in log + old.get("log", []):
        if e["text"] not in seen:
            seen.add(e["text"])
            merged.append(e)
    stamp = vn.strftime("%b ") + str(vn.day) + vn.strftime(", %I:%M").replace(", 0", ", ") + vn.strftime("%p").lower() + " Vietnam"
    return {
        "needs": [clean(e, ["text", "why", "id", "todo", "until"]) for e in run.get("needs", []) if e.get("text")],
        "log": merged[:40],
        "runs": ([{"at": stamp, "ok": run.get("ok", True) is not False, "note": str(run.get("note") or "Checked")[:200]}] + old.get("runs", []))[:20],
    }


ap = argparse.ArgumentParser()
ap.add_argument("--data", type=Path, required=True)
ap.add_argument("--page", type=Path)
ap.add_argument("--run", type=Path)
a = ap.parse_args()
if a.page:
    src = a.page.read_text("utf-8")
    for m in re.finditer(r'\b(?:code|alt):"([^"]+)"', src):
        note(m.group(1))
    for m in re.finditer(r"\b(?:paid|total|owed):([\d.]+)", src):
        money(float(m.group(1)))
dump = lambda o: json.dumps(o, ensure_ascii=False, indent=1) + "\n"
out = {"data.json": json.dumps(data(a.data), ensure_ascii=False, indent=1, sort_keys=True) + "\n"}
if a.run:
    out["feed.json"] = dump(feed(json.loads(a.run.read_text("utf-8"))))
for name, t in out.items():
    bad = ["a value from the private page"] * sum(s in t for s in secrets) + [n for p, n in SECRET if p.search(t)]
    if bad:
        sys.exit(f"Stopped: {name} would contain private info ({', '.join(sorted(set(bad)))}). Nothing written.")
for name, t in out.items():
    (ROOT / name).write_text(t, "utf-8")
print("Wrote", ", ".join(out), "| private values checked:", len(secrets))
