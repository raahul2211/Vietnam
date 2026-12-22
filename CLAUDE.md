# Notes for Claude

Public repo and public site. Never commit booking codes, prices paid, seat numbers, passport or visa numbers, email addresses or the private page's link. `build.py` blocks these; if it stops, fix the data, never the check.

Scheduled runs change only `data.json`, `feed.json`, `photos.json` and `img/`. The design (`index.html`, `css/`, `js/`, `sw.js`) changes only when Raahul asks.

Before a push: `python3 scripts/check.py`. After changing the design: `node tests/smoke.cjs`. After a push: `python3 scripts/check.py --live`.

- Times look like `4:15pm`, days like `2026-12-27`, always the local time of the place. The app runs on Vietnam time.
- Preview any moment: `?now=2026-12-27T14:20`.
- Plain words, no em dashes. Neither traveler eats beef.
- Ticks, stamps, memories and typed-in booking codes live only in each phone's browser. Don't rename the `vn-` storage keys.
- If you change which files the app loads, update `CORE` in `sw.js` and the list in `offline()` in `js/app.js`.

## The timed plan

`js/trip.js` (BASE) is the current list of stops. If a list of stop ids anywhere else disagrees, this one wins. `data.json` items override it field by field, so a stale `time` there beats the base plan.

Every stop has these on top of the basics. Keep them right when a booking changes a time, and set them on new bookings:

- `end`: finish time, like `5:30pm`.
- `leg`: how to get here from the stop before, `mode|minutes|km|leave at|note|from`. Mode is walk, grab, car, pickup or wait. Leave a part blank if you don't know it; never guess a distance.
- `fix`: set when they can't be late (flights, shows, pickups).
- `spare`: a reason, for extras left out of the timing. `inc`: already included in something booked.

When a time moves, check the stop before and after: the leave-by time still has to work. If it doesn't, put it in "needs" and say which two things clash.

More than one chat edits this repo. Always pull first, never force push, and keep work you didn't make. Commit messages have no session links or co-author lines.
