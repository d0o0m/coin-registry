# Canadian Coin & Currency Registry: Build Plan

**What this is:** A mobile-first app for cataloguing an inherited Canadian coin and banknote collection (about 200 pill bottles plus other containers) for insurance, estate and valuation purposes. You photograph each container and its contents, record what's inside, and the app works out melt value and gets a collector-value estimate.

**Status:** The domain design (§1–§7) was approved in an earlier conversation. In December 2026 the platform moved first to Supabase, then (because Supabase's free plan allows only two projects) to **Cloudflare's free tier**. The same month a coin-trader audit (§10) added sorting before cataloguing, photo recognition, sets/bullion/errors, banknote signatures and the estate snapshot. **Kirk approves this document by asking Claude to merge it; no code is written before that.** We start from scratch: nothing from the earlier Apps Script attempt is reused.

**Owner:** Kirk. Not a developer and not a coin specialist: Claude writes all code and gives exact click-by-click steps for every dashboard task. Work goes through branches and pull requests, and **Claude merges only when Kirk says so.**

---

## 0. Architecture (read first)

**Everything runs on Cloudflare's free tier: one Worker serves the app and its API, D1 holds the data, R2 holds the photos, and Cloudflare Access puts an email login in front of all of it.** No monthly cost at this collection's size.

| Piece | Where it lives |
|---|---|
| Source code | GitHub repo `coin-registry`, **private** (no public hosting is needed any more). Code only, never data |
| App + API | One Cloudflare Worker, `coin-registry`. It serves `public/` (the page, `lib/*.js`, icons) and answers `/api/*`. Every request, page included, passes the sign-in check first (`run_worker_first`) |
| Data | Cloudflare **D1** (SQLite) database `coin-registry`: the tables in §3 |
| Photos | Cloudflare **R2** bucket `coin-photos`, private, one folder per container (D-9). The Worker streams photos out only to a signed-in user |
| Sign-in | **Cloudflare Access** (Zero Trust free plan, up to 50 users), email one-time code. It guards the workers.dev address *and* the pull-request preview addresses, so nobody can even load the page without Kirk's email |
| Claude API key | Worker secret `ANTHROPIC_API_KEY`. Never in the repo, the page, or the `settings` table |
| Outside data (§11) | Numista catalogue, a metals spot-price API, Bank of Canada exchange rates, PCGS cert lookup (Phase 4). Keys are Worker secrets (`NUMISTA_API_KEY`, `METALS_API_KEY`, `PCGS_API_TOKEN`). Called only by the Worker, results cached in D1 |
| Deploys | Cloudflare **Workers Builds** connected to the GitHub repo: merging to `main` deploys. The Worker applies any new database migrations itself on the first request after a deploy (the build token has no database rights). Each pull request also gets a private preview address; previews share the live database, so they're for looking, not for experiments |

**Privacy model.** Two locks. Access stops anyone without an approved email reaching the Worker at all. The Worker then checks Access's signed token (`Cf-Access-Jwt-Assertion`: signature against Access's published keys, audience, issuer, expiry) on every request and confirms the email is in `OWNER_EMAILS`. Until the secrets `TEAM_DOMAIN`, `ACCESS_AUD` and `OWNER_EMAILS` are set, everything answers "Setup not finished". Changes (`POST`) must also carry the app's own header and origin, so another website can't trigger them. A viewer role (executor, insurer: `VIEWER_EMAILS`, read-only) is Phase 4. There is no public URL for any photo.

**What happened to "no build step".** The front end is still plain files with no bundler: `index.html` plus `lib/*.js` loaded by `<script src>`. The Worker (`worker/index.mjs`) is bundled by Cloudflare's own tool, `wrangler`, during the Cloudflare deploy, so Kirk never runs anything. A small `package.json` exists only to pin `wrangler` and run tests.

**Pure logic** (reference tables, rule engine, valuation maths, serial patterns, ID formatting) lives in `lib/*.js`, runs in the browser, the Worker and Node, and is tested with Node's built-in runner (`node --test`). Each file ends with:
```js
if (typeof module !== 'undefined') module.exports = { /* exports */ };
```

**Layout**
```
public/                    served to the signed-in browser
  index.html               the app
  manifest.webmanifest, img/  home-screen icons
  lib/                     pure logic: ids, reference, rules, valuation, serials, images (browser only)
worker/
  index.mjs                routes: page, /api/*
  auth.mjs                 Access token + owner check
  migrate.mjs              applies migrations/ on the first request after a deploy
migrations/
  0001_init.mjs            D1 schema as SQL statements; later changes are new numbered files, never edits or drops
  index.mjs                the ordered list
test/                      node --test files (Node's built-in SQLite stands in for D1)
wrangler.jsonc             Cloudflare config: D1 + R2 bindings, assets
package.json               pins wrangler; scripts: test, check, deploy
SETUP.md                   Kirk's click-by-click Cloudflare guide
PLAN.md, CLAUDE.md, README.md
```

**IDs on SQLite.** D1 has no sequences. A `counters` table holds the next number per prefix, and issuing is one atomic statement (`UPDATE counters SET next = next + 1 WHERE prefix = ? RETURNING next - 1`). D1 runs writes one at a time, so two saves can never get the same number.

**Append-only history.** SQLite triggers refuse any `DELETE` on `valuation_history` and any `UPDATE` that changes a column other than `superseded_by`. That's the database enforcing D-3, not just the code.

**Backups.** (1) D1 Time Travel: Cloudflare can restore the database to any minute in the recent past (the window depends on plan; check the D1 docs). (2) A nightly Worker cron writes a full JSON export into R2 `backups/`. (3) **Export everything** in the app downloads CSVs plus a photo index, for a copy outside Cloudflare (Kirk's computer, Google Drive), at least monthly. For an insurance record, a copy outside Cloudflare matters: it's the one that survives a lost account.

**Free-tier fit (check Cloudflare's pricing pages; they change).** R2: 10 GB storage free (estimate 1–1.5 GB of photos). D1: 500 MB per database (the catalogue will be a few MB). Workers: 100,000 requests a day. Access: free to 50 users. Both Zero Trust and R2 ask for a payment card at signup, but don't charge on the free plans.

**Costs that remain:** the Claude API, paid per call, from Phase 2 (re-runs are always manual; the Phase 3 batch has a cost guard). An optional ~$20 0.01 g pocket scale (§10).

**Setup Kirk does (SETUP.md walks through it in Phase 1a, every click)**
1. Create a free Cloudflare account.
2. Zero Trust → choose a team name → Free plan (card asked for, not charged).
3. R2 → enable (card on file) → create bucket `coin-photos`.
4. D1 → create database `coin-registry` → send Claude its **Database ID** (not a secret).
5. Workers & Pages → Create → Import a repository → `coin-registry` (default deploy command).
6. The Worker's Settings → Domains & Routes → **Enable Cloudflare Access** on workers.dev and on preview URLs → allow only Kirk's email.
6a. Worker secrets `TEAM_DOMAIN`, `ACCESS_AUD` (production and preview AUD tags) and `OWNER_EMAILS`. Kirk's email lives only there, never in the repo.
7. Phase 2 only: the Worker's Settings → Variables and Secrets → add secret `ANTHROPIC_API_KEY`.

---

## 1. Locked decisions (don't relitigate)

| # | Decision | Why |
|---|---|---|
| D-1 | **One Item row per homogeneous group, not per container.** A mixed bottle gives several Item rows sharing one ContainerID. | Melt maths needs one composition per row. |
| D-2 | **Values stored per unit; totals computed** and also stored on the row. | Per-unit is the honest atom for a bulk lot; stored totals make sorting and reports simple. |
| D-3 | **Melt is derived live, never stored as history.** Numismatic valuations always write a history row. Spot changes write one `SpotLog` row. | Otherwise spot moves bury the real valuation history. |
| D-4 | **Collection value = Σ max(melt, numismatic). Never melt + numismatic.** Show both subtotals separately and say on screen that they overlap. | A 1964 quarter is worth its silver *or* its premium, not both. |
| D-5 | **Client assigns a TempID (UUID); the database assigns the real sequential ID at sync.** `temp_id` is unique, so a retried sync never creates a duplicate. | Needed for the offline queue without collisions. |
| D-6 | **IDs are never reused.** Delete = `Status = Retired` tombstone. | The ID is written on a physical bottle. |
| D-7 | **Photos resized client-side** into three sizes: 2048 px long edge (record), 1024 px (sent to Claude), ~400 px thumbnail (list view). | Keeps storage and API payloads lean, with no server-side image work. |
| D-8 | **`SelfAssessedGrade` allowed but fenced:** always tagged "not authoritative", never used as a valuation basis. The AI never grades. | |
| D-9 | **Photo folder per container** in R2 (`PB-001/…`), plus `_Individual/` for loose items. | Photos findable in the R2 browser without the app. |
| D-10 | **API key in Worker secrets only.** The `settings` table holds no secrets. | Exports and reports may go to an insurer or executor. |
| D-11 | **Value bands:** `typical` = fair market, `low` = liquidation, `high` = replacement. | Kirk's call. |
| D-12 | **Gold, US currency and graded/slabbed fields exist from day one**, even though it's unknown whether the collection has any. | Cheaper than migrating live data. |
| D-13 | **One `counters` row per ID prefix**, bumped by a single atomic statement. Not `settings` rows. | D1 serializes writes, so a number is never handed out twice. Gaps are allowed. |
| D-14 | **Bulk-entry mode is Phase 3, not a late polish item.** | ~200 bottles. |
| D-15 | **Mintage figures are never hard-coded.** Reference stores tier + rationale; any mintage must be sourced (Charlton) or marked "needs verification". | |
| D-16 | **Email login, owner only.** Cloudflare Access one-time code, plus the Worker checking Access's signed token and the owner email on every API call. | The data is an inventory of valuables in a home. (Dec 2026, Kirk's call.) |
| D-17 | **Cloudflare free tier: Worker + D1 + R2 + Access, deployed by Workers Builds from GitHub.** Front end is plain `index.html` + `lib/*.js`. | Free at this size, private end to end, keeps the pull-request workflow. (Dec 2026, replaces Supabase, which replaced Apps Script.) |
| D-18 | **Sort before you catalogue.** Modern face-value coins are logged as one lot row per bottle (mixed years allowed, counted or weighed, one photo). Full detail and close-ups only for candidates: silver, anything pre-1968, key/variety dates, errors, banknotes, sets, bullion, gold. | Most of an inherited hoard is face value. Photographing every 1990s dime wastes weeks and API money. (Audit.) |
| D-19 | **Photo recognition suggests; Kirk confirms.** Claude may prefill denomination, year, mint mark and series and flag a *possible* variety or error. It never grades and never sets a value-changing field without a tap. | Recognition saves typing, but worn dates and tiny varieties are easy to misread. (Audit.) |
| D-20 | **Every value shows its source and date:** reference table, spot price, Claude (with or without a web price check), or professional appraisal. | Claude's price knowledge isn't live market data. A reader must see how solid each number is. (Audit.) |
| D-21 | **Estate snapshot.** One dated fair-market-value snapshot (as of the estate date Kirk enters) is frozen and never recomputed. | That figure sets the beneficiaries' cost base for tax. Today's estimate can't be wound back later. (Audit.) |
| D-22 | **"Look for" alerts appear the moment a denomination and year are entered**, from the reference module: no API call, no cost, works offline. The rare-date alert is loud; the error checklist is short. Claude's photo check is optional and only ever says "possible". | Kirk wants to know what to check while the coin is in his hand, not after. (Dec 2026, Kirk's request.) |
| D-23 | **Outside data is optional, cached and labelled.** Every outside service (Numista, spot price, exchange rate, PCGS) is called only by the Worker, its answer is saved with source and date, it never overwrites a field Kirk confirmed, and the app keeps working when one is down or over quota. | Free tiers have monthly limits and services change; the catalogue must not depend on them. |

---

## 2. Physical workflow the app supports

1. Label a batch of bottles first (app can **reserve IDs** ahead of photographing). Label cap **and** body; caps get separated.
2. Per container: photo of the container and label, then contents layout.
3. Per homogeneous group: entry type, denomination, year, quantity, close-ups as prompted.
4. Answer any physical-test prompts (magnet, shoulder fold, dot, etc.).
5. Phase 2+: valuation runs, item lands on the dashboard.

**Step 0 (D-18): sort each bottle first** on a tray using the in-app sorting guide: face-value modern coins → one lot; silver and candidates → set aside for full entry.

UI rules: phone first, one-handed, works with thin nitrile gloves. Test prompts are full-width two-button controls, no dropdowns. **Don't clean any coin before it's been looked at.**

---

## 3. Database schema (D1 / SQLite)

Column names below are the design names. In SQLite they become snake_case (`ItemID` → `item_id`). Enums become `CHECK` constraints and FKs become real foreign keys (`PRAGMA foreign_keys` is on in D1). Schema changes ship as new numbered files in `migrations/`, applied automatically on deploy; a migration never drops a table or deletes data.

### 3.1 `items`: one row per homogeneous group

| Column | Type | Notes |
|---|---|---|
| `ItemID` | PK | `ITM-00001` |
| `TempID` | string | Client UUID from offline capture; blank after sync |
| `EntryType` | enum | `Coin_Single` \| `Coin_Bulk` \| `Coin_Lot` (face-value, mixed years, D-18) \| `Banknote` \| `Set` (RCM proof-like/specimen/proof/mint sets, §3.8) \| `Bullion` (Maple Leafs, bars, rounds) \| `Other` (tokens, medals, scrip such as Canadian Tire money, foreign) |
| `ContainerID` | FK → Containers | Blank if loose |
| `Issuer` | enum | Coins: `Canada` \| `Province_of_Canada` \| `Newfoundland` \| `New_Brunswick` \| `Nova_Scotia` \| `PEI` \| `United_States` \| `Other`. Notes: `Bank_of_Canada` \| `Dominion_of_Canada` \| `Chartered_Bank` \| `Other` (Newfoundland had its own coinage to 1947) |
| `FaceCurrency` | enum | `CAD` \| `USD` |
| `Denomination` | enum | Coins `1c 5c 10c 20c 25c 50c 1d 2d 5d 10d…`; notes `N1 N2 N5 N10 N20 N50 N100 N1000` |
| `Year` | int, nullable | For notes, the **series** date printed on the note, not the print year |
| `YearFrom` / `YearTo` | int | `Coin_Lot` only: the span of years in a mixed lot |
| `YearUncertain` | bool | Worn/illegible dates |
| `MintMark` | string | `H`, `C`, `P`, blank |
| `Variety` | string | "Shoulder Fold", "Dot", "Large Date", "Maple Leaf"… |
| `Quantity` | int | 1 for singles; count for bulk; note count for runs |
| `QuantitySource` | enum | `Counted` \| `Weighed` \| `Estimated` |
| `WeightGrams` | number | Optional; total for a lot or bulk row, unit weight for a single. Lets a scale count bulk silver and catch wrong-metal or fake coins |
| `ErrorType` | enum | `None OffCentre DoubleStruck Clipped Broadstrike WrongPlanchet DieCrack_Cud Lamination PlatingError Other NotChecked`. A *possible* error until seen in hand: most "errors" are post-mint damage |
| `InOriginalPackaging` | bool | Sets and slabs: never open |
| `HolderRisk` | enum | `None` \| `PVCFlip` \| `Other`. Soft, greasy PVC flips damage coins over time: move to archival holders **after** photographing |
| `Composition` | enum | `Ag9999 Ag999 Ag925 Ag900 Ag800 Ag500 Ag400 Ag350 Ag_800_or_500 Ni CuNi NiPlatedSteel CuPlatedSteel BrassPlatedSteel AureateBronzePlatedNi Bimetallic Bronze CuPlatedZinc Tombac ChromeSteel Au9999 Au999 Au917 Au900 Polymer Paper Mixed Unknown` |
| `CompositionSource` | enum | `Reference` \| `MagnetTest` \| `UserOverride` \| `Unresolvable` |
| `MagnetTest` | enum | `Sticks` \| `DoesNotStick` \| `NotTested` \| `NotApplicable` |
| `PMark` | enum | `Present` \| `Absent` \| `NotChecked` \| `NotApplicable` |
| `SerialNumber` | string | Single note |
| `SerialRangeStart` / `SerialRangeEnd` | string | Sequential runs stay **one row** |
| `SerialPrefix` | string | e.g. `AB`, `*BC` |
| `ReplacementNote` | enum | `Yes` \| `No` \| `NotChecked` \| `NotApplicable` |
| `SerialPattern` | enum | `None Radar Solid Ladder LowSerial Repeater Other NotChecked` (auto-detected, user-confirmed) |
| `SeriesName` | string | "1954 Devil's Face", "1986 Birds of Canada" |
| `SignatureCombo` | string | The two signatures on the note (e.g. Beattie–Coyne). Often the biggest value factor after condition |
| `SheetSize` | int | 1 / 4 / 8 / 20 / 40 for uncut sheets |
| `GradingService` | enum | `PCGS` \| `NGC` \| `ICCS` \| `Other` \| blank |
| `CertNumber` | string | |
| `AssignedGrade` | string | Authoritative when present; skips estimation |
| `ConditionNote` | string | Free text, not a grade |
| `SelfAssessedGrade` | string | Non-authoritative (D-8) |
| `StorageLocation` | string | |
| `DateCatalogued` / `LastUpdated` | date / datetime | |
| `Notes` | string | |
| `TestsOutstanding` | string | Comma list of unanswered blocking RuleIDs, computed on save |
| `Status` | enum | `Draft` \| `Complete` \| `NeedsTest` \| `Indeterminate` \| `Retired` |
| `FlaggedForAppraisal` | bool | |
| `MeltValuePerUnitCAD` / `MeltValueTotalCAD` | number | Derived |
| `MeltValueTotalLowCAD` / `MeltValueTotalHighCAD` | number | Only when composition is a range (1967) |
| `ValueLowPerUnit` / `ValueTypicalPerUnit` / `ValueHighPerUnit` | number | Numismatic |
| `ValueLowTotal` / `ValueTypicalTotal` / `ValueHighTotal` | number | Derived |
| `Confidence` | enum | `High` \| `Medium` \| `Low` \| `Indeterminate` |
| `ConditionAssumption` | string | e.g. "assumes average circulated, VG–F" |
| `CurrentValuationID` | FK → ValuationHistory | |
| `NumistaTypeID` / `NumistaIssueID` | int | Link to the Numista catalogue entry for this coin/note and year (§11) |
| `ValuationDate` | date | |
| `ValueSource` | enum | `Reference` \| `Spot` \| `AI` \| `AI_WebChecked` \| `Manual` \| `ProfessionalAppraisal` (D-20) |
| `AISummary` | string | One line for list view |
| `InputsHash` | string | Hash of valuation inputs; drives the "stale valuation" badge |

### 3.2 `containers`

| Column | Notes |
|---|---|
| `ContainerID` | PK, e.g. `PB-001` (see §4) |
| `ContainerType` | `PillBottle Capsule CoinCase Sleeve Envelope Sheet Album Roll Box Slab SetCase Tube` |
| `PhysicalLabel` | What's actually written on it; recorded separately so mismatches show |
| `StorageLocation`, `DateLabelled`, `StoragePath` | `StoragePath` = the container's folder in R2 |
| `ItemCount`, `CoinCount` | Derived (Σ Quantity of child items) |
| `Status` | `Open` \| `Catalogued` \| `Verified` \| `Retired` |
| `Notes` | |

### 3.3 `photos`

`PhotoID` (`PH-000001`), `ParentType` (`Item` \| `Container`), `ParentID`, `StoragePath` (2048 px), `AiPath` (1024 px), `ThumbPath` (~400 px), `PhotoRole` (`Obverse Reverse HolderLabel DateCloseup MintMarkCloseup ContentsLayout SerialCloseup SignatureCloseup PortraitCloseup EdgeView Packaging Other`), `CapturedAt`, `MimeType`, `FileName`, `SentToAI`, `Notes`.

### 3.4 `valuation_history`: append-only

`ValuationID` (`VAL-000001`), `ItemID`, `Timestamp`, `Source` (`AI` \| `AI_WebChecked` \| `Manual` \| `ReferenceModule` \| `ProfessionalAppraisal` \| `EstateSnapshot`), `ModelVersion`, `SpotSilverCAD`, `SpotGoldCAD`, `MeltValueTotalCAD`, `ValueLowTotal`, `ValueTypicalTotal`, `ValueHighTotal`, `Confidence`, `ConditionAssumption`, `Rationale`, `WhatWouldChangeIt`, `ChangeReason` (`initial test_answered better_photo manual_override appraisal_received rerun`), `InputsHash`, `SupersededBy`.

**Nothing in this table is ever updated in place except `SupersededBy`.** SQLite triggers enforce this (§0), and the Worker writes the new row and sets `SupersededBy` on the old one in one batch.

### 3.5 `settings`: key/value, no secrets

Columns: `Key`, `Value`, `DataType` (`number string boolean date`), `LastUpdated`, `Notes`.

| Key | Default | Notes |
|---|---|---|
| `SilverSpotCADPerOzt` | blank, must be set | User-entered, dated |
| `GoldSpotCADPerOzt` | blank | |
| `SpotLastUpdated` | | Shown next to every melt figure |
| `MeltRecoveryFactor` | `0.80` | **Assumption, not a quote.** Shown as "spot melt $X / likely dealer offer ≈ $Y" |
| `AppraisalThresholdCAD` | `200` | |
| `AIModel` | | Claude model string |
| `AIEnabled` | `true` | Catalogue fast with advisory off |
| `FaceValueFloor` | `true` | Floor item value at face |
| `PriceCheckEnabled` | `false` | Let Claude search the web for recent prices and auction results (costs more per call) |
| `EstateValuationDate` | blank | The date the estate snapshot is taken as of (D-21) |
| `SpotAutoFetch` | `true` | Daily spot price from the metals API (§11) |
| `SpotAutoAccept` | `false` | Use the fetched price without a confirm tap |
| `NumistaEnabled` | `true` | Look up catalogue entries |

### 3.6 `spot_log`

`LogID`, `Timestamp`, `AsOfDate`, `Metal` (`Ag` \| `Au`), `PriceCADPerOzt`, `EnteredBy` (`Kirk` or `Auto:<provider>`), `Confirmed` (bool; an automatic price only feeds melt once Kirk taps Confirm, or he turns on auto-accept). `AsOfDate` lets a historical price be entered (e.g. on the estate date). Reconstructs **melt** on a past date; collector values can't be wound back, hence D-21.

### 3.7 Supporting objects

- `counters`: one row per ID prefix with the next number (§0, D-13).
- `id_reservations`: IDs reserved ahead of labelling (`ID`, `ReservedAt`, `UsedAt`). Reserved IDs are never reissued, even if unused.
- There's no owner table: who may sign in is Cloudflare Access plus the Worker's `OWNER_EMAILS` setting.

### 3.8 `set_contents` (audit)

For `EntryType = Set`: one row per coin in the set (`ItemID`, `Denomination`, `Year`, `Composition`, `Quantity`). Used only for melt. The set is valued as a unit and is never broken open. Examples: 1954–1967 proof-like sets carry an .800 silver dollar; most modern RCM sets sell at or below their issue price. **Issue price is not value.**

### 3.9 `outside_cache`

`Source` (`Numista` \| `Metals` \| `BankOfCanada` \| `PCGS`), `Key` (e.g. `numista:type:12345:issue:678`), `Json`, `FetchedAt`, `ExpiresAt`. One row per answer, reused until it expires, so a lookup is paid for once. Not collection data, so it can be rebuilt any time.

---

## 4. ID scheme

| Entity | Format | Width |
|---|---|---|
| Item | `ITM-#####` | 5 |
| Pill bottle | `PB-###` | 3 |
| Capsule | `CP-###` | 3 |
| Coin case | `CS-###` | 3 |
| Sleeve | `SL-###` | 3 |
| Uncut sheet | `SH-##` | 2 |
| Roll | `RL-###` | 3 |
| Envelope | `EN-###` | 3 |
| Album | `AL-##` | 2 |
| Box | `BX-##` | 2 |
| Slab | `SB-###` | 3 |
| Set case | `SC-###` | 3 |
| Tube | `TU-###` | 3 |
| Photo | `PH-######` | 6 |
| Valuation | `VAL-######` | 6 |

- Sequential per prefix, zero-padded, never reused.
- Issued by the Worker from the `counters` table in one atomic statement (`POST /api/ids/reserve`). Owner-only. A failed save can leave a gap; that's fine, a number is never reused.
- App shows the next ID before you write on the bottle. Because a counter can't be peeked safely, writing an ID on a bottle should go through **Reserve IDs** (reserve 1 or a batch), and saving a container uses up its reservation.
- If a counter passes its width (e.g. PB-999), widen rather than wrap or truncate, and warn.

---

## 5. Reference module (`lib/reference.js`, hard-coded, consulted before the API)

**Verify every figure in this section once against the Charlton Standard Catalogue, then lock it.** These are physical constants, not market data.

### 5.1 Canadian composition timeline

| Denom | Years | Composition | Magnetic? |
|---|---|---|---|
| 5¢ | 1858–1919 | .925 silver | No |
| 5¢ | 1920–1921 | .800 silver | No |
| 5¢ | 1922–1941, 1946–1951 | Nickel | Yes (pure Ni is magnetic) |
| 5¢ | 1942–1943 | Tombac | No |
| 5¢ | 1944–1945, 1951–1954 | Chrome-plated steel | Yes |
| 10¢/25¢/50¢ | 1858–1919 | .925 silver | No |
| 10¢/25¢/50¢ | 1920–1966 | .800 silver | No |
| 10¢/25¢ | 1967 | .800 **or** .500, unresolvable | No either way |
| 50¢ | 1967 | .800 silver | No |
| 10¢/25¢ | 1968 | .500 silver **or** nickel | Silver no / nickel yes |
| 50¢ | 1968+ | Nickel | Yes |
| 10¢/25¢ | 1969–1999 | Nickel | Yes |
| 10¢/25¢/50¢ | 2000+ | Nickel-plated steel | Yes |
| $1 | 1935–1967 | .800 silver | No |
| $1 | 1968–1986 | Nickel | Yes |
| 1¢ | 1858–1996 | Bronze | No |
| 1¢ | 1997–1999 | Copper-plated zinc | No |
| 1¢ | 2000–2012 | Copper-plated steel | Yes |

Note: "Magnet sticks" only means nickel-not-silver for **1968 10¢/25¢**. Everywhere else it says nothing about silver (see R-07).

The 1951 5¢ appears in two rows (nickel and steel). The rule engine should prompt to resolve it.

### 5.2 Silver content per coin (troy oz ASW)

| Denom | Fineness | Weight (g) | ASW (ozt) |
|---|---|---|---|
| 5¢ | .925 | 1.1620 | 0.03456 |
| 5¢ | .800 | 1.1664 | 0.03000 |
| 10¢ | .925 | 2.3240 | 0.06911 |
| 10¢ | .800 | 2.3328 | 0.06000 |
| 10¢ | .500 | 2.3328 | 0.03750 |
| 20¢ (1858) | .925 | 4.6500 | 0.13829 |
| 25¢ | .925 | 5.8100 | 0.17278 |
| 25¢ | .800 | 5.8319 | 0.15000 |
| 25¢ | .500 | 5.8319 | 0.09375 |
| 50¢ | .925 | 11.6200 | 0.34555 |
| 50¢ | .800 | 11.6638 | 0.30000 |
| $1 | .800 | 23.3276 | 0.60000 |

1 troy oz = 31.1035 g.

**Gold (flag "needs verification" if any turns up):** $5 1912–14 (.900) 0.2419 ozt; $10 1912–14 (.900) 0.4838 ozt; Ottawa sovereign, C mint mark (.917) 0.2354 ozt; Gold Maple Leaf 1 oz (.999/.9999) 1.0000 ozt.

**US material (Phase 4 build-out, stub the structure now):** 90% silver dimes/quarters/halves through 1964; 40% silver Kennedy halves 1965–1970; 35% silver "war nickels" 1942–1945 (P/D/S mint mark above Monticello). Verify against the Red Book before use.

### 5.3 Key / semi-key tiers

| Tier | Action |
|---|---|
| `Museum` | Blocking photo set, appraisal flag, "do not clean / do not remove from holder" warning, **no value estimate** |
| `Key` | Blocking date + mint-mark close-up, appraisal flag |
| `SemiKey` | Close-up requested; appraisal flag if condition looks above average |
| `Variety` | Blocking targeted close-up |
| `Common` | "Common, no premium." Say it plainly. |

Seed:
- **Museum:** 1911 $1 (pattern); 1936 Dot 1¢
- **Key:** 1921 50¢; 1921 5¢ silver; 1948 $1; 1969 Large Date 10¢; 1936 Dot 10¢; 1936 Dot 25¢
- **SemiKey:** 1858 Province of Canada (1¢, 5¢, 10¢, 20¢); 1947 Maple Leaf issues; 1947 $1 Pointed 7 / Blunt 7; H-mint Heaton issues; 1925 5¢; 1926 Far 6 / Near 6 5¢; 1875-H issues
- **Variety:** 1953 Shoulder Fold / No Shoulder Fold (all denominations); 1999P / 2000P plated-steel test pieces
- **Common but silver:** 1967 Centennial series, valued at melt (10¢/25¢ carry the .800/.500 range)
- **Common, no premium:** e.g. 1993 10¢ and its cohort. This is the right answer most of the time.

### 5.3a Audit additions to the seed (verify each against Charlton before locking)
- **Key:** 1922, 1923, 1924 and 1925 small cents; 1955 No Shoulder Fold 1¢.
- **SemiKey:** 1948 issues in every denomination (late dies after "ET IND:IMP" was dropped; 1948 $1 is already Key); 1965 $1 bead/date varieties; 1991 25¢ and $1 (low modern mintages).
- **Museum tier reality check:** only a handful of 1911 $1 and 1936 Dot cents exist, all accounted for. A "hit" in a pill bottle is almost certainly a replica, an altered date or a misread. The app says exactly that, and still says "set it aside and have it seen".
- **Commonly faked or altered:** 1921 50¢, 1921 5¢, 1948 $1, 1936 Dot (an added dot), gold. Appraisal flag always.

### 5.3b Audit additions to the composition timeline (verify against Charlton)
- 5¢ 1942 comes in **both** round nickel and 12-sided tombac. 5¢ 1955–1981 nickel (magnetic); **1982–1999 cupronickel, not magnetic**; 2000+ plated steel (magnetic).
- 1¢: large cents 1858–1920, small cents 1920+. 2000–2012 steel and zinc both struck in some years (P mark on steel).
- $1 1987–2011 aureate-bronze-plated nickel (loonie); 2012+ brass-plated steel. $2 1996+ bimetallic.
- **Collector silver (non-circulating):** silver dollars 1971–1991 .500 and 1992+ .925; 1973–76 Olympic $5 (24.3 g) and $10 (48.6 g) .925; 1985–88 Calgary Olympic $20 .925; Silver Maple Leaf bullion .9999 1 ozt. Gold: 1967 $20 centennial (.900), 1976+ $100 issues, Gold Maple Leafs. Mark ASW "needs verification" until checked.
- **Newfoundland:** separate weights and fineness (e.g. 5¢ .925/.800, 10¢, 25¢, 50¢; $2 gold 1865–1888). Stub with "needs verification".
- **New Brunswick / Nova Scotia / PEI** colonial coppers and tokens: tier `SemiKey` until looked up; no melt.

### 5.5 "Look for" watch list (D-22)

Shown as a pop-up card the instant denomination + year (+ mint mark) are entered or recognised. Three layers, loudest first:

1. **Rarity alert** (red): the date or variety is Key, SemiKey, Museum or Variety tier (§5.3). Example: entering 1969 10¢ says "Check the date size now: Large Date is a key" with a picture of where to look.
2. **Date-specific things to check** (amber): known varieties and known error runs for that exact date. Each entry has `what`, `whereToLook`, `howToTell`, `photoToTake`, `source`. **Every entry must cite a source** (Charlton, a recognised Canadian variety reference or ICCS) before it ships. An unsourced entry is shown as "reported, unverified" or left out. If nothing is known for a date, the card says so plainly: "Nothing special known for 1990 dimes. Quick checks below."
3. **Quick error checks** (grey, any date): a short checklist for the denomination: off-centre, clipped edge (a curved bite), double struck, broadstrike (too wide, no rim), missing or partial edge reeding (dimes, quarters, $1), die crack or cud (raised line or blob), lamination (peeling metal), plating faults (2000+ steel coins), and date/legend doubling under a loupe. Each one is a single line with a tiny diagram.

**Bulk sweep:** for a bulk row (e.g. 40 × 1990 10¢) the card becomes a sweep: "Flip each coin and check these 3 things." Tapping **Found one** splits that coin into its own `Coin_Single` item in the same container (the bulk quantity drops by 1), prompts for close-ups, and runs R-20 (error vs damage).

**Optional photo check:** "Ask Claude" sends the 1024 px photo(s) for a second look. Claude answers "possible X, look at Y" or "nothing unusual visible"; it never confirms an error or variety (D-19). A spread photo of many coins only catches obvious errors (off-centre, clips); subtle ones need a single-coin close-up.

### 5.4 Banknotes

- **1954 Devil's Face** vs the far commoner modified portrait: blocking portrait close-up.
- **1986 Birds of Canada:** $2–$1000.
- **$2 note** discontinued 1996. Uncut sheets: size (4/8/20/40) matters a lot.
- **Serial premiums:** radar, solid, ladder, low serial (0000001–0000100), repeater. Auto-detected.
- **Replacement notes:** asterisk prefix in older series; newer series use per-series prefixes. Store "check per series against Charlton", **don't guess a prefix list**.
- **Sequential runs** stay one row with a range.
- **Signatures matter.** Every Bank of Canada series was printed under several signature pairs, and some pairs are much scarcer. Record `SignatureCombo` on every note from the 1935, 1937 and 1954 series at least.
- **Series to recognise:** 1935 (separate English and French issues), 1937, 1954 (Devil's Face, then modified), 1969–79 Scenes of Canada, 1986 Birds, 2001–04 Canadian Journey, 2011+ polymer Frontier, 2018 $10 vertical. Pre-1935 Dominion of Canada notes and chartered bank notes: always appraisal flag.
- **Condition dominates notes:** folds, pinholes, tears, writing, stains. Never press, wash, tape or flatten a note.
- **Legal tender:** the $1, $2, $25, $500 and $1,000 notes lost legal tender status in 2021 but stay redeemable at face through the Bank of Canada, so the face-value floor still holds.

---

## 6. Physical-test rule engine (`lib/rules.js`)

Rule shape: `{ ruleId, match, prompt, blocking, writesTo, effect }`, matched on `(EntryType, Denomination, Year, MintMark, Variety)`.

| ID | Trigger | Prompt | Blocking | Effect |
|---|---|---|---|---|
| R-01 | 10¢/25¢, 1968 | "Does a magnet stick?" | Yes | Sticks → `Ni`, melt 0, face value. Doesn't → `Ag500`. Not tested → `Indeterminate`, "untested, value indeterminate" |
| R-02 | 10¢/25¢, 1967 | Acknowledge: .800 and .500 can't be told apart | One tap | `Ag_800_or_500`, `Unresolvable`; melt shown as a **range** |
| R-03 | Any coin, 1999 or 2000 | "Small P below the date?" then "Magnet stick?" | Yes | P present → `Variety` tier, appraisal flag, close-up. P on 2001–2006 is normal |
| R-04 | Matches Key/Museum | "Photograph date and mint mark close up" | Yes | Appraisal flag; Museum adds do-not-clean warning |
| R-05 | Banknote | "Serial starts with an asterisk?" | Yes | Yes → appraisal flag; note on newer prefixes |
| R-06 | Banknote with serial | Auto-detect pattern; one-tap confirm. Ranges: parse both ends and list every hit in the run | Confirm | Any hit → appraisal flag |
| R-07 | 5¢ 1942–45 or 1951–54; 1¢ ≥ 2000; any coin ≥ 2000 | Banner: "Magnet sticks because of the steel, not a silver test" | No | **Suppresses silver inference** |
| R-08 | 1953, any denom | "Shoulder fold visible?" + obverse close-up | Yes | Records SF/NSF |
| R-09 | 1947, any denom | "Small maple leaf after the date?" | Yes | Yes → SemiKey, appraisal flag |
| R-10 | 1936 1¢/10¢/25¢ | "Raised dot below the date?" + reverse close-up | Yes | Yes → Museum/Key, stop-everything warning |
| R-11 | 1969 10¢ | Date close-up; explain Large vs Small Date | Yes | Large → Key |
| R-12 | $1, ≥ 1968 | "Nickel, no melt value" | No | `Ni` |
| R-13 | Coin_Bulk | "All same denomination **and** year?" | Yes | No → split into multiple Items, same container. **Doesn't apply to `Coin_Lot`** (face-value lots may mix years: no melt to compute) |
| R-14 | Coin_Bulk, 10¢/25¢/50¢, ≤ 1968 | "Confirm the count" (re-enter), **or** enter the weight and let the app count | Yes | Double entry, or weight ÷ standard coin weight within tolerance, on the field that costs money |
| R-15 | 1954 banknote | Portrait close-up; Devil's Face vs modified | Yes | Sets `SeriesName` |
| R-16 | Coin_Lot | Banner: "Any pre-1968 dimes, quarters, halves or dollars in here? Pull them out first." + one-tap confirm | Confirm | Stops silver hiding in a face-value lot |
| R-17 | 5¢ 1982–1999 | Banner: "Not magnetic because it's cupronickel. This is not silver" | No | Suppresses silver inference |
| R-18 | Set | "Is it still in its original packaging?" + photo of the packaging and any certificate | Yes | Records `InOriginalPackaging`; warns not to open |
| R-19 | Banknote 1935–1954 series | "Photograph the signatures" | Yes | Sets `SignatureCombo` |
| R-20 | `ErrorType` ≠ None/NotChecked | "Possible error. Check in hand under a loupe: is metal missing or moved (mint error), or scraped or dented (damage)?" | Yes | Confirmed → appraisal flag; damage → `ErrorType = None` + condition note |
| R-21 | Museum-tier match | "Very few exist. This is most likely a replica, an altered date or a misread. Set it aside and have it seen" | Yes | No value estimate; appraisal flag |
| R-22 | Any coin with denomination + year | Show the "Look for" card (§5.5); bulk rows show the sweep | No | **Found one** → split into a single item, close-ups, R-20 |

**Governing rule:** any unanswered blocking test → valuation returns "value indeterminate pending test", never a hedged estimate. The item counts toward the dashboard's outstanding-tests number.

---

## 7. Valuation logic (`lib/valuation.js`)

```
face       = denominationValue × Quantity            (in FaceCurrency)
melt       = Quantity × ASW(Composition, Denom) × SilverSpotCAD
             → Ag_800_or_500 gives meltLow / meltHigh
numismatic = {low, typical, high} per unit × Quantity
floor      = max(face, melt)                          [if FaceValueFloor]
realizable = max(floor, numismaticTypical)            → rolls into headline total
```

Slabbed coin with `AssignedGrade`: use the grade as authoritative input; the AI doesn't estimate a grade.

### Dashboard

| Figure | Definition |
|---|---|
| Items / coins catalogued | Count of non-retired rows / Σ Quantity |
| Containers | Count, plus how many are `Open` |
| Melt subtotal | Silver and gold separately; spot melt and dealer offer at `MeltRecoveryFactor`, assumption labelled |
| Numismatic subtotal | Σ low / typical / high |
| Realizable aggregate | Σ per-item realizable as a low/typical/high band |
| Flagged for appraisal | Count + tap-through list |
| Outstanding tests | Count where `TestsOutstanding ≠ ""` |
| Unresolved range | Indeterminate items only: all-base-metal min to all-silver max. **Kept out of headline totals** |
| Spot as of | Next to every melt figure |

### Recalculation triggers

| Event | Effect |
|---|---|
| Spot edited | Melt recomputes live; one SpotLog row; no ValuationHistory rows |
| Test answered | Composition resolves → melt → new AI valuation (`test_answered`) → new history row; old row gets `SupersededBy` |
| Photo added | `InputsHash` changes → "valuation may be stale" badge; **re-run is manual** (no silent API spend) |
| Quantity edited | Totals recompute; history row if numismatic total moves |
| Manual override | New `Manual` row; AI row kept |

---

## 8. Phases

One branch and pull request per phase (split bigger phases into several PRs). Each phase ends with Kirk testing on **real bottles**, not fake data, on desktop Chrome first and then his iPhone, and with a list of exactly what to test.

### Phase 0: Plan
- PR #1 (merged): plan moved to Supabase. PR #2: plan moved to Cloudflare, plus the trader audit (§10). No code.

### Phase 1a: Cloudflare backend and sign-in
- `wrangler.jsonc`, `package.json` (wrangler pinned), `worker/`: Access token check, owner email check, self-applying migrations, `GET /api/me`, `GET /api/status`, `POST /api/ids/reserve`, `GET /api/ids/reservations`.
- `migrations/0001_init.sql`: all §3 tables and columns (gold/US/slab/set/bullion/error/signature included), `counters` seeded, history triggers, `settings` seeded.
- `SETUP.md`: every Cloudflare click, with what to send Claude (Database ID only).
- `public/index.html` shell: who's signed in, a system check (sign-in, database, photo storage), next IDs, Add to Home Screen.
- `lib/ids.js` + tests (formatting, widening past width); tests for the token check.

### Phase 1b: Sorting and capture
- **Sorting guide** screen (D-18): the silver cut-off dates and a short "set these aside" list, big type, usable at the tray.
- **"Look for" card, quick error checks only** (§5.5 layer 3, which doesn't depend on date data), plus the bulk sweep with **Found one**.
- Reserve IDs screen.
- Capture flow: container → photos with roles → items (lot, single, bulk, banknote, set, bullion, other).
- `lib/images.js`: client-side resize to 2048 / 1024 / ~400 px.
- Upload into R2 `<ContainerID>/`; Photo rows; list with search and thumbnails; detail; edit; retire.
- **Export everything** (CSV per table + photo index), nightly JSON backup into R2.

### Phase 1c: Offline queue
- IndexedDB, TempID, state machine `pending → photos_uploaded → row_written → done`; no orphaned photos on partial failure (a cleanup pass removes uploads whose row never landed).

**Done when:** two or three real bottles are fully catalogued with photos, including one sorted into a face-value lot plus candidates, and the R2 folders and table rows match.

### Phase 2: Reference, tests, melt and Claude advisory
- **"Look for" card, full**: rarity alerts and the sourced date-specific watch list (§5.5 layers 1–2), plus the optional "Ask Claude" photo check.
- `lib/reference.js` (§5) after a one-time Charlton check; `lib/rules.js` (§6) with test prompts in the UI; `TestsOutstanding` and `Status` computed on save.
- `lib/valuation.js` (§7): melt (including 1967 range), face floor, realizable, silver shown as "× face" as well as dollars (how dealers quote it). `lib/serials.js`.
- Spot price entry screen + `spot_log`.
- Dashboard (§7).
- **Numista link** (§11): when Kirk confirms a coin, the Worker finds its Numista type and issue, caches it, and shows the mintage (labelled "Numista"), a reference photo and any price guide. Recognition can compare against the reference photo.
- **Daily spot price** (§11): a Worker cron fetches silver and gold in CAD each morning into `spot_log`; Kirk confirms with one tap (unless auto-accept is on). Exchange rate from the Bank of Canada if the provider gives USD.
- **Photo recognition** (`POST /api/identify`, D-19): from the obverse/reverse (or note front/back), Claude suggests denomination, year, mint mark, series, signatures and any *possible* variety or error, each with a confidence. Shown as tappable suggestions, never saved silently. Before trusting it, Claude runs it over Kirk's first 30–50 real photos and reports how often it was right.
- Worker route `advise`: key from Worker secrets, model from `settings.ai_model`, optional web price check when `PriceCheckEnabled`. Sends the 1024 px images + item fields + reference findings. **Refuses** while blocking tests are open, for Museum tier, or when `ai_enabled = false`.
  - Asks for structured JSON: `valueLow/Typical/HighPerUnit` (CAD, liquidation/fair market/replacement), `confidence`, `conditionAssumption`, `rationale`, `whatWouldChangeIt`, `summary`. Validated before writing.
  - Prompt rules: no grading, no invented mintages, say "common, no premium" plainly, use the reference findings as given.
  - Writes the `valuation_history` row, sets `CurrentValuationID`, `InputsHash`, `SupersededBy`.
- Tests: every rule R-01–R-15, ASW maths, 1967 range, D-4 never-summed, serial-pattern detection.

**Done when:** a 1968 quarter resolves correctly both ways on the magnet test, a 1967 dime shows a melt range, and a common modern coin returns "common, no premium".

### Phase 3: Bulk entry for ~200 bottles
- Rapid-fire mode: reserve a block of PB IDs, then go bottle by bottle with minimal taps.
- Camera stays open between shots; "same as last" for denomination/year.
- Batch valuation queue (runs in the background via `pg_cron` calling `advise`, with a cost/rate-limit guard and a progress view).
- Sweep mode for outstanding tests: one session, all magnet tests, etc.
- Optional: printable labels for reserved IDs.

### Phase 4: Reports, US/gold and slabs
- Insurance schedule: one line per item worth scheduling (ID, description, photo, replacement value, source), for the insurer's valuables rider.
- Estate report: the frozen snapshot (D-21) with fair market values as of `EstateValuationDate`, the spot price on that date, and value-band definitions; CSV export; photo archive download.
- Build out US composition and key dates; gold melt path; slab handling (cert lookup is manual entry).
- Professional appraisal entry (`ProfessionalAppraisal` source).
- **PCGS cert lookup** (§11), only if PCGS slabs turn up: type the cert number (or let recognition read it off the label), get grade and auction prices realized. ICCS and NGC slabs: a button opens their cert-check web page, and Kirk types in the grade.
- Point-in-time **melt** value from `spot_log` ("what was the silver worth on date X"); collector values come from the frozen estate snapshot (D-21) and history rows.
- Read-only viewer login for an executor or insurer (`VIEWER_EMAILS`, one more email in Access).

### Phase 5: Only if needed
- Numista image search (paid, one-time €100 activation) if recognition needs help matching coins.

---

## 9. Open items for Kirk

- Cloudflare setup (SETUP.md, Phase 1a): account, Zero Trust free plan, R2, D1, Workers Builds, Access.
- Make the GitHub repo private: Settings → General → Danger Zone → Change visibility.
- Fill in the Charlton verification for §5 (including §5.3a/§5.3b) before Phase 2 locks the tables.
- Before Phase 2, sign up for (all free) and paste each key into a Worker secret, never into chat: Anthropic API key (pay-per-use), Numista API key, metals API key. Steps in §11.
- Phase 4, only if PCGS slabs exist: free PCGS account.
- Decide the estate valuation date (D-21) and check with the estate's accountant which date and basis they want.
- Check the home insurance policy's limit for "money, coins and bullion"; ask the insurer what they need (appraisal, schedule) to cover the collection properly.
- Optional: a 0.01 g pocket scale (~$20), a 10× loupe, thin nitrile gloves, a plain dark cloth to photograph on.
- Confirm once the collection is home: any gold, US material, sets or slabs? (Fields exist regardless.)

---

## 10. Coin-trader audit (December 2026)

A review of the plan from the side of a Canadian dealer. The changes are already folded into the sections above. This is the reasoning.

**1. Sort first, catalogue second (D-18).** A dealer looking at 200 bottles tips each onto a tray and pulls out the few coins that matter: silver (10¢/25¢/50¢ up to 1966, most 1967s and some 1968s; $1 to 1967; 5¢ to 1921), anything older, the key dates, anything odd. The rest is face value and is logged as one lot. The original plan would have photographed and recorded every common coin individually, which is weeks of work and a lot of API calls for no value.

**2. Recognition from photos (D-19).** The project's first idea was "recognition", but the plan only used Claude for valuation. Recognition (reading denomination, year, mint mark, series and signatures from a photo) is the biggest time saver, so it's now a Phase 2 feature, with Kirk confirming each suggestion.

**3. What was missing from the data:** sets (proof-like/specimen/proof, which nearly every inherited Canadian collection has), bullion, tokens/medals/scrip, error coins, banknote signature pairs, mixed-year lots, weight, original packaging and PVC damage risk. The composition list was missing cupronickel nickels (1982–1999, not magnetic), loonies and toonies, copper-plated steel cents, collector silver and bullion fineness.

**4. Key dates missing from the seed:** the 1922–1925 small cents (classic Canadian keys), 1955 No Shoulder Fold cent, 1948 issues, 1965 dollar varieties, 1991 low-mintage issues. All still to be verified against Charlton, per D-15.

**5. Things that didn't quite make sense:**
- R-13 forced a bottle of mixed-year modern quarters to be split by year. For coins worth face value there's nothing to compute, so lots may now mix years.
- Phase 4's "what was it worth on date X" can rebuild melt (from the spot log) but not collector values. Hence the estate snapshot (D-21), taken now, with a historical spot price entered for that date.
- Museum-tier "hits" (1911 dollar, 1936 Dot cent) are practically never real in a bottle. The app now says so plainly (R-21) instead of only raising an alarm.
- The public repo described a valuable collection. With Cloudflare there's no reason for it to be public.

**6. Valuation honesty (D-20).** Claude's sense of coin prices comes from its training, not today's market. Values are labelled with their source; an optional web price check pulls recent price-guide and auction data; anything over the appraisal threshold gets a human appraisal. For silver, dealers quote "× face" (e.g. a price per dollar of face value), so the app shows that too. The 80% melt-recovery assumption stays labelled as an assumption.

**7. Estate and tax (D-21, check with an accountant).** In Canada, coins count as "listed personal property". An inherited collection's tax cost to the beneficiaries is generally its fair market value at the date of death. Recording a dated, sourced snapshot now is worth far more than a perfect estimate made years later.

**8. Insurance.** Standard home policies usually have a low limit for coins and money. Covering the collection properly typically means a scheduled valuables rider, which insurers often require backed by an appraisal for higher-value items. The Phase 4 schedule report is built for that.

**9. Handling and photos.** Hold coins by the edges; thin nitrile gloves are better than cotton. Don't clean, polish, flatten or remove anything from slabs or original sets. Photograph on a plain dark cloth in soft daylight, phone in macro mode, with a ruler in the first container shot. Use angled light for proof coins (to beat glare) and lay notes flat, front and back.

**10. Continuity.** If Kirk is unavailable, an executor needs a way in: the Phase 4 viewer login, plus regular exports kept somewhere the executor knows about.

---

## 11. Outside data sources (APIs)

All are called by the Worker only, cached in `outside_cache`, labelled with source and date, and optional (D-23). Limits are from the providers' pages in December 2026; check them again when each is built.

| Service | Used for | Cost / limit | Phase | Secret |
|---|---|---|---|---|
| **Numista** | Catalogue match per coin/note and year: mintage (cited), specs, reference photos, price guide if offered | Free key, 2,000 requests/month. Cached per type and issue, so a few hundred lookups cover the collection | 2 | `NUMISTA_API_KEY` |
| **Metals spot price** (one provider with CAD, e.g. MetalpriceAPI, MetalCharts or APIVerve; choose by free-tier terms when built) | Daily silver and gold in CAD for melt | Free tier, about 30 calls/month used | 2 | `METALS_API_KEY` |
| **Bank of Canada Valet** | USD→CAD rate when a price arrives in USD | Free, no key | 2 | none |
| **PCGS Public API** | Cert lookup for PCGS slabs: grade, auction prices realized | Free PCGS account; 1,000 calls/day | 4 | `PCGS_API_TOKEN` |
| **Claude web search** (via the Claude API) | Optional recent-price check (D-20) | Per call, on top of the normal Claude cost | 2 | `ANTHROPIC_API_KEY` |

**Not available as APIs:** Charlton catalogue, ICCS, NGC, Heritage, eBay sold prices. Use a link out, Claude's web check, or manual entry.

**When a service fails or hits its limit:** the app says so in one line ("Numista unavailable, try later"), keeps the last cached answer, and carries on. A spot price older than 3 days gets a "stale" badge next to every melt figure.

**How Kirk gets each key** (exact clicks in SETUP.md when the phase is built):
- *Numista:* free account at numista.com → the API page (linked at the bottom of the site) → request a key for a personal, non-commercial app → paste it into the Worker's secrets as `NUMISTA_API_KEY`.
- *Metals API:* free account with the chosen provider → copy the key from its dashboard → Worker secret `METALS_API_KEY`.
- *Anthropic:* console.anthropic.com → add billing → API keys → create → Worker secret `ANTHROPIC_API_KEY`.
- *PCGS (only if needed):* free account at pcgs.com → API page → accept the agreement → generate a token → Worker secret `PCGS_API_TOKEN`.

Claude can't create accounts or accept terms for Kirk, and keys are never pasted into chat. Each one goes straight into Cloudflare.

