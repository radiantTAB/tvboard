# TV Board

A full-screen "Glance"-style board for a TV browser: live sports scores and upcoming games in tiles, a
weather strip with current conditions and the hourly forecast, and a clock. Dark, no scrolling, readable
from across the room, auto-refreshing. Pure static HTML/CSS/JS — no build step, no server, no API keys.

```
.
  index.html      the board (open this on the TV)
  settings.html   leagues, favorite teams, weather location, panels, refresh timing
  css/            board.css, settings.css
  js/             config.js (settings + helpers), espn.js (scores), weather.js (Open-Meteo),
                  board.js (board page), settings.js (settings page), demo.js (sample data)
```

## Data sources (free, no key)

| Feed | Endpoint |
|---|---|
| Scores | `https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/scoreboard` (NFL, NBA, NHL, MLB, college football `groups=80`, men's/women's college basketball `groups=50`) |
| Team lists (settings page) | `https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/teams?limit=1000` |
| Team logos | `https://a.espncdn.com/i/teamlogos/...` (URL comes from the feed) |
| Weather | `https://api.open-meteo.com/v1/forecast` (current + hourly + daily, `timezone=auto`) |
| Place search | `https://geocoding-api.open-meteo.com/v1/search` |
| Betting lines | included in the ESPN scoreboard (`competitions[0].odds`): spread, moneyline, over/under |
| Market indexes | Yahoo Finance chart API, fetched **server-side** by the scheduled GitHub Actions job (browsers can't call it) into `data/finance.json`; symbols in `symbols.txt` |
| Bitcoin | CoinGecko simple price, live from the browser every minute (Coinbase spot as backup) |
| News ticker | RSS from Fox News and ABC News, fetched by the same job into `data/news.json`; sources in `news-feeds.txt` |

All calls are made from the browser with plain `fetch`; both services send permissive CORS headers.
ESPN's endpoints are undocumented and could change — the board keeps the last good data and shows
"feed error" in the top-right if one stops responding.

## Settings

Everything is saved in the browser's `localStorage` under `tvboard.settings.v1`. Open
`settings.html` (or the dim gear in the bottom-right corner of the board, or press `S`).

- **Leagues** — NFL, NBA, NHL, MLB, college football, men's and women's college basketball.
- **Favorite teams** — pinned to the front of the board and marked with ★.
- **Weather** — any place via Open-Meteo search; default is Middletown, OH. °F or °C.
- **Panels** — scores, current weather, hourly strip, clock. Turning scores off gives weather the whole screen.
- **Filters** — favorites only; college games only when a ranked team (or a favorite) is playing; 24-hour clock.
- **Timing** — score refresh (30 s to 5 min), page rotation, how many days of upcoming games.
- **Markets** — turn the strip on/off and choose which of the job's symbols to show.
- **Betting lines** — spread and moneyline next to each team's record, over/under on the bottom line of the tile.
- **News ticker** — scrolling headlines along the bottom; the hourly forecast strip is off by default but can be turned back on.

**Getting settings onto a TV**: the settings page shows a link with the settings encoded in it. Open that
link once on the TV (or Fire Stick / mini PC) and the board stores them there, then strips them from the URL.
The JSON box under "Advanced" does the same by hand.

## Board behaviour

- Tiles are sorted favorites → live → upcoming (by start time) → final. Up to 8 tiles per page; more games
  rotate through pages (dots at the bottom; ← / → on a keyboard or remote also page).
- Pregame tiles show start time, records, TV network and (for neutral-site games) the venue.
  Live tiles show period/clock, possession and down & distance (football) or outs (baseball).
  Final tiles dim the loser.
- Scores refresh on the chosen interval, weather every 10 minutes, and the page reloads itself every 12 hours.
  It also refreshes immediately when the tab becomes visible again.
- `index.html?demo=1` renders sample data so you can check the layout without network access.
- `check.html` fetches every feed from the current browser and shows OK / FAIL per source.

## Scheduled job

`.github/workflows/pages.yml` runs every 15 minutes (and on every push): it runs `scripts/fetch-finance.mjs`
and `scripts/fetch-news.mjs`, which write `data/finance.json` and `data/news.json`, then publishes the whole
folder to GitHub Pages. If a source fails, the finance script keeps the previously published value for that
symbol and marks it `stale`. GitHub pauses scheduled workflows in a repository with no pushes for 60 days;
any commit restarts them.

## Hosting

It's a folder of static files, so anything that serves files works:

- **GitHub Pages** — push this repo and point Pages at the `main` branch root and open
  `https://<user>.github.io/<repo>/`.
- **Netlify / Cloudflare Pages / Vercel** — drag-and-drop the folder, or point the site at the repo root with no build command.
- **Own box / mini PC** — any web server (`python3 -m http.server`, nginx, Caddy). Opening `index.html`
  straight from disk (`file://`) works too in Chrome and Edge.

On a TV: open the URL in the browser, go full screen (F11 on a PC browser; Silk on Fire TV hides its chrome
after a few seconds), and turn off the device's screen timeout.
