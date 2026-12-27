# Canadian Coin & Currency Registry: Build Plan

**What this is:** A mobile-first app for cataloguing an inherited Canadian coin and banknote collection (about 200 pill bottles plus other containers) for insurance, estate and valuation purposes. You photograph each container and its contents, record what's inside, and the app works out melt value and gets a collector-value estimate.

**Status:** The domain design (§1–§7) was approved in an earlier conversation. In December 2026 the platform moved from Google Apps Script + Sheets to **Supabase + GitHub Pages**, matching Kirk's other two apps (SK Bite Advisor, Rally Lab). §0, the storage notes in §3–§4 and the phase lists in §8 are rewritten for that. **Phase 0 (this document) needs Kirk's approval before any code is written.** We start from scratch: nothing from the earlier Apps Script attempt is reused.

**Owner:** Kirk (Saskatoon, SK). Has shipped two single-file Supabase apps with Claude Code, working through branches and pull requests.

---

## 0. Architecture (read first)

**Supabase for data, photos, sign-in and the one secret; a single `index.html` on GitHub Pages for the app.** Same pattern as SK Bite Advisor and Rally Lab.

| Piece | Where it lives |
|---|---|
| Source code | GitHub repo `coin-registry`. Public, so GitHub Pages works on the free plan. Code only, never data |
| App | `index.html` (HTML, CSS, JS), no build step, no framework, no package.json. Served by GitHub Pages from `main` |
| Pure logic | A few plain `lib/*.js` files loaded with `<script>` tags (see below) |
| Data | Supabase Postgres: 6 tables (§3) plus ID counters, with row-level security (RLS) |
| Photos | Supabase Storage, **private** bucket `photos`, one folder per container (D-9), read through signed URLs that expire |
| Sign-in | Supabase Auth, **email + password, one owner account**. Public sign-ups switched off once the owner account exists |
| Claude API key | **Supabase Edge Function secret** `ANTHROPIC_API_KEY`. Never in the repo, the page, or the `settings` table |
| Client library | `@supabase/supabase-js` from a pinned jsDelivr `<script>` with an integrity hash (same version as the other apps) |

**Privacy model.** This app is a room-by-room list of valuables, with photos. Every table and the photo bucket are readable and writable **only by the owner account** (RLS checks `auth.uid()` against a one-row `app_owner` table). The Supabase publishable key and project URL are public by design. RLS is what protects the data, and `supabase/tests/security-tests.sql` proves that an anonymous or non-owner user sees nothing. A read-only viewer login (executor, insurer) is a later option, not Phase 1.

**Why the pure logic leaves `index.html`.** The reference tables, rule engine, valuation maths, serial-pattern detection and ID formatting need unit tests. They go in plain `lib/*.js` files, still with no build step: the page loads them with `<script src>` tags, and Node's built-in test runner (`node --test`, no npm packages) runs the tests in `/test`. Each file ends with:
```js
if (typeof module !== 'undefined') module.exports = { /* exports */ };
```
This is the one deliberate departure from the single-file rule in the other apps.

**The Edge Function stays thin.** `advise` (Phase 2) checks that the caller is the owner. It loads the item, its photos and the reference findings the app saved, and refuses if blocking tests are open, if the item is Museum tier, or if `ai_enabled` is off. It then calls Claude, validates the JSON reply and writes the valuation through a database function. It doesn't duplicate the rule engine.

**Layout**
```
index.html                 the app
manifest.webmanifest, img/ home-screen icons
lib/
  ids.js                   ID formatting / parsing (pure)
  reference.js             §5 reference module (pure)
  rules.js                 §6 rule engine (pure)
  valuation.js             §7 melt / floor / realizable (pure)
  serials.js               banknote serial-pattern detection (pure)
  images.js                client-side resize helpers (browser only)
test/                      node --test files for lib/
supabase/
  schema.sql               tables, enums, ID functions, RLS, storage policies; safe to re-run
  SETUP.md                 Kirk's step-by-step dashboard guide
  tests/security-tests.sql proves non-owners see nothing
  functions/advise/        Edge Function (Phase 2)
PLAN.md                    this file
CLAUDE.md                  working rules for Claude Code
README.md
```

**Working loop.** Every change goes on a branch with a pull request. Kirk reviews it, tests it (desktop Chrome, then iPhone Safari as a home-screen app) and merges it. Merging to `main` deploys. Schema changes ship as edits to `schema.sql`, which is idempotent and never drops tables or data, and Kirk re-runs it in the SQL Editor.

**Costs to expect**
- Supabase: the free plan allows two active projects and Bite Advisor and Rally Lab use both, so this app needs the organization on **Pro** (US$25/month, plus about US$10/month compute for each extra project; confirm the current price on the billing page). Pro also brings 100 GB of storage and daily backups.
- Photos: about 200 bottles × 8 photos × three sizes ≈ 1–1.5 GB. Fine on Pro.
- Claude API: pay per valuation, Phase 2 onward. Phase 3's batch queue has a cost guard.

**Setup Kirk does (SETUP.md walks through it in Phase 1)**
1. Supabase → New project `coin-registry`, region Canada (Central), RLS on by default.
2. SQL Editor → paste `schema.sql` → Run.
3. Authentication → create the owner user (email + password), then turn off new sign-ups.
4. Send Claude the Project URL and the publishable key (never the secret/service_role key).
5. GitHub → Settings → Pages → deploy from `main`.
6. Phase 2 only: Edge Functions → set secret `ANTHROPIC_API_KEY`, deploy `advise`.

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
| D-7 | **Photos resized client-side** into three sizes: 2048 px long edge (record), 1024 px (sent to Claude), ~400 px thumbnail (list view). | Supabase image transforms are a paid add-on; keeps storage and API payloads lean. |
| D-8 | **`SelfAssessedGrade` allowed but fenced:** always tagged "not authoritative", never used as a valuation basis. The AI never grades. | |
| D-9 | **Storage folder per container** (`photos/PB-001/…`), plus `_Individual/` for loose items. | Photos findable in the Supabase Storage browser without the app. |
| D-10 | **API key in Edge Function secrets only.** The `settings` table holds no secrets. | Exports and reports may go to an insurer or executor. |
| D-11 | **Value bands:** `typical` = fair market, `low` = liquidation, `high` = replacement. | Kirk's call. |
| D-12 | **Gold, US currency and graded/slabbed fields exist from day one**, even though it's unknown whether the collection has any. | Cheaper than migrating live data. |
| D-13 | **One Postgres sequence per ID prefix**, issued by a database function. Not `settings` rows. | Sequences are safe under concurrent saves and never hand out a number twice. Gaps are allowed. |
| D-14 | **Bulk-entry mode is Phase 3, not a late polish item.** | ~200 bottles. |
| D-15 | **Mintage figures are never hard-coded.** Reference stores tier + rationale; any mintage must be sourced (Charlton) or marked "needs verification". | |
| D-16 | **Email + password sign-in, one owner account; all data owner-only under RLS.** | The data is an inventory of valuables in a home. (Dec 2026, Kirk's call.) |
| D-17 | **Supabase + GitHub Pages, single `index.html` plus `lib/*.js`, no build step.** | Matches Kirk's other apps and his pull-request workflow. (Dec 2026, replaces Apps Script.) |

---

## 2. Physical workflow the app supports

1. Label a batch of bottles first (app can **reserve IDs** ahead of photographing). Label cap **and** body; caps get separated.
2. Per container: photo of the container and label, then contents layout.
3. Per homogeneous group: entry type, denomination, year, quantity, close-ups as prompted.
4. Answer any physical-test prompts (magnet, shoulder fold, dot, etc.).
5. Phase 2+: valuation runs, item lands on the dashboard.

UI rules: phone first, one-handed, glove-friendly. Test prompts are full-width two-button controls, no dropdowns. **Don't clean any coin before it's been looked at.**

---

## 3. Database schema (6 tables)

Column names below are the design names. In Postgres they become snake_case (`ItemID` → `item_id`, `MeltValuePerUnitCAD` → `melt_value_per_unit_cad`). Enums become `check` constraints or Postgres enum types, and FKs become real foreign keys. `schema.sql` is idempotent (`create table if not exists`, `add column if not exists`), so later phases add columns without a rebuild. That replaces the old `ensureTab_` idea.

### 3.1 `items`: one row per homogeneous group

| Column | Type | Notes |
|---|---|---|
| `ItemID` | PK | `ITM-00001` |
| `TempID` | string | Client UUID from offline capture; blank after sync |
| `EntryType` | enum | `Coin_Single` \| `Coin_Bulk` \| `Banknote` |
| `ContainerID` | FK → Containers | Blank if loose |
| `Issuer` | enum | `Canada` \| `Province_of_Canada` \| `Newfoundland` \| `United_States` \| `Other` (Newfoundland had its own coinage to 1947) |
| `FaceCurrency` | enum | `CAD` \| `USD` |
| `Denomination` | enum | Coins `1c 5c 10c 20c 25c 50c 1d 2d 5d 10d…`; notes `N1 N2 N5 N10 N20 N50 N100 N1000` |
| `Year` | int, nullable | |
| `YearUncertain` | bool | Worn/illegible dates |
| `MintMark` | string | `H`, `C`, `P`, blank |
| `Variety` | string | "Shoulder Fold", "Dot", "Large Date", "Maple Leaf"… |
| `Quantity` | int | 1 for singles; count for bulk; note count for runs |
| `Composition` | enum | `Ag925 Ag900 Ag800 Ag500 Ag400 Ag350 Ag_800_or_500 Ni NiPlatedSteel Bronze Zinc Tombac ChromeSteel Au900 Au917 Au999 Paper Unknown` |
| `CompositionSource` | enum | `Reference` \| `MagnetTest` \| `UserOverride` \| `Unresolvable` |
| `MagnetTest` | enum | `Sticks` \| `DoesNotStick` \| `NotTested` \| `NotApplicable` |
| `PMark` | enum | `Present` \| `Absent` \| `NotChecked` \| `NotApplicable` |
| `SerialNumber` | string | Single note |
| `SerialRangeStart` / `SerialRangeEnd` | string | Sequential runs stay **one row** |
| `SerialPrefix` | string | e.g. `AB`, `*BC` |
| `ReplacementNote` | enum | `Yes` \| `No` \| `NotChecked` \| `NotApplicable` |
| `SerialPattern` | enum | `None Radar Solid Ladder LowSerial Repeater Other NotChecked` (auto-detected, user-confirmed) |
| `SeriesName` | string | "1954 Devil's Face", "1986 Birds of Canada" |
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
| `ValuationDate` | date | |
| `AISummary` | string | One line for list view |
| `InputsHash` | string | Hash of valuation inputs; drives the "stale valuation" badge |

### 3.2 `containers`

| Column | Notes |
|---|---|
| `ContainerID` | PK, e.g. `PB-001` (see §4) |
| `ContainerType` | `PillBottle Capsule CoinCase Sleeve Envelope Sheet Album Roll Box Slab` |
| `PhysicalLabel` | What's actually written on it; recorded separately so mismatches show |
| `StorageLocation`, `DateLabelled`, `StoragePath` | `StoragePath` = the container's folder in the `photos` bucket |
| `ItemCount`, `CoinCount` | Derived (Σ Quantity of child items) |
| `Status` | `Open` \| `Catalogued` \| `Verified` \| `Retired` |
| `Notes` | |

### 3.3 `photos`

`PhotoID` (`PH-000001`), `ParentType` (`Item` \| `Container`), `ParentID`, `StoragePath` (2048 px), `AiPath` (1024 px), `ThumbPath` (~400 px), `PhotoRole` (`Obverse Reverse HolderLabel DateCloseup MintMarkCloseup ContentsLayout SerialCloseup EdgeView Other`), `CapturedAt`, `MimeType`, `FileName`, `SentToAI`, `Notes`.

### 3.4 `valuation_history`: append-only

`ValuationID` (`VAL-000001`), `ItemID`, `Timestamp`, `Source` (`AI` \| `Manual` \| `ReferenceModule` \| `ProfessionalAppraisal`), `ModelVersion`, `SpotSilverCAD`, `SpotGoldCAD`, `MeltValueTotalCAD`, `ValueLowTotal`, `ValueTypicalTotal`, `ValueHighTotal`, `Confidence`, `ConditionAssumption`, `Rationale`, `WhatWouldChangeIt`, `ChangeReason` (`initial test_answered better_photo manual_override appraisal_received rerun`), `InputsHash`, `SupersededBy`.

**Nothing in this table is ever updated in place except `SupersededBy`.** The database enforces this: no update or delete policy, and writes go through a function that sets `SupersededBy` on the previous row.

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

### 3.6 `spot_log`

`LogID`, `Timestamp`, `Metal` (`Ag` \| `Au`), `PriceCADPerOzt`, `EnteredBy`. Lets you reconstruct collection value on any past date.

### 3.7 Supporting objects

- `app_owner`: one row, the owner's `auth.users` id. Every RLS policy checks it.
- `id_reservations`: IDs reserved ahead of labelling (`ID`, `ReservedAt`, `UsedAt`). Reserved IDs are never reissued, even if unused.
- One sequence per prefix (`seq_pb`, `seq_itm`, …).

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
| Photo | `PH-######` | 6 |
| Valuation | `VAL-######` | 6 |

- Sequential per prefix, zero-padded, never reused.
- Issued by a database function (`issue_id(prefix)`, `reserve_ids(prefix, n)`) from one Postgres sequence per prefix. Owner-only. A failed save can leave a gap; that's fine, a number is never reused.
- App shows the next ID before you write on the bottle. Because a sequence can't be peeked safely, writing an ID on a bottle should go through **Reserve IDs** (reserve 1 or a batch), and saving a container uses up its reservation.
- If a counter passes its width (e.g. PB-999), widen rather than wrap or truncate (careful: Postgres `lpad` truncates), and warn.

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

### 5.4 Banknotes

- **1954 Devil's Face** vs the far commoner modified portrait: blocking portrait close-up.
- **1986 Birds of Canada:** $2–$1000.
- **$2 note** discontinued 1996. Uncut sheets: size (4/8/20/40) matters a lot.
- **Serial premiums:** radar, solid, ladder, low serial (0000001–0000100), repeater. Auto-detected.
- **Replacement notes:** asterisk prefix in older series; newer series use per-series prefixes. Store "check per series against Charlton", **don't guess a prefix list**.
- **Sequential runs** stay one row with a range.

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
| R-13 | Coin_Bulk | "All same denomination **and** year?" | Yes | No → force split into multiple Items, same container |
| R-14 | Coin_Bulk, 10¢/25¢/50¢, ≤ 1968 | "Confirm the count" (re-enter) | Yes | Double entry on the field that costs money |
| R-15 | 1954 banknote | Portrait close-up; Devil's Face vs modified | Yes | Sets `SeriesName` |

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

### Phase 0: Plan (this PR)
- `PLAN.md` rewritten for Supabase, `CLAUDE.md`, `README.md`, `.gitignore`. No code. Kirk approves before Phase 1.

### Phase 1a: Database and sign-in
- `supabase/schema.sql`: all §3 tables and columns (gold/US/slab included), enums, `app_owner`, sequences, `issue_id` / `reserve_ids`, RLS (owner-only), private `photos` bucket and its storage policies, `settings` seeded. Idempotent; never drops data.
- `supabase/tests/security-tests.sql`: anonymous and non-owner users can't read or write anything, `valuation_history` can't be updated except `SupersededBy`, IDs never repeat.
- `supabase/SETUP.md`: Kirk's dashboard steps (§0).
- `index.html` shell: email + password sign-in, sign-out, session kept on the phone, Add to Home Screen.
- `lib/ids.js` + tests (formatting, widening past width).

### Phase 1b: Capture
- Reserve IDs screen.
- Capture flow: container → photos with roles → item entry (single, bulk, banknote).
- `lib/images.js`: client-side resize to 2048 / 1024 / ~400 px.
- Upload into `photos/<ContainerID>/`; Photo rows with all three paths.
- List view with search (thumbnails through signed URLs); detail view; edit; retire.
- **Export everything** button (CSV per table). On Pro, Supabase's daily backups cover the database too.

### Phase 1c: Offline queue
- IndexedDB, TempID, state machine `pending → photos_uploaded → row_written → done`; no orphaned photos on partial failure (a cleanup pass removes uploads whose row never landed).

**Done when:** two or three real bottles are fully catalogued with photos, and the Storage folders and table rows match.

### Phase 2: Reference, tests, melt and Claude advisory
- `lib/reference.js` (§5) after a one-time Charlton check; `lib/rules.js` (§6) with test prompts in the UI; `TestsOutstanding` and `Status` computed on save.
- `lib/valuation.js` (§7): melt (including 1967 range), face floor, realizable. `lib/serials.js`.
- Spot price entry screen + `spot_log`.
- Dashboard (§7).
- Edge Function `advise`: key from function secrets, model from `settings.ai_model`. Sends the 1024 px images + item fields + reference findings. **Refuses** while blocking tests are open, for Museum tier, or when `ai_enabled = false`.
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
- Insurance/estate report: printable PDF summary with totals, appraisal list, photos, spot date and value-band definitions; CSV export; photo archive download.
- Build out US composition and key dates; gold melt path; slab handling (cert lookup is manual entry).
- Professional appraisal entry (`ProfessionalAppraisal` source).
- Point-in-time value from `spot_log` + history ("what was it worth on date X").
- Optional read-only viewer login for an executor or insurer.

### Phase 5: Only if needed
- Optional automatic spot-price fetch (keep manual entry as the default and source of record).

---

## 9. Open items for Kirk

- Fill in the Charlton verification for §5 before Phase 2 locks the tables.
- Supabase: move the organization to Pro (third project), then create `coin-registry` (Phase 1a).
- Get an Anthropic API key before Phase 2 (it goes into Edge Function secrets, never into chat).
- Confirm once the collection is home: any gold, US material or slabs? (Fields exist regardless.)
