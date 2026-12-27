import { DAYS, BASE, G, RES, DISH, HIT, TIPS, PHR, HOT } from "./trip.js";

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (n, c = "") => `<svg class="${c}" aria-hidden="true"><use href="#${n}"/></svg>`;
const plain = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const toMin = t => { const m = /^(\d+):(\d+)\s*(am|pm)$/i.exec(t || ""); if (!m) return t === "Night" ? 1400 : 9999; let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12; return h * 60 + +m[2]; };
const gmap = q => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
const gdir = q => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(q);
const safeUrl = u => /^(https:\/\/|tel:|mailto:)/i.test(u || "") ? u : "#";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const phone = matchMedia("(pointer:coarse)").matches;

/* Everything runs on Vietnam time, whatever the phone is set to. ?now=2026-12-27T14:00 previews any moment. */
const fake = new URLSearchParams(location.search).get("now");
const realStart = Date.now(), fakeStart = fake ? Date.parse(fake + ":00+07:00") : 0;
const nowMs = () => fakeStart ? fakeStart + (Date.now() - realStart) : Date.now();
const vn = () => { const d = new Date(nowMs() + 7 * 36e5); return { k: d.toISOString().slice(0, 10), m: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
const dayNum = k => Date.parse(k + "T00:00:00Z") / 864e5;
const inDays = k => dayNum(k) - dayNum(vn().k);
const nice = k => new Date(k + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const instant = x => { const m = toMin(x.time); if (m > 1439) return null; return Date.parse(x.day + "T00:00:00Z") + m * 6e4 - (x.id === "vn680" || x.id === "klia" ? 8 : 7) * 36e5; };
const CITY = { "Hanoi": "hanoi", "Ha Long Bay": "halong", "Hoi An": "hoian", "Da Nang": "hoian", "Saigon": "saigon" };

/* ---------- state ---------- */
let live = { items: {}, todo: {}, todos: {}, rate: null, sync: null }, feed = { needs: [], log: [], runs: [] }, ph = { photos: {}, stops: {}, dishes: {}, days: {}, ll: {}, approx: [], guide: {} };
let items = BASE.slice(), wx = store.get("vn-wx", null);
let own = store.get("vn-done", {}), tried = store.get("vn-tried", {}), mem = store.get("vn-mem", {}), codes = store.get("vn-codes", {}), prefs = store.get("vn-prefs", {});
const ui = { day: 0, openId: null, filter: "all", mode: "list", dish: "All", hc: "Hanoi", hk: "all", view: "today", sub: "" };

function merge() {
  const map = new Map(BASE.map(x => [x.id, x]));
  for (const [id, v] of Object.entries(live.items || {})) { if (!v) continue; if (v.hidden) map.delete(id); else map.set(id, Object.assign({}, map.get(id) || {}, v, { id })); }
  items = [...map.values()].filter(x => x.day && x.title);
}
const TODO = () => [...RES.map(r => Object.assign({}, r, (live.todos || {})[r.id] || {})), ...Object.entries(live.todos || {}).filter(([id, t]) => t.t && !RES.some(r => r.id === id)).map(([id, t]) => ({ id, ...t }))].filter(r => !r.hidden);
/* which stop each to-do belongs to, so a confirmation email that books the stop also ticks the to-do */
const LINK = { "r-lucien": "arrive", "r-fasttrack": "fasttrack", "t-car": "car-hph", "t-puppet": "puppet", "t-tamvi": "tamvi", "r-belcar": "car-hoian", "t-cook": "cook", "t-leather": "leather", "t-tehdar": "tehdar", "t-nye": "nye", "t-dad": "co1", "t-beman": "beman", "r-hoatuc": "hoatuc", "t-yaly": "i20" };
const isDone = r => own[r.id] !== undefined ? !!own[r.id] : !!((live.todo || {})[r.id] || r.id === "t-bal" || (LINK[r.id] && (items.find(x => x.id === LINK[r.id]) || {}).status === "booked"));
const stat = x => { if (x.status !== "todo") return x.status; const r = TODO().find(r => LINK[r.id] === x.id); return r && isDone(r) ? "booked" : "todo"; };
const left = () => TODO().filter(r => !isDone(r));
const dayItems = k => items.filter(x => x.day === k).sort((a, b) => toMin(a.time) - toMin(b.time));
/* the timed plan: end = finish, fix = be on time, inc = included, spare = left out of the timing (why),
   leg = how to get here: mode|minutes|km|leave at|note|from (blank = the stop before) */
const plan = k => dayItems(k).filter(x => !x.spare);
const mins = x => { const a = toMin(x.time), b = toMin(x.end); return !x.end || a > 1439 || b > 1439 ? 0 : (b - a + 1440) % 1440; };
const dur = n => n >= 60 ? `${Math.floor(n / 60)} hr${n % 60 ? ` ${n % 60} min` : ""}` : `${n} min`;
const LEG = { walk: ["i-walk", "Walk"], grab: ["i-car", "Grab"], car: ["i-car", "Car"], pickup: ["i-bus", "Pickup"], wait: ["i-clock", ""] };
const legOf = x => { const [m, n, km, lv, note, from] = String(x.leg || "").split("|"); return LEG[m] ? { m, n: +n || 0, km: +km || 0, lv: lv || "", note: note || "", from: from || "" } : null; };
const dist = km => km < 1 ? Math.round(km * 20) * 50 + " m" : km + " km";
const legWords = g => [LEG[g.m][1], g.n ? (g.m === "walk" ? "" : "about ") + g.n + " min" : ""].filter(Boolean).join(" ");
const todayIdx = () => DAYS.findIndex(d => d.k === vn().k);
const guide = id => Object.assign({}, G[id], (ph.guide || {})[id]);
const pics = x => ((ph.stops || {})[x.id] || []).filter(k => ph.photos[k]);
const dayPics = d => ((ph.days || {})[d.k] || []).filter(k => ph.photos[k]);

/* ---------- images ---------- */
const im = (k, big, alt = "", eager) => { const p = ph.photos[k]; if (!p) return ""; return `<img src="img/${big ? "" : "t/"}${k}.webp" ${big ? `srcset="img/t/${k}.webp 520w, img/${k}.webp ${p.w}w" sizes="${big === "full" ? "100vw" : "(max-width:760px) 100vw, 760px"}"` : ""} alt="${esc(alt || p.cap)}" style="background:${p.c}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" data-k="${k}">`; };
/* one retry, then fall back to a clean tile so nobody ever sees a broken image */
document.addEventListener("error", e => {
  const t = e.target; if (t.tagName !== "IMG" || !t.dataset.k) return;
  const n = +(t.dataset.try || 0); t.dataset.try = n + 1; t.removeAttribute("srcset");
  if (n === 0) setTimeout(() => { t.src = `img/t/${t.dataset.k}.webp?r=1`; }, 1200); else t.classList.add("gone");
}, true);
const gal = (ks, cls = "", eager) => !ks.length ? "" : `<div class="gal ${cls}"><div class="gs" tabindex="0" aria-label="Photos, swipe for more">${ks.map((k, i) => `<button type="button" data-lb="${k}" data-set="${ks.join(",")}" aria-label="Open photo: ${esc(ph.photos[k].cap)}">${im(k, 1, "", eager && !i)}<span class="gcap">${esc(ph.photos[k].cap)}</span></button>`).join("")}</div>${ks.length > 1 ? `<div class="gd">${ks.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div><button class="gn l" type="button" data-gn="-1" aria-label="Previous photo">${ic("i-left")}</button><button class="gn r" type="button" data-gn="1" aria-label="Next photo">${ic("i-right")}</button>` : ""}</div>`;
document.addEventListener("scroll", e => { const s = e.target; if (!s.classList || !s.classList.contains("gs")) return; const i = Math.round(s.scrollLeft / Math.max(1, s.clientWidth)); const d = s.parentNode.querySelector(".gd"); if (d) [...d.children].forEach((x, j) => x.classList.toggle("on", i === j)); if (s.closest("#lb")) lbCap(i); }, true);

/* ---------- weather (Open-Meteo, no key) ---------- */
const WC = { hanoi: ["Hanoi", 21.03, 105.85], halong: ["Ha Long Bay", 20.95, 107.05], hoian: ["Hoi An", 15.88, 108.33], saigon: ["Saigon", 10.77, 106.70] };
const wcode = c => c <= 1 ? ["w-sun", "Sunny"] : c === 2 ? ["w-part", "Partly cloudy"] : c === 3 ? ["w-cloud", "Cloudy"] : c <= 48 ? ["w-fog", "Fog"] : c >= 95 ? ["w-storm", "Storms"] : ["w-rain", c <= 57 ? "Drizzle" : "Rain"];
const deg = c => Math.round(prefs.c ? c : c * 9 / 5 + 32) + "°";
async function weather(force) {
  if (!force && wx && Date.now() - wx.at < 2 * 36e5) return;
  const ks = Object.keys(WC), q = new URLSearchParams({ latitude: ks.map(k => WC[k][1]).join(), longitude: ks.map(k => WC[k][2]).join(), daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset", hourly: "precipitation_probability", timezone: "Asia/Ho_Chi_Minh", start_date: DAYS[0].k, end_date: DAYS[7].k });
  try { const r = await fetch("https://api.open-meteo.com/v1/forecast?" + q, { signal: AbortSignal.timeout(9000) }); if (!r.ok) return; const j = await r.json(); const d = {}; j.forEach((x, i) => { d[ks[i]] = { daily: x.daily, rain: x.hourly.precipitation_probability }; }); wx = { at: Date.now(), d }; store.set("vn-wx", wx); redraw(); } catch {}
}
function dayWx(i) {
  const d = DAYS[i], w = wx && wx.d[d.cc]; if (!w) return null; const j = w.daily.time.indexOf(d.k); if (j < 0 || w.daily.temperature_2m_max[j] == null) return null;
  const hrs = w.rain.slice(j * 24, j * 24 + 24); let a = -1, b = -1; hrs.forEach((p, h) => { if (p >= 50 && h >= 6 && h <= 22) { if (a < 0) a = h; b = h; } });
  const hm = h => (h % 12 || 12) + (h < 12 ? "am" : "pm"), clock = s => { const [H, M] = s.slice(11).split(":").map(Number); return (H % 12 || 12) + ":" + String(M).padStart(2, "0") + (H < 12 ? "am" : "pm"); };
  return { c: wcode(w.daily.weather_code[j]), hi: deg(w.daily.temperature_2m_max[j]), lo: deg(w.daily.temperature_2m_min[j]), p: w.daily.precipitation_probability_max[j], rain: a >= 0 ? (b - a >= 9 ? "on and off all day" : a === b ? `around ${hm(a)}` : `${hm(a)} to ${hm(b)}`) : "", up: clock(w.daily.sunrise[j]), down: clock(w.daily.sunset[j]), hot: w.daily.temperature_2m_max[j], cold: w.daily.temperature_2m_min[j] };
}
const wear = w => [w.cold < 16 ? "Bring a jacket" : w.hot > 30 ? "Light clothes and water" : "A light layer is enough", w.p >= 50 ? "take an umbrella" : ""].filter(Boolean).join(", ") + ".";

/* ---------- money ---------- */
let rateInfo = store.get("vn-rate2", null); let manual = !!(rateInfo && rateInfo.manual); if (!manual) rateInfo = null;
const rate = () => manual ? rateInfo.rate : (live.rate && +live.rate.rate) || 26320;
const fmt = n => Math.round(n).toLocaleString("en-US");
const num = v => parseFloat(String(v).replace(/[^\d.]/g, ""));

/* ---------- shared pieces ---------- */
const chip = (c, t) => `<span class="chip ${c}">${esc(t)}</span>`;
const tagsFor = x => { const s = stat(x), o = []; if (s === "booked") o.push(chip("b", "Booked")); if (s === "todo") o.push(chip("td", "To book")); if (x.m === "star") o.push(chip("star", "Michelin star")); else if (x.m === "bib") o.push(chip("bib", "Bib Gourmand")); else if (x.m === "guide") o.push(chip("bib", "Michelin Guide")); if (x.who === "raahul") o.push(chip("so", "Raahul solo")); if (x.who === "mom") o.push(chip("mo", "Mom")); if (x.opt) o.push(chip("op", x.opt)); if (x.fix) o.unshift(chip("fx", "Be on time")); if (x.inc) o.push(chip("b", "Included")); return o; };
const thumb = (x, cls = "th") => { const p = pics(x); return `<span class="${cls}">${p.length ? im(p[0]) : ""}${ic("i-" + (x.type || "sight"))}</span>`; };
const mini = x => `<button class="mini" type="button" data-goto="${esc(x.id)}">${thumb(x)}<span><small>${esc(x.time)}${x.who === "mom" ? ", Mom" : x.who === "raahul" ? ", Raahul" : ""}</small><b>${esc(x.title)}</b></span>${ic("i-right", "go")}</button>`;
const dueLabel = r => { if (!r.due) return ["", ""]; const n = inDays(r.due); return n < 0 ? ["Overdue", "hot"] : n === 0 ? ["Today", "hot"] : n === 1 ? ["Tomorrow", "soon"] : ["By " + nice(r.due), n <= 3 ? "soon" : ""]; };
const todoRow = r => { const d = isDone(r), [lab, cls] = dueLabel(r); const links = [r.tel ? `<a href="tel:${esc(r.tel.replace(/[^\d+]/g, ""))}">Call ${esc(r.tl && r.tl !== "Call" ? r.tl.replace(/ on WhatsApp/, "") : "")}</a>` : "", r.tel && /whatsapp|janet/i.test(r.tl || "") ? `<a href="https://wa.me/${esc(r.tel.replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a>` : "", r.u ? `<a href="${esc(safeUrl(r.u))}" target="_blank" rel="noopener">${esc(r.ul || "Open")} ↗</a>` : "", LINK[r.id] && items.some(x => x.id === LINK[r.id]) ? `<button type="button" data-goto="${LINK[r.id]}">See the stop</button>` : ""].join(""); return `<li class="ri${d ? " done" : ""}"><label class="ck"><input type="checkbox" data-todo="${esc(r.id)}" ${d ? "checked" : ""}><i>${ic("i-check")}</i><span class="sr">${esc(r.t)}</span></label><div><b>${esc(r.t)}</b></div><span class="due ${d ? "" : cls}">${d ? "Done" : lab}</span><div class="how">${esc(r.how || "")}${r.for ? ` · for ${esc(r.for)}` : ""}${links && !d ? `<div class="lnk">${links}</div>` : ""}</div></li>`; };
const head = (eye, h, p = "") => `<div class="sh"><div class="eye">${esc(eye)}</div><h2>${esc(h)}</h2>${p ? `<p class="lede">${esc(p)}</p>` : ""}</div>`;

/* ---------- today ---------- */
function vToday() {
  const n = vn(), ti = todayIdx(), before = inDays(DAYS[0].k) > 0, over = inDays(DAYS[7].k) < 0;
  const hero = before ? ["halong", "lanterns", "huc", "saigon", "train", "japnight"] : over ? ["rivernight", "halong", "hoankiem"] : dayPics(DAYS[ti]);
  const L = ti >= 0 ? plan(DAYS[ti].k) : [], nx = L.find(x => toMin(x.time) > n.m && x.opt !== "Option"), going = [...L].reverse().filter(x => toMin(x.time) <= n.m && n.m - toMin(x.time) < (mins(x) || 120) && (x.end || x.type !== "hotel") && x.opt !== "Option"), cur = going.length ? [going[0], ...(going[0].who ? going.filter(x => x.who && x.who !== going[0].who).slice(0, 1) : [])] : [];
  let hud, cards = "";
  if (before) hud = `<div class="eye">Dec 26 to Jan 2</div><h1>Vietnam<br>with Mom</h1><div class="count" id="count" role="timer" aria-label="Countdown to the flight"></div><p>until VN 680 leaves Kuala Lumpur, Sat Dec 26 at 8:10pm</p>`;
  else if (over) hud = `<div class="eye">Trip complete</div><h1>Cảm ơn,<br>Vietnam</h1><p>Eight days, four cities. Your memories are saved below.</p><div class="row"><a class="btn pri" href="#more/memories">Our memories</a></div>`;
  else { const d = DAYS[ti]; hud = `<div class="eye">Day ${ti + 1} of 8 · ${esc(d.city)}</div><h1>${esc(d.title)}</h1><p>${esc(d.blurb)}</p>`; }
  if (ti >= 0) {
    const tm = !nx && DAYS[ti + 1] ? plan(DAYS[ti + 1].k)[0] : null, x = nx || tm, wait = nx ? toMin(nx.time) - n.m : 0, lg = x && legOf(x);
    if (cur.length) cards += `<section class="now"><span class="k"><i class="dot"></i>Now</span>${cur.map(mini).join("")}</section>`;
    if (x) { const p = pics(x), g = guide(x.id); cards += `<section class="next">${p.length ? `<div class="nimg">${im(p[0], 1)}</div>` : ""}<div class="nb"><span class="k">${tm ? "Tomorrow, " + esc(DAYS[ti + 1].d) : "Next up"}</span><div class="big">${esc(x.time)}${nx ? `<small>in ${dur(wait)}</small>` : ""}</div><h3>${esc(x.title)}</h3>${lg && lg.lv ? `<p class="lvby">Leave at ${esc(lg.lv)}${lg.n ? " · " + esc(legWords(lg)) : ""}</p>` : ""}<p>${esc(x.sub || "")}</p>${codes[x.id] ? `<button class="codebig" type="button" data-copy="${esc(codes[x.id])}"><small>Your code</small>${esc(codes[x.id])}</button>` : ""}${g.x ? `<p class="hint">${esc(g.x)}</p>` : ""}<div class="row">${x.q ? `<a class="btn pri" href="${gdir(x.q)}" target="_blank" rel="noopener">Directions</a><button class="btn" type="button" data-grab="${esc(x.q)}">Grab</button>` : ""}<button class="btn" type="button" data-goto="${esc(x.id)}">Details</button></div></div></section>`; }
    const later = L.filter(z => toMin(z.time) > n.m && z !== nx).slice(0, 6);
    if (later.length) cards += `<section class="pnl"><h3>Later today</h3><div class="minis">${later.map(mini).join("")}</div></section>`;
  }
  /* needs you: from the inbox run, plus anything due today or tomorrow */
  const urgent = left().filter(r => r.due && inDays(r.due) <= 1).sort((a, b) => inDays(a.due) - inDays(b.due)).slice(0, 5);
  const needs = (feed.needs || []).filter(z => !(z.until && inDays(z.until) < 0) && !(z.todo && (urgent.some(r => r.id === z.todo) || TODO().some(r => r.id === z.todo && isDone(r)))));
  if (!over && (urgent.length || needs.length)) cards += `<section class="pnl alert"><h3>Needs you</h3>${needs.map(z => `<div class="need">${ic("i-mail")}<div><b>${esc(z.text)}</b>${z.why ? `<span>${esc(z.why)}</span>` : ""}</div>${z.id && items.some(x => x.id === z.id) ? `<button class="tb" type="button" data-goto="${esc(z.id)}">Open</button>` : ""}</div>`).join("")}${urgent.length ? `<ul class="res">${urgent.map(todoRow).join("")}</ul>` : ""}<a class="tl2" href="#book">All ${left().length} to-dos</a></section>`;
  /* weather ribbon */
  const w = DAYS.map((d, i) => [d, i, dayWx(i)]);
  const ribbon = `<section class="wide"><div class="hrow"><h3>${before ? "The eight days" : "Your days"}</h3>${w.some(z => z[2]) ? `<button class="tb" type="button" data-unit>${prefs.c ? "Show °F" : "Show °C"}</button>` : ""}</div><div class="rib">${w.map(([d, i, x]) => `<button type="button" class="rd c-${d.cc}${i === ti ? " is" : ""}" data-day="${i}">${im(dayPics(d)[0])}<span class="rt"><small>${d.dow} ${d.d}</small><b>${esc(d.city)}</b>${x ? `<em>${ic(x.c[0])}${x.hi} <i>${x.lo}</i></em>` : ""}</span></button>`).join("")}</div>${ti >= 0 && w[ti][2] ? `<p class="hint">${esc(w[ti][2].c[1])} today, ${w[ti][2].hi} high.${w[ti][2].rain ? ` Rain is likely ${w[ti][2].rain}.` : ""} Sunset ${w[ti][2].down}. ${wear(w[ti][2])}</p>` : ""}</section>`;
  const k = ti >= 0 ? DAYS[ti].k : DAYS[0].k, hi = Math.max(0, HOT.findIndex(z => k >= z.from && k <= z.to)), h = HOT[hi];
  const hotel = over ? "" : `<section class="pnl"><span class="k">${ti >= 0 ? "Tonight" : "First night"}</span><h3>${esc(h.en)}</h3><p>${esc(h.ad)}</p><p class="dim">${esc(h.note)}</p><div class="row"><button class="btn pri" type="button" data-drv="${hi}">Show the driver</button><a class="btn" href="${gmap(h.en + ", " + h.ad)}" target="_blank" rel="noopener">Map</a>${h.tel ? `<a class="btn" href="tel:${h.tel.replace(/\s/g, "")}">Call</a>` : ""}</div></section>`;
  const money = `<section class="pnl"><span class="k">Dong converter</span><div class="cv"><label>US dollars<input id="usd" inputmode="decimal" autocomplete="off" value="10"></label><i>=</i><label>Dong<input id="vnd" inputmode="numeric" autocomplete="off"></label></div><div class="notes">${[20000, 50000, 100000, 200000, 500000].map(v => `<button type="button" data-note="${v}">${v / 1000}k</button>`).join("")}</div><p class="dim rate">1 dollar is <input id="rate" inputmode="numeric" aria-label="Dong per dollar" value="${fmt(rate())}"> dong · ${manual ? `set by you <button class="tb" type="button" data-autorate>use the live rate</button>` : `${esc((live.rate && live.rate.src) || "Vietcombank")}, ${esc((live.rate && live.rate.at) || "Dec 17")}`}</p></section>`;
  const inbox = (feed.log || []).length ? `<section class="pnl"><div class="hrow"><span class="k">From your Gmail</span><a class="tb" href="#more/updates">All updates</a></div><ul class="log">${feed.log.slice(0, 4).map(logRow).join("")}</ul></section>` : "";
  const sos = `<section class="pnl"><span class="k">Emergency in Vietnam</span><div class="sos"><a href="tel:113"><b>113</b>Police</a><a href="tel:114"><b>114</b>Fire</a><a href="tel:115"><b>115</b>Ambulance</a></div><p class="dim">The hotel front desk can call for you and translate.</p></section>`;
  return `<section class="hero"><div class="slides" id="slides">${hero.filter(z => ph.photos[z]).map((z, i) => `<div class="sl${i ? "" : " on"}">${im(z, "full", "", !i)}</div>`).join("")}</div><div class="in hud">${hud}</div></section><div class="in stack">${ti >= 0 ? "" : ribbon}<div class="cols">${cards}${hotel}${inbox}${money}${sos}</div>${ti >= 0 ? ribbon : ""}</div>`;
}
const logRow = l => `<li><i class="ld ${esc(l.kind || "")}"></i><div><b>${esc(l.text)}</b><small>${esc(l.at ? nice(l.at.slice(0, 10)) : "")}</small></div>${l.id && items.some(x => x.id === l.id) ? `<button class="tb" type="button" data-goto="${esc(l.id)}">Open</button>` : ""}</li>`;

/* ---------- days ---------- */
const FIL = [["all", "Everything"], ["mom", "Mom's day"], ["raahul", "Raahul's day"], ["booked", "Reservations"], ["food", "Food"], ["coffee", "Coffee"], ["sight", "Sights"]];
const pass = x => { const f = ui.filter; return f === "all" || (f === "mom" ? x.who !== "raahul" : f === "raahul" ? x.who !== "mom" : f === "booked" ? x.status !== "idea" : x.type === f); };
function vDays() {
  const d = DAYS[ui.day], every = dayItems(d.k), L = every.filter(x => !x.spare), extra = every.filter(x => x.spare), w = dayWx(ui.day), ti = todayIdx(), nb = L.filter(x => stat(x) === "booked").length, nt = L.filter(x => stat(x) === "todo").length;
  const stops = [...new Set(L.filter(x => x.q && x.who !== "raahul" && !["flight", "spa"].includes(x.type)).map(x => x.q))].slice(0, 10);
  let route = ""; if (stops.length > 1) { const u = new URL("https://www.google.com/maps/dir/"); u.searchParams.set("api", "1"); u.searchParams.set("origin", stops[0]); u.searchParams.set("destination", stops.at(-1)); if (stops.length > 2) u.searchParams.set("waypoints", stops.slice(1, -1).join("|")); route = u.toString(); }
  const shown = L.filter(pass), legs = L.filter(x => x.who !== "raahul").map(legOf).filter(Boolean), walk = legs.filter(g => g.m === "walk").reduce((s, g) => s + g.km, 0), rides = legs.filter(g => g.m === "grab").length + L.filter(x => x.type === "car" && /Grab/.test(x.title)).length, out = legs.find(g => g.lv && (ui.day === 0 || toMin(g.lv) < 720)), fixed = L.filter(x => x.fix), pr = DAYS[ui.day - 1], nxd = DAYS[ui.day + 1];
  return `<div class="strip in" role="tablist" aria-label="Trip days">${DAYS.map((x, i) => { const A = plan(x.k), n = A.filter(z => (mem[z.id] || {}).done).length; return `<button class="dbtn c-${x.cc}" role="tab" aria-selected="${i === ui.day}" data-day="${i}">${i === ti ? "<em>Today</em>" : ""}<small>${x.dow}</small><b>${x.d}</b><span>${esc(x.city)}</span><i style="width:${A.length ? n / A.length * 100 : 0}%"></i></button>`; }).join("")}</div>
<div class="in">
<section class="cover">${gal(dayPics(d), "cg", 1)}<div class="ctx"><div class="eye">${d.dow} ${d.d} · ${esc(d.city)}</div><h2>${esc(d.title)}</h2><p>${esc(d.blurb)}</p>
<div class="facts"><span><b>${L.length}</b> stops</span><span><b>${nb}</b> booked</span>${nt ? `<span class="wn"><b>${nt}</b> to book</span>` : ""}${w ? `<span>${ic(w.c[0])}<b>${w.hi}</b> ${w.lo}</span><span>Sunset <b>${w.down}</b></span>` : ""}</div>
<div class="row"><button class="btn pri" type="button" data-play>${ic("i-play")}Play the day</button>${route ? `<a class="btn" href="${esc(route)}" target="_blank" rel="noopener">Full route ↗</a>` : ""}</div></div></section>
<div class="dayb"><div class="facts">${out ? `<span>Out the door <b>${esc(out.lv)}</b></span>` : ""}${d.back ? `<span>Back <b>${esc(d.back.replace(/^About/, "about"))}</b></span>` : ""}${walk ? `<span>Walking <b>${dist(Math.round(walk * 10) / 10)}</b></span>` : ""}${rides ? `<span>Grab rides <b>${rides}</b></span>` : ""}</div>${fixed.length ? `<p><b>Can't be late:</b> ${fixed.map(x => esc(x.time + " " + x.title)).join(" · ")}</p>` : ""}</div>
<div class="tip"><b>Know before you go</b>${esc(d.tip)}${w && w.rain ? ` <span>Rain is likely ${w.rain}.</span>` : ""}</div>
<div class="bar"><div class="seg" role="group" aria-label="View"><button type="button" data-mode="list" aria-pressed="${ui.mode === "list"}">${ic("i-cal")}Plan</button><button type="button" data-mode="map" aria-pressed="${ui.mode === "map"}">${ic("i-pin")}Map</button></div><div class="fil" role="group" aria-label="Show">${FIL.map(f => `<button type="button" aria-pressed="${f[0] === ui.filter}" data-f="${f[0]}">${esc(f[1])}</button>`).join("")}</div></div>
${ui.mode === "map" ? `<div class="mapw"><div id="map"></div><p class="dim" id="mapn"></p></div>` : `<ol class="tl">${shown.length ? shown.map(x => (ui.filter === "all" || ui.filter === "mom" || ui.filter === "raahul" ? legRow(x, L) : "") + card(x)).join("") : `<li class="none">Nothing here for this day. <button class="tb" type="button" data-f="all">Show everything</button></li>`}</ol>${extra.length ? `<details class="xtra" ${extra.some(x => x.id === ui.openId) ? "open" : ""}><summary>Swaps and extras · ${extra.length}<small>Not in the timed plan</small></summary><ol class="tl">${extra.map(card).join("")}</ol></details>` : ""}<p class="dim fine">Times between stops come from OpenStreetMap routes. Grab times are about double the map's, to cover traffic and the wait.</p>`}
<div class="pn">${pr ? `<button type="button" class="c-${pr.cc}" data-day="${ui.day - 1}" data-top>${ic("i-left")}<span><small>${pr.d}</small><b>${esc(pr.city)}</b></span></button>` : "<span></span>"}${nxd ? `<button type="button" class="c-${nxd.cc} r" data-day="${ui.day + 1}" data-top><span><small>${nxd.d}</small><b>${esc(nxd.city)}</b></span>${ic("i-right")}</button>` : ""}</div>
</div>`;
}
function legRow(x, L) {
  const g = legOf(x); if (!g) return "";
  const prev = L.slice(0, L.indexOf(x)).reverse().find(z => z.q && z.who !== "raahul"), from = g.from || (prev && prev.q) || "", solo = x.who === "raahul" && ui.filter !== "raahul";
  const u = from && x.q && from !== x.q && ["walk", "grab", "car"].includes(g.m) ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(x.q)}&travelmode=${g.m === "walk" ? "walking" : "driving"}` : "";
  const say = g.m === "wait" ? (g.n ? `About ${g.n} min` : "") : legWords(g) + (g.km ? " · " + dist(g.km) : "");
  return `<li class="leg"><span class="li">${ic(LEG[g.m][0])}</span><div>${g.lv && g.m !== "pickup" ? `<b>${solo ? "Raahul: leave" : "Leave"} ${esc(g.lv)}</b> ` : ""}${esc(say)}${u ? ` <a class="tb" href="${esc(u)}" target="_blank" rel="noopener">Directions ↗</a>` : ""}${g.m === "grab" && x.q ? ` <button class="tb" type="button" data-grab="${esc(x.q)}">Grab</button>` : ""}${g.note ? `<small>${esc(g.note)}</small>` : ""}</div></li>`;
}
function card(x) {
  const g = guide(x.id), m = mem[x.id] || {}, open = ui.openId === x.id, n = vn(), past = x.day < n.k || (x.day === n.k && toMin(x.time) < n.m - (mins(x) || 120)), tags = tagsFor(x), tz = g.l || (g.f && g.f[0]);
  return `<li class="st ${stat(x)}${open ? " open" : ""}${m.done ? " did" : ""}${past && !m.done ? " past" : ""}" id="s-${esc(x.id)}"><div class="tm">${x.spare ? "<b>Extra</b>" : `<b>${esc(x.time)}</b>${x.end ? `<small>to ${esc(x.end)}</small><small>${dur(mins(x))}</small>` : ""}`}</div><article class="card"><button class="hd" type="button" data-o="${esc(x.id)}" aria-expanded="${open}">${thumb(x, "th big")}<span class="tx"><span class="h">${esc(x.title)}${m.love ? ic("i-heart", "lv") : ""}</span>${x.spare ? `<span class="why">${esc(x.spare)}</span>` : ""}<span class="s">${esc(x.sub || "")}</span>${tz && !open ? `<span class="tease">${esc(tz)}</span>` : ""}${tags.length ? `<span class="chips">${tags.join("")}</span>` : ""}</span></button>${open ? body(x) : ""}</article></li>`;
}
function body(x) {
  const g = guide(x.id), m = mem[x.id] || {}, B = [], r = TODO().find(r => LINK[r.id] === x.id && !isDone(r)), fl = /\b([A-Z]{2}) ?(\d{3,4})\b/.exec(x.sub || "");
  B.push(gal(pics(x), "bg"));
  B.push(`<div class="acts">${x.q ? `<a class="btn pri" href="${gdir(x.q)}" target="_blank" rel="noopener">${ic("i-pin")}Directions</a>${x.type !== "flight" ? `<button class="btn gr" type="button" data-grab="${esc(x.q)}">${ic("i-car")}Grab</button>` : ""}` : ""}${x.type === "flight" && fl ? `<a class="btn" href="https://www.google.com/search?q=${fl[1]}${fl[2]}+flight+status" target="_blank" rel="noopener">Flight status</a>` : ""}<button class="btn" type="button" data-ics="${esc(x.id)}">${ic("i-cal")}Calendar</button></div>`);
  if (r) B.push(`<ul class="res">${todoRow(r)}</ul>`);
  if (x.order) B.push(`<div class="blk hi"><h4>Order</h4><p>${esc(x.order)}</p></div>`);
  const two = [g.l ? `<div class="blk"><h4>Look for</h4><p>${esc(g.l)}</p></div>` : "", g.p ? `<div class="blk"><h4>Photo spot</h4><p>${esc(g.p)}</p></div>` : ""].filter(Boolean); if (two.length) B.push(`<div class="two">${two.join("")}</div>`);
  if (g.f) B.push(`<div class="blk"><h4>The story</h4>${g.f.map(f => `<p>${esc(f)}</p>`).join("")}</div>`);
  if (g.x) B.push(`<div class="blk"><h4>Tip</h4><p>${esc(g.x)}</p></div>`);
  const kv = [x.cost ? `<b>Cost</b> ${esc(x.cost)}` : "", x.cancel ? `<b>Policy</b> ${esc(x.cancel)}` : ""].filter(Boolean); if (kv.length) B.push(`<p class="kv">${kv.join("<br>")}</p>`);
  if (x.status === "booked") B.push(`<label class="priv">${ic("i-lock")}<span>Your booking code<small>Stays on this phone. Never uploaded or shared.</small></span><input data-code="${esc(x.id)}" value="${esc(codes[x.id] || "")}" placeholder="Add code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="30"></label>`);
  B.push(`<div class="memb"><div class="row"><button class="btn mk" type="button" data-m="done" data-id="${esc(x.id)}" aria-pressed="${!!m.done}">${ic("i-check")}${m.done ? "Done" : "We did this"}</button><button class="btn mk lv" type="button" data-m="love" data-id="${esc(x.id)}" aria-pressed="${!!m.love}">${ic("i-heart")}${m.love ? "Loved" : "Loved it"}</button></div><textarea data-notefor="${esc(x.id)}" maxlength="600" rows="2" aria-label="Memory" placeholder="Write a memory. It saves by itself.">${esc(m.note || "")}</textarea></div>`);
  return `<div class="bd">${B.join("")}</div>`;
}

/* ---------- map (Leaflet, loaded only when opened) ---------- */
let L_ = null, map = null;
const loadLeaflet = () => L_ ||= new Promise((ok, no) => { const c = document.createElement("link"); c.rel = "stylesheet"; c.href = "vendor/leaflet.css"; document.head.append(c); const s = document.createElement("script"); s.src = "vendor/leaflet.js"; s.onload = () => ok(window.L); s.onerror = () => { L_ = null; no(); }; document.head.append(s); });
async function drawMap() {
  const el = $("map"); if (!el) return; if (map) { map.remove(); map = null; }
  let L; try { L = await loadLeaflet(); } catch { el.textContent = "The map couldn't load. Try again when you have signal."; return; }
  if ($("map") !== el) return;
  const d = DAYS[ui.day], pts = plan(d.k).filter(pass).filter(x => ph.ll[x.id]), by = new Map(); pts.forEach((x, i) => { const k = ph.ll[x.id].join(); (by.get(k) || by.set(k, []).get(k)).push([x, i + 1]); });
  map = L.map(el, { zoomControl: false, attributionControl: true, scrollWheelZoom: false }); L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const line = pts.filter(x => x.who !== "raahul").map(x => ph.ll[x.id]); if (line.length > 1) L.polyline(line, { color: "#e03650", weight: 3, opacity: .6, dashArray: "6 8" }).addTo(map);
  for (const [k, xs] of by) { const x = xs[0][0], lab = xs.map(z => z[1]).join("·"); L.marker(k.split(",").map(Number), { title: x.title, alt: x.title, icon: L.divIcon({ className: "", iconSize: [34, 34], html: `<div class="mk1 ${stat(x)}${lab.length > 2 ? " w" : ""}">${lab}</div>` }) }).addTo(map).bindPopup(xs.map(([z]) => `<button type="button" class="pop" data-goto="${esc(z.id)}">${pics(z).length ? im(pics(z)[0]) : ""}<span><small>${esc(z.time)}</small><b>${esc(z.title)}</b></span></button>`).join(""), { closeButton: false, minWidth: 220 }); }
  const all = [...by.keys()].map(k => k.split(",").map(Number)); if (all.length) map.fitBounds(all, { padding: [44, 44], maxZoom: 15 }); else map.setView([16, 107], 5);
  const miss = plan(d.k).filter(pass).length - pts.length, ap = pts.some(x => (ph.approx || []).includes(x.id));
  $("mapn").textContent = [pts.length ? `${plural(pts.length, "stop")} in order.` : "No pins for this view.", miss ? `${miss} more without a fixed spot ${miss === 1 ? "is" : "are"} in the plan.` : "", ap ? "A few pins mark the street, not the door. Directions always go to the exact place." : ""].join(" ");
}

/* ---------- to do ---------- */
function vBook() {
  const T = TODO(), dn = T.filter(isDone).length, by = (a, b) => (a.due || "9").localeCompare(b.due || "9"), L = left().sort(by);
  const G3 = [["Due now", L.filter(r => r.due && inDays(r.due) <= 0)], ["Next 3 days", L.filter(r => r.due && inDays(r.due) > 0 && inDays(r.due) <= 3)], ["Later", L.filter(r => !r.due || inDays(r.due) > 3)], ["Done", T.filter(isDone).sort(by)]];
  return `<div class="in pt">${head("To do", L.length ? `${plural(L.length, "thing")} left` : "All done", "Sorted by deadline. When a confirmation lands in Gmail, the matching item ticks itself off.")}<div class="prog" role="img" aria-label="${dn} of ${T.length} done"><i style="width:${dn / T.length * 100}%"></i></div>${G3.filter(g => g[1].length).map(([n, l]) => n === "Done" ? `<details class="dgrp"><summary>Done · ${l.length}</summary><ul class="res">${l.map(todoRow).join("")}</ul></details>` : `<h3 class="grp ${n === "Due now" ? "hot" : ""}">${n}<span>${l.length}</span></h3><ul class="res">${l.map(todoRow).join("")}</ul>`).join("")}</div>`;
}

/* ---------- eat ---------- */
function vEat() {
  const C = ["All", ...new Set(DISH.map(x => x.c))], n = DISH.filter(x => tried[x.id]).length;
  const hc = [...new Set(HIT.map(h => h.c))], K = [["all", "All"], ["eat", "Restaurants"], ["street", "Street food"], ["coffee", "Coffee"], ["spa", "Spa"], ["make", "Workshops"]].filter(k => k[0] === "all" || HIT.some(h => h.c === ui.hc && h.k === k[0])); if (!K.some(k => k[0] === ui.hk)) ui.hk = "all";
  return `<div class="in pt">${head("Food passport", "Dishes to hunt down", "Tap a dish once you've eaten it to stamp it. The two beef ones are there so you can spot them and skip.")}
<div class="prog"><i style="width:${n / DISH.length * 100}%"></i></div><p class="dim">${n} of ${DISH.length} stamped</p>
<div class="fil" role="group" aria-label="City">${C.map(c => `<button type="button" aria-pressed="${c === ui.dish}" data-pc="${esc(c)}">${esc(c)}</button>`).join("")}</div>
<div class="pp">${DISH.filter(x => ui.dish === "All" || x.c === ui.dish).map(x => { const k = (ph.dishes || {})[x.id]; return `<button class="dish c-${CITY[x.c] || "hoian"}${tried[x.id] ? " got" : ""}${x.beef ? " beef" : ""}" type="button" data-dish="${esc(x.id)}" aria-pressed="${!!tried[x.id]}">${k ? im(k) : `<span class="ph0">${ic("i-coffee")}</span>`}<span class="dx"><b>${esc(x.vn)}</b><span>${esc(x.en)}</span><small>${esc(x.w)}</small></span><span class="stamp">${x.beef ? "Seen" : "Tried"}</span>${x.beef ? `<span class="bfb">Beef</span>` : ""}</button>`; }).join("")}</div>
${head("Michelin, stalls and coffee", "Where to eat and drink")}
<div class="fil" role="group" aria-label="City">${hc.map(c => `<button type="button" aria-pressed="${c === ui.hc}" data-hc="${esc(c)}">${esc(c)}</button>`).join("")}</div><div class="fil sm" role="group" aria-label="Kind">${K.map(k => `<button type="button" aria-pressed="${k[0] === ui.hk}" data-hk="${k[0]}">${k[1]}</button>`).join("")}</div>
<div class="hit">${HIT.filter(h => h.c === ui.hc && (ui.hk === "all" || h.k === ui.hk)).sort((a, b) => (b.m ? 1 : 0) - (a.m ? 1 : 0)).map(h => { const q = h.n + ", " + h.a + ", " + (h.c === "Saigon" ? "Ho Chi Minh City" : h.c); return `<a class="hr" href="${gmap(q)}" target="_blank" rel="noopener"><span><b>${esc(h.n)}</b> ${h.m ? chip(h.m === "star" ? "star" : "bib", h.m === "star" ? "Michelin star" : h.m === "bib" ? "Bib Gourmand" : "Michelin Guide") : ""}<small>${esc(h.a)}</small></span><span class="o">${esc(h.o)}</span>${ic("i-pin")}</a>`; }).join("")}</div></div>`;
}

/* ---------- more ---------- */
const PAGES = [["memories", "Memories", "What you did, loved and wrote", "rivernight"], ["phrases", "Phrases", "Tap to hear it out loud", "vendor"], ["tips", "Good to know", "Money, traffic, weather, no beef", "phin"], ["photos", "Photo wall", "Every photo in the guide", "lanterns"], ["updates", "Gmail updates", "What each check found", "postoffice"], ["phone", "This phone", "Offline copy, calendar, share with Mom", "huc"]];
const back = `<a class="bk" href="#more">${ic("i-left")}More</a>`;
function vMore() {
  const s = ui.sub;
  if (s === "memories") {
    const f = x => { const m = mem[x.id] || {}; return m.done || m.love || (m.note || "").trim(); }, D = DAYS.map(d => [d, dayItems(d.k).filter(f)]).filter(z => z[1].length);
    const c = k => items.filter(x => (mem[x.id] || {})[k]).length;
    return `<div class="in pt">${back}${head("Memories", "What we did and loved")}<div class="mst"><div><b>${c("done")}</b>stops done</div><div><b>${c("love")}</b>loved</div><div><b>${c("note")}</b>notes</div><div><b>${DISH.filter(x => tried[x.id]).length}</b>dishes</div></div>${D.length ? D.map(([d, l]) => `<h3 class="grp c-${d.cc}">${d.dow} ${d.d}, ${esc(d.city)}</h3><div class="mems">${l.map(x => { const m = mem[x.id]; return `<button type="button" class="mm" data-goto="${esc(x.id)}">${thumb(x, "th big")}<span><b>${esc(x.title)}${m.love ? ic("i-heart", "lv") : ""}</b>${(m.note || "").trim() ? `<q>${esc(m.note.trim())}</q>` : ""}</span></button>`; }).join("")}</div>`).join("") + `<div class="row"><button class="btn pri" type="button" data-recap>Share our recap</button></div>` : `<div class="empty"><b>Your trip story starts here</b><p>Open any stop and tap "We did this" or "Loved it", or write a line. It collects here day by day.</p><a class="btn pri" href="#days">Open the days</a></div>`}</div>`;
  }
  if (s === "phrases") return `<div class="in pt">${back}${head("Phrases", "Say it in Vietnamese", "Tap to hear it. Turn the volume up and hold the phone out if that's easier.")}<div class="phr">${PHR.map(x => `<button type="button" data-say="${esc(x.v)}"><span><b>${esc(x.v)}</b><small>${esc(x.e)}</small></span>${ic("i-say")}</button>`).join("")}</div>${head("For drivers", "Show an address")}<div class="phr">${HOT.map((h, i) => `<button type="button" data-drv="${i}"><span><b>${esc(h.en)}</b><small>${nice(h.from)}${h.to !== h.from ? " to " + nice(h.to) : ""}</small></span>${ic("i-car")}</button>`).join("")}</div></div>`;
  if (s === "tips") return `<div class="in pt">${back}${head("Good to know", "Basics")}<div class="tips">${TIPS.map(x => `<div class="tp"><b>${esc(x.t)}</b><p>${esc(x.s)}</p></div>`).join("")}</div></div>`;
  if (s === "photos") { const ks = Object.keys(ph.photos), cs = [["hanoi", "Hanoi"], ["halong", "Ha Long Bay"], ["hoian", "Hoi An"], ["danang", "Da Nang"], ["saigon", "Saigon"]]; return `<div class="in pt">${back}${head("Photo wall", plural(ks.length, "photo"), "Tap one, then swipe. Photographer and license are under each photo.")}${cs.map(([c, n]) => { const l = ks.filter(k => ph.photos[k].city === c); return l.length ? `<h3 class="grp">${n}<span>${l.length}</span></h3><div class="wall">${l.map(k => `<button type="button" data-lb="${k}" data-set="${l.join(",")}" style="--r:${(ph.photos[k].w / ph.photos[k].h).toFixed(3)}" aria-label="${esc(ph.photos[k].cap)}">${im(k)}</button>`).join("")}</div>` : ""; }).join("")}</div>`; }
  if (s === "updates") { const R = feed.runs || []; return `<div class="in pt">${back}${head("Gmail updates", "What each check found", "Your Gmail is checked twice a day, 6:17am and 6:17pm in Vietnam. Confirmations, changes and cancellations update the plan. Booking codes and prices never do.")}${(feed.log || []).length ? `<ul class="log big">${feed.log.map(logRow).join("")}</ul>` : `<div class="empty"><b>Nothing yet</b></div>`}${R.length ? `<h3 class="grp">Last checks</h3><ul class="log">${R.slice(0, 8).map(r => `<li><i class="ld ${r.ok === false ? "bad" : "booked"}"></i><div><b>${esc(r.note || "Checked")}</b><small>${esc(r.at || "")}</small></div></li>`).join("")}</ul>` : ""}</div>`; }
  if (s === "phone") return `<div class="in pt">${back}${head("This phone", "Set it up once")}<div class="cols">
<section class="pnl"><h3>Save for offline</h3><p id="offt">Keeps the whole guide and every photo on this phone, so it works on the boat and in the air. About 25 MB, best on wifi.</p><div class="prog" id="offp" hidden><i></i></div><div class="row"><button class="btn pri" type="button" data-offline>Save everything</button></div></section>
<section class="pnl"><h3>Share ticks with ${prefs.mom ? "Raahul" : "Mom"}</h3><p>Ticks, stamps and memories live on each phone. This sends yours as a link, and opening it adds them to the other phone. Booking codes are left out.</p><div class="row"><button class="btn pri" type="button" data-share>Send my ticks</button></div></section>
<section class="pnl"><h3>Add the trip to your calendar</h3><p>All ${items.filter(x => instant(x)).length} stops with times and places, in the right time zone.</p><div class="row"><button class="btn pri" type="button" data-ics="*">Add everything</button><button class="btn" type="button" data-ics="booked">Reservations only</button></div></section>
<section class="pnl"><h3>Easier reading</h3><label class="sw"><input type="checkbox" data-pref="big" ${prefs.big ? "checked" : ""}><i></i>Bigger text</label><label class="sw"><input type="checkbox" data-pref="c" ${prefs.c ? "checked" : ""}><i></i>Celsius</label><label class="sw"><input type="checkbox" data-pref="calm" ${prefs.calm ? "checked" : ""}><i></i>Less motion</label></section>
<section class="pnl"><h3>Put it on your home screen</h3><p>iPhone: tap Share in Safari, then Add to Home Screen. Android: tap the menu in Chrome, then Add to Home screen. It opens like an app.</p></section></div></div>`;
  return `<div class="in pt">${head("More", "Everything else")}<div class="tiles">${PAGES.map(([k, t, p, img]) => `<a href="#more/${k}">${im(img)}<span><b>${t}</b><small>${p}</small></span></a>`).join("")}</div></div>`;
}

/* ---------- router and drawing ---------- */
const VIEWS = { today: vToday, days: vDays, book: vBook, eat: vEat, more: vMore };
function parse() {
  const h = decodeURIComponent(location.hash.slice(1)); if (h.startsWith("sync=")) return "sync";
  const old = { now: "today", know: "more/tips", mem: "more/memories", top: "today" }; let [v, a, b] = (/^\d{4}-/.test(h) ? "days/" + h : old[h] || h || "today").split("/");
  if (!VIEWS[v]) v = "today"; ui.view = v; ui.sub = v === "more" ? a || "" : "";
  if (v === "days") { const i = DAYS.findIndex(d => d.k === a); if (i >= 0) ui.day = i; else if (!a) { const t = todayIdx(); if (t >= 0 && !ui.touched) ui.day = t; } if (b) ui.openId = b; }
  return v;
}
let lastKey = "", heroT;
function draw(enter) {
  const el = $("view"), d = DAYS[ui.day], ti = todayIdx(); clearInterval(heroT);
  document.body.className = ["c-" + (ui.view === "days" ? d.cc : ti >= 0 ? DAYS[ti].cc : "hanoi"), prefs.big ? "big" : "", prefs.calm ? "calm" : "", document.body.classList.contains("lock") ? "lock" : ""].join(" ").trim();
  if (map) { map.remove(); map = null; }
  try { el.innerHTML = VIEWS[ui.view](); } catch (e) { console.error(e); el.innerHTML = `<div class="in pt"><div class="empty"><b>This part didn't load</b><p>Try again. The rest of the guide still works.</p><button class="btn pri" type="button" data-reload>Reload</button></div></div>`; }
  el.classList.remove("enter"); if (enter) { void el.offsetWidth; el.classList.add("enter"); }
  document.querySelectorAll("#tabs a").forEach(a => { const on = a.getAttribute("href") === "#" + ui.view; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  const n = left().length; $("nbook").textContent = n; $("nbook").hidden = !n;
  const dd = inDays(DAYS[0].k); $("pill").textContent = dd > 0 ? `${plural(dd, "day")} to go` : ti >= 0 ? `Day ${ti + 1} · ${DAYS[ti].city}` : "Home";
  $("foot").innerHTML = `${live.sync && live.sync.at ? `Plan last checked ${esc(live.sync.at)}. ` : ""}Photos are our own or from Wikimedia Commons, credited on each one. Weather by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>.`;
  if (ui.view === "today") { conv("usd"); tick(); const S = [...document.querySelectorAll(".sl")]; let i = 0; if (S.length > 1 && !prefs.calm && !matchMedia("(prefers-reduced-motion:reduce)").matches) heroT = setInterval(() => { S[i].classList.remove("on"); i = (i + 1) % S.length; S[i].classList.add("on"); }, 6000); }
  if (ui.view === "days") { const b = document.querySelector('.dbtn[aria-selected="true"]'), s = b && b.parentNode; if (s) s.scrollLeft = b.offsetLeft - s.clientWidth / 2 + b.offsetWidth / 2; if (ui.mode === "map") drawMap(); }
}
/* refresh in place: never while someone is typing, and never lose their scroll */
const typing = () => { const a = document.activeElement; return a && /INPUT|TEXTAREA/.test(a.tagName) && a.type !== "checkbox"; };
let dirty = false;
function redraw() { if (typing() || (ui.view === "days" && ui.mode === "map" && map)) { dirty = true; return; } dirty = false; const y = scrollY, g = [...document.querySelectorAll(".gs")].map(s => s.scrollLeft), r = document.querySelector(".rib"), rl = r && r.scrollLeft; draw(); document.querySelectorAll(".gs").forEach((s, i) => { if (g[i]) s.scrollLeft = g[i]; }); const r2 = document.querySelector(".rib"); if (r2 && rl) r2.scrollLeft = rl; scrollTo(0, y); }
document.addEventListener("focusout", () => setTimeout(() => { if (dirty && !typing()) redraw(); }, 50));
function route() {
  const v = parse(); if (v === "sync") { importSync(); return; }
  const key = ui.view + "/" + ui.sub, go = () => { draw(key !== lastKey); if (key !== lastKey) { if (ui.openId && ui.view === "days") show(ui.openId); else scrollTo(0, 0); } lastKey = key; };
  if (document.startViewTransition && key !== lastKey && lastKey && !prefs.calm && !document.hidden) { const t = document.startViewTransition(go), hush = () => {}; t.ready.catch(hush); t.finished.catch(hush); t.updateCallbackDone.catch(e => console.error(e)); } else go();
}
const show = id => { const e = $("s-" + id); if (e) { const y = e.getBoundingClientRect().top + scrollY - 76; scrollTo({ top: y, behavior: prefs.calm ? "auto" : "smooth" }); } };
function goTo(id) { const x = items.find(z => z.id === id); if (!x) return; closeOv(); ui.day = Math.max(0, DAYS.findIndex(d => d.k === x.day)); ui.openId = id; ui.filter = "all"; ui.mode = "list"; ui.touched = 1; const h = `#days/${x.day}`; if (location.hash !== h) history.pushState(null, "", h); lastKey = "days/"; ui.view = "days"; ui.sub = ""; draw(true); requestAnimationFrame(() => show(id)); }
function pickDay(i, top) { ui.day = i; ui.openId = null; ui.touched = 1; const was = ui.view; ui.view = "days"; ui.sub = ""; history[was === "days" ? "replaceState" : "pushState"](null, "", "#days/" + DAYS[i].k); lastKey = "days/"; draw(true); if (top || was !== "days") scrollTo(0, 0); }

/* ---------- live bits ---------- */
function tick() { const c = $("count"); if (!c) return; let s = Math.max(0, Math.floor((instant(items.find(x => x.id === "vn680") || BASE[0]) - nowMs()) / 1000)); const u = [[Math.floor(s / 86400), "days"], [Math.floor(s / 3600) % 24, "hrs"], [Math.floor(s / 60) % 60, "min"], [s % 60, "sec"]]; if (c.children.length !== 4) c.innerHTML = u.map(z => `<div><b></b><small>${z[1]}</small></div>`).join(""); u.forEach((z, i) => { const b = c.children[i].firstChild, t = String(z[0]).padStart(i ? 2 : 1, "0"); if (b.textContent !== t) b.textContent = t; }); }
setInterval(tick, 1000);
let lastM = vn().m; setInterval(() => { const n = vn(); if (n.m !== lastM) { lastM = n.m; if (ui.view === "today" && todayIdx() >= 0 && $("find").hidden) redraw(); } }, 5000);
function conv(from) { const a = $("usd"), b = $("vnd"); if (!a) return; const u = num(a.value), v = num(b.value); if (from === "usd") b.value = isFinite(u) ? fmt(u * rate()) : ""; else a.value = isFinite(v) ? (v / rate()).toFixed(2) : ""; }

/* ---------- overlays ---------- */
let lastFocus = null;
const openOv = id => { lastFocus = document.activeElement; $(id).hidden = false; document.body.classList.add("lock"); const f = $(id).querySelector("[autofocus],.x"); if (f) f.focus(); };
function closeOv() { clearTimeout(sT); ["lb", "drv", "story", "find"].forEach(i => { $(i).hidden = true; $(i).innerHTML = ""; }); document.body.classList.remove("lock"); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); lastFocus = null; }
const xbtn = `<button class="x" type="button" data-close aria-label="Close">${ic("i-x")}</button>`;
let lbS = [];
function lightbox(k, set) { lbS = set; $("lb").innerHTML = `${xbtn}<div class="gal full"><div class="gs" tabindex="0">${set.map(z => `<figure>${im(z, "full")}</figure>`).join("")}</div>${set.length > 1 ? `<button class="gn l" type="button" data-gn="-1" aria-label="Previous photo">${ic("i-left")}</button><button class="gn r" type="button" data-gn="1" aria-label="Next photo">${ic("i-right")}</button>` : ""}</div><div class="lbc" id="lbc"></div>`; openOv("lb"); const s = $("lb").querySelector(".gs"), i = Math.max(0, set.indexOf(k)); s.scrollLeft = i * s.clientWidth; lbCap(i); }
function lbCap(i) { const k = lbS[i], p = ph.photos[k], c = $("lbc"); if (!p || !c) return; c.innerHTML = `<b>${esc(p.cap)}</b><span>Photo: ${esc(p.by)}${!/wikimedia/.test(p.page) ? "" : `, ${p.licurl ? `<a href="${esc(safeUrl(p.licurl))}" target="_blank" rel="noopener">${esc(p.lic)}</a>` : esc(p.lic)}, via <a href="${esc(safeUrl(p.page))}" target="_blank" rel="noopener">Wikimedia Commons</a>`}${lbS.length > 1 ? ` · ${i + 1} of ${lbS.length}` : ""}</span>`; }
function driver(i) { const h = HOT[i], line = `Làm ơn chở tôi đến ${h.vn.split("·")[0].trim()}`; $("drv").innerHTML = `${xbtn}<div class="dv"><small>Làm ơn chở tôi đến · Please take me to</small><h2 lang="vi">${esc(h.vn)}</h2><p lang="vi">${esc(h.ad)}</p>${h.tel ? `<a href="tel:${h.tel.replace(/\s/g, "")}">${esc(h.tel)}</a>` : ""}<div class="row"><button class="btn dk" type="button" data-say="${esc(line)}">${ic("i-say")}Say it</button><button class="btn" type="button" data-copy="${esc(h.ad)}">Copy address</button><button class="btn" type="button" data-grab="${esc(h.en + ", " + h.ad)}">Grab</button></div></div>`; openOv("drv"); }

let sI = 0, sL = [], sT = null, sEnd = 0, sLeft = 0;
const SEC = 7000;
function storyOpen() { sL = plan(DAYS[ui.day].k).filter(x => pics(x).length || guide(x.id).f || x.order); if (!sL.length) return; sI = 0; $("story").className = "ov c-" + DAYS[ui.day].cc; $("story").innerHTML = " "; openOv("story"); storyShow(); }
function storyShow() {
  clearTimeout(sT); const x = sL[sI]; if (!x) { closeOv(); return; }
  const g = guide(x.id), p = pics(x), k = p[0] || dayPics(DAYS[ui.day])[0];
  $("story").classList.remove("paused");
  $("story").innerHTML = `<div class="sbg">${im(k, "full", "", 1)}</div><div class="sbars">${sL.map((_, i) => `<div class="${i < sI ? "done" : i === sI ? "cur" : ""}"><i></i></div>`).join("")}</div><button class="zl" type="button" data-st="-1" aria-label="Previous stop"></button><button class="zr" type="button" data-st="1" aria-label="Next stop"></button>${xbtn}<div class="stx"><small>${sI + 1} of ${sL.length}</small><div class="big">${esc(x.time)}</div><h2>${esc(x.title)}</h2><p>${esc(g.f ? g.f[0] : x.sub || "")}</p>${g.l ? `<div class="lk"><b>Look for</b>${esc(g.l)}</div>` : x.order ? `<div class="lk"><b>Order</b>${esc(x.order)}</div>` : ""}<button class="btn" type="button" data-goto="${esc(x.id)}">Open this stop</button></div>`;
  const nk = sL[sI + 1] && pics(sL[sI + 1])[0]; if (nk) new Image().src = `img/${nk}.webp`;
  sLeft = SEC; run();
}
const run = () => { sEnd = Date.now() + sLeft; clearTimeout(sT); sT = setTimeout(() => { sI++; storyShow(); }, sLeft); };
let held = 0;
$("story").addEventListener("pointerdown", e => { if (e.target.closest(".x,.btn")) return; held = Date.now(); clearTimeout(sT); sLeft = Math.max(400, sEnd - Date.now()); $("story").classList.add("paused"); });
["pointerup", "pointercancel"].forEach(v => document.addEventListener(v, () => { if ($("story").hidden || !$("story").classList.contains("paused")) return; $("story").classList.remove("paused"); run(); }));

/* ---------- search ---------- */
let IDX = null;
const index = () => [...items.map(x => ({ t: x.title, s: `${nice(x.day)}, ${x.time}`, w: [x.title, x.sub, x.order, x.q, x.type].join(" "), a: `data-goto="${esc(x.id)}"`, img: pics(x)[0], i: "i-" + x.type })), ...TODO().map(r => ({ t: r.t, s: isDone(r) ? "Done" : "To do, " + dueLabel(r)[0].replace(/^./, c => c.toLowerCase()), w: r.t + " " + (r.how || ""), a: `data-nav="#book"`, i: "i-check" })), ...HIT.map(h => ({ t: h.n, s: `${h.a}, ${h.c}`, w: [h.n, h.a, h.o, h.c, h.k].join(" "), a: `data-ext="${esc(gmap(h.n + ", " + h.a + ", " + (h.c === "Saigon" ? "Ho Chi Minh City" : h.c)))}"`, i: "i-pin" })), ...DISH.map(x => ({ t: x.vn, s: `${x.en}, ${x.c}`, w: x.vn + " " + x.en + " " + x.w, a: `data-nav="#eat"`, img: (ph.dishes || {})[x.id], i: "i-food" })), ...PHR.map(x => ({ t: x.v, s: x.e, w: x.v + " " + x.e, a: `data-say="${esc(x.v)}"`, i: "i-say" })), ...TIPS.map(x => ({ t: x.t, s: x.s, w: x.t + " " + x.s, a: `data-nav="#more/tips"`, i: "i-star" })), ...HOT.map((h, i) => ({ t: h.en, s: "Show the driver", w: h.en + " " + h.ad + " hotel address driver", a: `data-drv="${i}"`, i: "i-hotel" }))].map(z => Object.assign(z, { p: plain(z.w), pt: plain(z.t) }));
function findOpen() { IDX = index(); $("find").innerHTML = `<div class="fb"><div class="fi">${ic("i-search")}<input id="q" type="search" autofocus autocomplete="off" placeholder="Search stops, food, phrases, addresses" aria-label="Search">${xbtn}</div><div id="fr" class="fr"></div></div>`; openOv("find"); $("q").focus(); results(""); }
function results(v) {
  const q = plain(v).trim().split(/\s+/).filter(Boolean), r = !q.length ? [] : IDX.map(z => [z, q.every(w => z.p.includes(w)) ? q.reduce((s, w) => s + (z.pt.startsWith(w) ? 4 : z.pt.includes(w) ? 2 : 1), 0) : 0]).filter(z => z[1]).sort((a, b) => b[1] - a[1]).slice(0, 24).map(z => z[0]);
  $("fr").innerHTML = !q.length ? `<p class="dim">Try "egg coffee", "driver", "beef" or "Dec 31".</p>` : r.length ? r.map(z => `<button type="button" class="mini" ${z.a}><span class="th">${z.img ? im(z.img) : ""}${ic(z.i)}</span><span><b>${esc(z.t)}</b><small>${esc(z.s)}</small></span></button>`).join("") : `<p class="dim">Nothing matches "${esc(v)}".</p>`;
}

/* ---------- actions ---------- */
let tt; const toast = m => { const e = $("toast"); e.textContent = m; e.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => e.classList.remove("show"), 2200); };
async function copy(v, ok) { try { await navigator.clipboard.writeText(v); toast(ok || "Copied"); } catch { const t = document.createElement("textarea"); t.value = v; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select(); const k = document.execCommand("copy"); t.remove(); toast(k ? ok || "Copied" : v); } }
function say(v) { const s = window.speechSynthesis; if (!s) { toast("This phone can't read it out loud"); return; } s.cancel(); const u = new SpeechSynthesisUtterance(v); u.lang = "vi-VN"; u.rate = .85; const vs = s.getVoices(), b = vs.find(z => /^vi/i.test(z.lang)); if (b) u.voice = b; else if (vs.length) toast("No Vietnamese voice on this phone, so it may sound off"); s.speak(u); }
const saveMem = (id, patch) => { mem[id] = Object.assign({}, mem[id] || {}, patch, { at: new Date().toISOString() }); if (!store.set("vn-mem", mem)) toast("This phone's storage is full or blocked"); };
/* calendar file */
const icsT = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
const icsE = s => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
function fold(l) { const b = new TextEncoder(), o = []; let c = "", n = 0; for (const ch of l) { const s = b.encode(ch).length; if (n + s > 73) { o.push(c); c = " "; n = 1; } c += ch; n += s; } o.push(c); return o.join("\r\n"); }
function ics(which) {
  const l = items.filter(x => instant(x) && (which === "*" || (which === "booked" ? x.status !== "idea" : x.id === which))); if (!l.length) { toast("No fixed time for that one"); return; }
  const ev = x => { const a = instant(x), m = /lands (\d+:\d+[ap]m)/.exec(x.sub || ""); let e = a + (mins(x) || (x.type === "hotel" ? 30 : 60)) * 6e4; if (m) { const o = x.id === "mh759" ? 8 : 7, z = Date.parse(x.day + "T00:00:00Z") + toMin(m[1]) * 6e4 - o * 36e5; if (z > a) e = z; } return ["BEGIN:VEVENT", `UID:${x.id}-vietnam-2026@raahul2211.github.io`, `DTSTAMP:${icsT(Date.now())}`, `DTSTART:${icsT(a)}`, `DTEND:${icsT(e)}`, `SUMMARY:${icsE((stat(x) === "todo" ? "To book: " : "") + x.title)}`, x.q ? `LOCATION:${icsE(x.q)}` : "", `DESCRIPTION:${icsE([x.sub, x.order ? "Order: " + x.order : ""].filter(Boolean).join("\n"))}`, ...(x.type === "flight" ? ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Flight", "TRIGGER:-PT3H", "END:VALARM"] : []), "END:VEVENT"].filter(Boolean); };
  const t = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vietnam with Mom//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Vietnam with Mom", ...l.flatMap(ev), "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: "text/calendar;charset=utf-8" })); a.download = which === "*" || which === "booked" ? "vietnam-with-mom.ics" : `${which}.ics`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4); toast(l.length > 1 ? `${l.length} events ready to add` : "Event ready to add");
}
/* phone to phone: ticks travel in the part of the link after #, which never reaches a server */
const pack = o => { const b = new TextEncoder().encode(JSON.stringify(o)); let s = ""; b.forEach(c => s += String.fromCharCode(c)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unpack = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))));
async function share(title, text, url) { if (navigator.share) { try { await navigator.share(Object.assign({ title }, text ? { text } : {}, url ? { url } : {})); return; } catch (e) { if (e.name === "AbortError") return; } } copy(url || text, url ? "Link copied. Paste it in a message" : "Copied"); }
function importSync() {
  let o = null; try { o = unpack(location.hash.slice(6)); } catch {} history.replaceState(null, "", location.pathname + location.search + "#more/memories");
  if (o && typeof o === "object") {
    let n = 0; const known = new Set([...items.map(x => x.id), ...DISH.map(x => "dish-" + x.id)]), T = new Set(TODO().map(r => r.id)), D = new Set(DISH.map(x => x.id));
    for (const [k, v] of Object.entries(o.d || {})) if (T.has(k) && v && !own[k]) { own[k] = true; n++; }
    for (const [k, v] of Object.entries(o.t || {})) if (D.has(k) && v && !tried[k]) { tried[k] = true; n++; }
    for (const [k, v] of Object.entries(o.m || {})) { if (!known.has(k) || !v || typeof v !== "object") continue; const c = mem[k] || {}, note = String(v.note || "").slice(0, 600), m = Object.assign({}, c, { done: !!(c.done || v.done), love: !!(c.love || v.love), note: !c.note ? note : !note || c.note.includes(note) ? c.note : (c.note + "\n" + note).slice(0, 1200), at: v.at || c.at }); if (JSON.stringify(m) !== JSON.stringify(c)) { mem[k] = m; n++; } }
    store.set("vn-done", own); store.set("vn-tried", tried); store.set("vn-mem", mem); toast(n ? `Added ${plural(n, "update")} from the other phone` : "Already up to date");
  } else toast("That link was cut off. Ask for it again");
  route();
}
async function offline(btn) {
  if (!("caches" in window)) { toast("This browser can't save it. Try Safari or Chrome"); return; }
  btn.disabled = true; const p = $("offp"), t = $("offt"); p.hidden = false; const ks = Object.keys(ph.photos), files = ["./", "index.html", "css/app.css", "js/app.js", "js/trip.js", "data.json", "feed.json", "photos.json", "manifest.webmanifest", "icon-192.png", "vendor/leaflet.js", "vendor/leaflet.css", ...["space-grotesk", "inter", "jetbrains-mono"].flatMap(f => ["latin", "latin-ext", "vietnamese"].map(s => `fonts/${f}-${s}-wght-normal.woff2`)), ...ks.flatMap(k => [`img/t/${k}.webp`, `img/${k}.webp`])];
  const c = await caches.open("vietnam-files"); let n = 0, bad = 0; const q = files.slice();
  await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const f = q.shift(); try { if (!/img\/|fonts\//.test(f) || !(await c.match(f))) { const r = await fetch(f, { cache: "no-cache" }); if (!r.ok) throw 0; await c.put(f, r); } } catch { bad++; } n++; const b = $("offp"); if (b) b.firstChild.style.width = n / files.length * 100 + "%"; } }));
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
  btn.disabled = false; if (!bad) { prefs.saved = Date.now(); store.set("vn-prefs", prefs); } const e = $("offt"); if (e) e.textContent = bad ? `${bad} files didn't save. Check your connection and tap again, it picks up where it left off.` : "Saved. The whole guide now works without signal."; toast(bad ? "Almost, tap again" : "Saved for offline");
}
function recap() { const f = x => { const m = mem[x.id] || {}; return m.done || m.love || (m.note || "").trim(); }; return "Vietnam with Mom, Dec 26 to Jan 2\n" + DAYS.map(d => { const l = dayItems(d.k).filter(f); return l.length ? `\n${d.dow} ${d.d}, ${d.city}\n` + l.map(x => { const m = mem[x.id]; return "- " + x.title + (m.love ? " (loved)" : "") + ((m.note || "").trim() ? ": " + m.note.trim() : ""); }).join("\n") : ""; }).join("") + (DISH.some(x => tried[x.id]) ? "\n\nDishes: " + DISH.filter(x => tried[x.id]).map(x => x.vn).join(", ") : ""); }

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const T = e.target, c = s => T.closest(s); let b;
  if (c("[data-close]")) return closeOv();
  if (c("#opensearch")) return findOpen();
  if (b = c("[data-gn]")) { const s = b.parentNode.querySelector(".gs"); s.scrollBy({ left: +b.dataset.gn * s.clientWidth, behavior: prefs.calm ? "auto" : "smooth" }); return; }
  if (b = c("[data-st]")) { if (Date.now() - held > 350) return; sI = Math.max(0, sI + +b.dataset.st); return storyShow(); }
  if (b = c("[data-lb]")) return lightbox(b.dataset.lb, b.dataset.set.split(","));
  if (b = c("[data-goto]")) return goTo(b.dataset.goto);
  if (b = c("[data-nav]")) { closeOv(); location.hash = b.dataset.nav; return; }
  if (b = c("[data-ext]")) { window.open(b.dataset.ext, "_blank", "noopener"); return; }
  if (b = c("[data-day]")) return pickDay(+b.dataset.day, b.dataset.top !== undefined);
  if (b = c("[data-o]")) { const id = b.dataset.o, was = ui.openId, top = b.getBoundingClientRect().top; ui.openId = was === id ? null : id; for (const k of [was, id]) { const x = k && items.find(z => z.id === k), el = k && $("s-" + k); if (x && el) el.outerHTML = card(x); } const nb = document.querySelector(`[data-o="${CSS.escape(id)}"]`); if (nb) { scrollBy(0, nb.getBoundingClientRect().top - top); nb.focus({ preventScroll: true }); if (ui.openId === id && nb.getBoundingClientRect().top > innerHeight * .45) show(id); } return; }
  if (b = c("[data-mode]")) { ui.mode = b.dataset.mode; const y = scrollY; draw(); scrollTo(0, y); return; }
  if (b = c("[data-f]")) { ui.filter = b.dataset.f; const s = document.querySelector(".fil").scrollLeft, y = scrollY; draw(); document.querySelector(".fil").scrollLeft = s; scrollTo(0, y); return; }
  if (b = c("[data-play]")) return storyOpen();
  if (b = c("[data-drv]")) { if (!$("find").hidden) closeOv(); return driver(+b.dataset.drv); }
  if (b = c("[data-copy]")) return copy(b.dataset.copy);
  if (b = c("[data-say]")) return say(b.dataset.say);
  if (b = c("[data-grab]")) { copy(b.dataset.grab, phone ? "Address copied. Paste it as the drop-off" : "Address copied for Grab"); if (phone) setTimeout(() => { location.href = "grab://open?screenType=BOOKING"; }, 350); return; }
  if (b = c("[data-ics]")) return ics(b.dataset.ics);
  if (b = c("[data-dish]")) { const id = b.dataset.dish; tried[id] = !tried[id]; store.set("vn-tried", tried); saveMem("dish-" + id, { tried: tried[id] }); redraw(); if (tried[id]) toast("Stamped"); return; }
  if (b = c("[data-m]")) { const id = b.dataset.id, k = b.dataset.m, v = !((mem[id] || {})[k]); saveMem(id, { [k]: v }); redraw(); if (v) toast(k === "love" ? "Added to Memories" : "Marked done"); return; }
  if (b = c("[data-pc]")) { ui.dish = b.dataset.pc; return redraw(); }
  if (b = c("[data-hc]")) { ui.hc = b.dataset.hc; return redraw(); }
  if (b = c("[data-hk]")) { ui.hk = b.dataset.hk; return redraw(); }
  if (b = c("[data-note]")) { $("vnd").value = fmt(+b.dataset.note); return conv("vnd"); }
  if (c("[data-unit]")) { prefs.c = !prefs.c; store.set("vn-prefs", prefs); return redraw(); }
  if (c("[data-autorate]")) { manual = false; rateInfo = null; store.del("vn-rate2"); return redraw(); }
  if (c("[data-recap]")) return share("Vietnam with Mom", recap());
  if (c("[data-share]")) return share("Vietnam with Mom", "", location.origin + location.pathname + "#sync=" + pack({ d: own, t: tried, m: Object.fromEntries(Object.entries(mem).filter(([, v]) => v.done || v.love || v.note)) }));
  if (b = c("[data-offline]")) return offline(b);
  if (c("[data-reload]")) return location.reload();
  if (c('#tabs a[href="#days"]') && ui.view === "days") { e.preventDefault(); scrollTo({ top: 0, behavior: "smooth" }); return; }
  if ((b = c("#tabs a")) && b.classList.contains("on") && !ui.sub) scrollTo({ top: 0, behavior: "smooth" });
});
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "q") return results(t.value);
  if (t.id === "usd") return conv("usd"); if (t.id === "vnd") return conv("vnd");
  if (t.id === "rate") { const r = num(t.value); if (r > 5000 && r < 100000) { manual = true; rateInfo = { rate: r, manual: true }; store.set("vn-rate2", rateInfo); conv("usd"); } return; }
  if (t.dataset.notefor) { clearTimeout(t._t); t._t = setTimeout(() => saveMem(t.dataset.notefor, { note: t.value }), 400); }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.todo) { own[t.dataset.todo] = t.checked; store.set("vn-done", own); if (navigator.vibrate) navigator.vibrate(8); if (t.checked) toast("Ticked off"); setTimeout(redraw, 260); return; }
  if (t.dataset.pref) { prefs[t.dataset.pref] = t.checked; store.set("vn-prefs", prefs); redraw(); return; }
  if (t.dataset.code) { const v = t.value.trim(); if (v) codes[t.dataset.code] = v; else delete codes[t.dataset.code]; store.set("vn-codes", codes); toast(v ? "Saved on this phone only" : "Removed"); return; }
  if (t.dataset.notefor) { clearTimeout(t._t); saveMem(t.dataset.notefor, { note: t.value }); toast("Memory saved"); }
});
document.addEventListener("keydown", e => {
  const ov = ["story", "lb", "drv", "find"].find(i => !$(i).hidden);
  if (e.key === "Escape" && ov) return closeOv();
  if (ov === "story" && /Arrow(Left|Right)/.test(e.key)) { sI = Math.max(0, sI + (e.key === "ArrowRight" ? 1 : -1)); return storyShow(); }
  if (ov === "lb" && /Arrow(Left|Right)/.test(e.key)) { const s = $("lb").querySelector(".gs"); e.preventDefault(); s.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * s.clientWidth }); return; }
  if (ov === "find" && e.key === "Enter" && e.target.id === "q") { e.preventDefault(); const f = $("fr").querySelector("button"); if (f) f.click(); return; }
  if (ov && e.key === "Tab") { const f = [...$(ov).querySelectorAll("button,a,input,[tabindex='0']")].filter(z => z.offsetParent); if (!f.length) return; const a = f[0], z = f.at(-1); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } return; }
  if (!ov && !typing() && (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key === "k"))) { e.preventDefault(); findOpen(); }
  if (!ov && e.target.closest && e.target.closest(".strip") && /Arrow(Left|Right)/.test(e.key)) { e.preventDefault(); pickDay(Math.max(0, Math.min(7, ui.day + (e.key === "ArrowRight" ? 1 : -1)))); const b = document.querySelector('.dbtn[aria-selected="true"]'); if (b) b.focus(); }
});
addEventListener("hashchange", route); addEventListener("popstate", () => { closeOv(); route(); });
const net = () => { $("offbar").hidden = navigator.onLine; }; addEventListener("online", () => { net(); pull(); }); addEventListener("offline", net);

/* ---------- data: network first, last good copy if that fails ---------- */
async function getJSON(name) { try { const r = await fetch(name, { cache: "no-cache", signal: AbortSignal.timeout(8000) }); if (!r.ok) throw r.status; const j = await r.json(); store.set("vn-copy-" + name, j); return j; } catch { return store.get("vn-copy-" + name, null); } }
let sig = "";
async function pull() { const [d, f, p] = await Promise.all([getJSON("data.json"), getJSON("feed.json"), getJSON("photos.json")]); if (d) live = Object.assign({ items: {}, todo: {}, todos: {} }, d); if (f) feed = Object.assign({ needs: [], log: [], runs: [] }, f); if (p) ph = Object.assign({ stops: {}, dishes: {}, days: {}, ll: {}, approx: [], guide: {} }, p); const s = JSON.stringify([d, f, p]).length + ":" + JSON.stringify([d, f]); if (s !== sig) { sig = s; merge(); return true; } return false; }
document.addEventListener("visibilitychange", async () => { if (!document.hidden) { if (await pull()) redraw(); weather(); } });

/* first paint from the saved copy, then the live one */
for (const [n, set] of [["data.json", v => live = Object.assign(live, v)], ["feed.json", v => feed = Object.assign(feed, v)], ["photos.json", v => ph = Object.assign(ph, v)]]) { const v = store.get("vn-copy-" + n, null); if (v) set(v); }
merge(); net();
if (Object.keys(ph.photos).length) { route(); pull().then(ch => { if (ch) redraw(); weather(); }); } else pull().then(() => { route(); weather(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
