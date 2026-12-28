# CLAUDE.md: Coin & Currency Registry

Read `PLAN.md` before doing anything. It's the full design; the decisions in §1 are locked.

## Who Kirk is
Not a developer and not a coin specialist. Claude writes all the code. For every dashboard task (Cloudflare, GitHub), give exact click-by-click steps and say exactly what, if anything, to send back. Never ask Kirk to run commands.

## Ground rules
- **Stack:** Cloudflare free tier. One Worker (`worker/index.mjs`) serves the static front end in `public/` (`index.html`, `lib/*.js`, icons) and the `/api` routes, with every request passing the sign-in check first; D1 database `coin-registry`; R2 bucket `coin-photos`; Cloudflare Access for sign-in; Workers Builds deploys from GitHub. The front end has no bundler or framework. `package.json` exists only to pin `wrangler` and run tests.
- **Branches and merging:** never push straight to `main`; merging to `main` deploys live. Every change goes on a branch with a pull request, one logical change per PR. **Claude merges only when Kirk explicitly says so**, and never merges on its own initiative.
- **Backend changes** (tables, auth, storage, bindings) are proposed and approved before code is written. Schema changes are new numbered files in `migrations/` (added to `migrations/index.mjs`), applied by the Worker itself; never edit an applied file, never drop tables or delete data. Update `SETUP.md` in the same PR when Kirk has a dashboard step.
- **Privacy:** Access guards every hostname (workers.dev and previews). The Worker verifies the `Cf-Access-Jwt-Assertion` token and the owner email on every request (page and API), fails closed until `TEAM_DOMAIN`, `ACCESS_AUD` and `OWNER_EMAILS` are set, and requires the `X-Coin-Registry: 1` header plus same origin on changes; never trust headers alone, never add a public route to data or photos, never weaken a check to make something work.
- **Secrets:** API keys live only in Worker secrets (`ANTHROPIC_API_KEY`, `NUMISTA_API_KEY`, `METALS_API_KEY`, `PCGS_API_TOKEN`). Never put them, collection data, photos or exports in the repo, the page or the `settings` table. The D1 Database ID and Access team domain/AUD aren't secrets.
- **Pure logic** (reference, rules, valuation, ID formatting, serial patterns) lives in `public/lib/*.js` (wrapped in one object per file, e.g. `const Ids = (() => {...})()`), runs in the browser, the Worker and Node, and is covered by `node --test` files in `/test` (`npm test`; Node's built-in SQLite stands in for D1 in `test/helpers/d1.mjs`). Run `npm run check` to confirm the Worker still bundles. End each file with:
  `if (typeof module !== 'undefined') module.exports = Ids;`
- **IDs** come only from the `counters` table via the Worker, in one atomic statement. Never reused; delete means `Status = Retired`. Widen past the width, never wrap or truncate.
- `valuation_history` is append-only (SQLite triggers). Only `superseded_by` is ever updated.
- **Outside APIs** (PLAN.md §11) are called only by the Worker, cached in `outside_cache`, labelled with source and date, never overwrite confirmed fields, and must fail gracefully (D-23).
- Melt and numismatic values are never added together (D-4). Every value shows its source and date (D-20).
- Never hard-code mintage figures. Reference data gets verified against Charlton before it's locked.
- **Recognition suggests, Kirk confirms (D-19).** Claude never grades and never saves a value-changing field without a tap.
- Don't call the Claude API with blocking tests open, for Museum tier, or with `ai_enabled` off. Re-running a valuation is always a manual action (no silent API spend).
- **Phones first:** iPhone Safari as a home-screen app, one-handed, works with thin gloves; big two-button test prompts, no dropdowns for tests. Capture must not wait on the network once the offline queue ships.
- Build one phase at a time. At the end of each phase, list exactly what Kirk should test on real coins.
