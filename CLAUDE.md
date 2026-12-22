# Notes for Claude

Public repo and public site. Never commit booking codes, prices paid, seat numbers, passport or visa numbers, email addresses or the private page's link. `build.py` blocks these; if it stops, fix the data, never the check.

Scheduled runs change only `data.json`, `feed.json`, `photos.json` and `img/`. The design (`index.html`, `css/`, `js/`, `sw.js`) changes only when Raahul asks.

Before a push: `python3 scripts/check.py`. After changing the design: `node tests/smoke.cjs`. After a push: `python3 scripts/check.py --live`.

- Times look like `4:15pm`, days like `2026-12-27`, always the local time of the place. The app runs on Vietnam time.
- Preview any moment: `?now=2026-12-27T14:20`.
- Plain words, no em dashes. Neither traveler eats beef.
- Ticks, stamps, memories and typed-in booking codes live only in each phone's browser. Don't rename the `vn-` storage keys.
- If you change which files the app loads, update `CORE` in `sw.js` and the list in `offline()` in `js/app.js`.
