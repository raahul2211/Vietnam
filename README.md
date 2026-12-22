# Vietnam with Mom

Trip guide, Dec 26, 2026 to Jan 2, 2027. Live at https://raahul2211.github.io/Vietnam/

| File | What it is |
| --- | --- |
| `index.html`, `css/app.css`, `js/app.js` | The app |
| `js/trip.js` | Base plan, guide notes, dishes, tips |
| `data.json` | Live plan from Gmail: bookings, changes, exchange rate |
| `feed.json` | "Needs you" list and update history |
| `photos.json`, `img/` | Photos with credits, map pins, notes for new stops |
| `build.py` | Writes `data.json` and `feed.json`, and stops if anything private would be published |
| `scripts/check.py`, `tests/smoke.cjs` | Checks and stress test |
| `scripts/photos.py` | Adds a photo, pin or notes to a stop |

A scheduled run twice a day reads Gmail, updates the plan, fills in anything missing, tests the site and publishes.

Photos are from Wikimedia Commons; each one shows its photographer and license. Maps are OpenStreetMap, weather is Open-Meteo, fonts are under the SIL Open Font License.
