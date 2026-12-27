# CLAUDE.md: Coin & Currency Registry

Read `PLAN.md` before doing anything. It's the full design; the decisions in §1 are locked.

## Ground rules
- **Stack:** Supabase (Postgres, Storage, Auth, one Edge Function) + a single `index.html` on GitHub Pages. No build step, no framework, no package.json. The only extra files are the pure-logic `lib/*.js` modules, loaded with `<script src>` tags. The Supabase client comes from a pinned jsDelivr `<script>` with an integrity hash.
- **Never push straight to `main`.** Merging to `main` deploys the app live. Every change goes on a branch with a pull request; Kirk reviews, tests and merges. One logical change per PR.
- **Backend changes** (tables, RLS, storage, Edge Function) are proposed and approved before code is written. Ship them as edits to `supabase/schema.sql`, which must stay idempotent and never drop tables or data. Update `supabase/tests/security-tests.sql` and `supabase/SETUP.md` in the same PR.
- **Privacy:** one owner account (email + password). Every table and the `photos` bucket are owner-only under RLS. The bucket is private; show photos through signed URLs. Never weaken a policy to make something work.
- **Secrets:** the Anthropic key lives only in Edge Function secrets as `ANTHROPIC_API_KEY`. Never put it, the Supabase secret/service_role key, collection data, photos or exports in the repo, the page or the `settings` table. The project URL and publishable key are public by design.
- **Pure logic** (reference, rules, valuation, ID formatting, serial patterns) lives in `lib/*.js`, runs in the browser and in Node, and is covered by `node --test` files in `/test`. End each file with:
  `if (typeof module !== 'undefined') module.exports = { ... };`
- **IDs** come only from the database functions (`issue_id`, `reserve_ids`). Never reused; delete means `Status = Retired`. Widen past the width, never wrap or truncate.
- `valuation_history` is append-only. Only `superseded_by` is ever updated.
- Melt and numismatic values are never added together (D-4).
- Never hard-code mintage figures. Reference data gets verified against Charlton before it's locked.
- **Phones first:** iPhone Safari as a home-screen app, one-handed, glove-friendly; big two-button test prompts, no dropdowns for tests. Capture must not wait on the network once the offline queue ships.
- Don't call the Claude API with blocking tests open, for Museum tier, or with `ai_enabled` off. Re-running a valuation is always a manual action (no silent API spend).
- Build one phase at a time. At the end of each phase, list exactly what Kirk should test on real coins.
