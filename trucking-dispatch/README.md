# Sun Dispatch v1 (trucking dispatch app)

Built for Sun Marketing Enterprises LLC. It is a two-sided platform:

- **Drivers** find loads for free (`Find loads`), call the poster, or send their details.
- **Truck owners, brokers and shippers** post loads directly (`Post a load`), check any carrier or broker (`Check authority`), search the national directory (`Directory`), and build call lists (`Leads`). `Get found` is where the paid plans will live.

**Status:** runs locally only. Nothing is deployed, no payment is taken, no email is sent, and no paid data source is used.

## Data

The only outside data is the free **FMCSA Company Census File**: data.transportation.gov dataset `az4n-8mr2`, about 4.5 million USDOT registrations. It is pulled through the public Socrata (SODA) endpoint in 100,000-row pages ordered by `:id`. No key or sign-up is needed.

- The fetch keeps 71 of the 147 columns (identity, status, dockets, contact, address, fleet, cargo). Run `node scripts/fetch-census.js --all-columns` to keep all of them.
- The census is a directory of companies. **It has no load postings.** Every load on the board is posted in this app. `src/loadboard/` is the slot for a licensed load-board partner later.
- The authority check uses USDOT status and MC/MX/FF docket status. **The census has no insurance filings and no authority grant types.** Those come from FMCSA Licensing & Insurance. Every company page links to the FMCSA SAFER snapshot so you can confirm before you tender freight.

## Run it

You need Node.js 22.13 or newer. There are no npm dependencies. SQLite is built into Node.

```bash
cd trucking-dispatch
npm run fetch-data      # downloads ~46 pages (~1.4 GB of CSV) into data/raw/, resumable
npm run build-db        # builds data/census.db (SQLite + full-text name search)
npm start               # http://127.0.0.1:4310
```

To try it fast, run `npm run fetch-sample` (1 page, 100,000 rows) in place of `fetch-data`, then build the database.

If you are behind a proxy, put `NODE_USE_ENV_PROXY=1` in front of the fetch command.

Tests: `npm test`. They use small fixtures and need no download.

Settings (environment variables, all optional): `PORT` (default 4310), `HOST` (default `127.0.0.1`, so the app is only reachable from your own computer), `DATA_DIR` (default `./data`), and `LOADBOARD_PARTNER` (only a stub in v1).

## Layout

```
scripts/fetch-census.js   SODA downloader (paged, resumable, retries on 429/5xx)
scripts/build-db.js       CSV -> data/census.db with indexes + FTS5
scripts/columns.js        which census columns are kept, cargo labels
src/server.js             HTTP server + JSON API + static files (node:http)
src/census.js             lookup, authority verdict, directory search
src/loads.js              load posting, driver board, driver interest, manage codes
src/loadboard/            provider interface: local (this app) + partner stub
src/schema.js             SQLite schemas (census.db read-only, app.db for user data)
public/                   front end (plain HTML/CSS/JS, strict CSP, no external calls)
test/                     node:test suites
data/                     downloaded and generated files (git-ignored)
```

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/lookup?q=MC-123456` | USDOT or MC lookup with authority verdict |
| GET | `/api/companies/:dot` | Full company record |
| GET | `/api/search?state=&city=&type=&status=&authority=&operation=&fleet=&cargo=&addedSince=&hasPhone=&hazmat=&q=&sort=&page=` | Directory search |
| GET | `/api/cities?state=TX&prefix=DAL` | City suggestions |
| GET | `/api/leads.csv?<same filters>&max=5000` | Lead export (max 25,000 rows) |
| GET/POST/DELETE | `/api/lists`, `/api/lists/:id` | Saved lead lists |
| GET/POST | `/api/loads` | Driver board / post a load |
| POST | `/api/loads/:id/interest` | Driver asks for a load |
| GET | `/api/loads/:id/manage` | Poster sees the drivers who asked (needs `X-Manage-Token`) |
| POST | `/api/loads/:id/status` | Mark a load open, covered or cancelled (needs `X-Manage-Token`) |
| POST | `/api/listing-requests` | "Get found" early-access request (no payment) |

## Plugging in a load-board partner later

Implement `search()` in `src/loadboard/partner.js` so it returns loads in the same shape as `Loads.publicView()`, read credentials from environment variables, and set `LOADBOARD_PARTNER=<id>`. The driver board merges all sources and shows an error per source if one fails. A partner agreement and its cost need the owner's approval first.
