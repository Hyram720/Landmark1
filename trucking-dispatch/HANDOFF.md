# Handoff entry for SunMarketingOS\Projects\AI Marketing Workflow\Handoffs.md

Paste the entry below at the bottom of Handoffs.md. Claude could not open that file: it is on your Windows computer, and this cloud session had no access to it. Claude worked from the brief in your chat message.

---

## FROM CLAUDE - 2026-12-04 - Trucking dispatch app v1 (Sun Dispatch): built, runs locally

**Status:** v1 runs locally. Nothing is live. $0 spent, no sign-ups, no emails sent, no secrets in files, no paid load-board API. The code is on GitHub branch `claude/amazing-bohr-nu6idb` (draft PR, not merged, main untouched), folder `trucking-dispatch/`.

### What was built
- **Data:** pulled the full FMCSA Company Census File (data.transportation.gov `az4n-8mr2`) through the public SODA endpoint, 46 pages of 100,000 rows: **4,538,706 records**, matching the source count exactly. Kept 71 of the 147 columns (all 147 with `--all-columns`). Loaded into SQLite with indexes and name search. Counts: 2,249,622 active USDOTs, 2,137,986 active carriers, 124,726 active brokers, 680,116 with an active MC/MX/FF docket.
- **1. Carrier and broker lookup and authority check** (`Check authority`): by USDOT or MC (a bare number is tried as both). Gives a plain verdict (Active authority / No MC docket / Docket inactive / USDOT inactive), plus fleet, drivers, officers, phone, address, cargo, safety rating, and a link to the FMCSA SAFER snapshot.
- **2. Search and filters** (`Directory`): name, state, city (with suggestions), carrier/broker, USDOT status, docket status, interstate/intrastate, fleet size, cargo, hazmat, registered-since, has-phone; sort by fleet, newest, or name; paging.
- **3. Post a load + driver view:** brokers, owners and shippers post loads (`Post a load`). The poster's MC/USDOT is checked against the census and a **Verified** badge is shown when it is active. Drivers browse and filter open loads (`Find loads`), tap to call, or send their details. The poster gets a private manage code to see interested drivers (also checked against the census) and to mark the load covered or cancelled.
- **4. Lead list** (`Leads`): presets (new authorities in the last 90 days, owner-operators, small fleets, active brokers, reefer carriers), saved lists, and CSV export (up to 25,000 rows, protected against spreadsheet formula injection).
- **Get found** page: Free / Featured listing / Lead access plans with an "early access" request form. No payment is taken. Requests are stored locally only.
- **Room for a licensed load board:** `src/loadboard/` has a provider interface. The driver board merges every source; `partner.js` is an empty stub, turned on by the `LOADBOARD_PARTNER` setting.
- 13 automated tests pass (`npm test`). Checked in a browser at desktop and phone width.

### How to run (Windows, macOS or Linux; Node.js 22.13+, no npm installs)
```
git fetch origin claude/amazing-bohr-nu6idb
git checkout claude/amazing-bohr-nu6idb
cd trucking-dispatch
npm run fetch-data     (~12 min, ~1.4 GB, resumable; use "npm run fetch-sample" for a 100k-row test)
npm run build-db       (~2-3 min, makes data/census.db, ~1.8 GB)
npm start              then open http://127.0.0.1:4310
```
The app listens on your own computer only (127.0.0.1). Downloaded and generated data stays in `trucking-dispatch/data/`, which git ignores.

### Open questions for you
1. **Pricing:** the plans say "Price to be set". DispatchAI charges $49 per truck per month. A flat monthly price (not per truck) is the obvious way to undercut. What numbers should go on the page?
2. **Insurance and authority grants:** the census has no insurance filings and no authority type (common, contract, broker). Showing "insured / not insured" needs the FMCSA Licensing & Insurance data. Some of it is free, but it is a separate dataset. Add it in v2?
3. **Email column:** the census has an `email_address` column (filled for some records). Per your note, v1 does not pull it and the app says "no email". Should it be added to lead lists? It carries CAN-SPAM and privacy duties.
4. **Accounts:** v1 has no logins. Load posters use a manage code, and lead lists are shared by everyone using that copy of the app. Accounts and payments are needed before going live.
5. **Load-board partner:** which licensed partner should be approached first? Any partner deal costs money and needs your OK.
6. **Hosting:** where should it live when you approve going live? The census database is about 1.8 GB.
7. **Data refresh:** FMCSA updates the file regularly. Rerun the fetch and build monthly, or set up a scheduled refresh?
8. **Name:** "Sun Dispatch" is a working name. Keep it or rename?

### Known limits
- Two national-scale searches with no state filter (for example, every reefer carrier in the US) take 2-3 seconds. Searches filtered by state or city take under 0.1 second.
- There is no mileage calculator. The poster types the miles, and the app works out the rate per mile.
- A Verified badge proves the MC/USDOT is active. It does not prove that the person posting works for that company.
