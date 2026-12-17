# Gridiron IQ: shelved

Shelved on **2026-12-17**. Nothing was deleted from the code or the Vercel project;
the site is **paused** and can be revived. This file is the checklist for doing that
(and for finishing the shutdown).

## Where everything is

| Thing | Where |
| --- | --- |
| Production site | Vercel project `gridiron_iq` (`prj_CaxQxv8LvcZPKQRs3u8CAmRX3Xpk`), team `solmos1900's projects` (`team_5JwaWtXfL1zLO5snBvfnGBIs`). Production domain `fantasyfootballoptimizer-kappa.vercel.app`. **Paused** (returns 503). |
| Last production build | `main` at `ab8bb51` (PR #255, 2026-11-22) |
| Database | Neon Postgres, attached through the Vercel Marketplace (the `DATABASE_*` variables). |
| Unmerged work | Branch `claude/gallant-knuth-s276p8` (chat fixes, mobile fix, portfolio screenshots, this file, the deletion script). Branch `screenshots/carousel` (two phone screenshots). |
| Open PRs | #168 **security fix (pending-signup password takeover), merge before going live**; #249, #250, #251 (wrong player advice: missing projections, PUP/suspended, Doubtful). |
| Design | Playoff-push redesign mockups (12 phone screens): https://claude.ai/artifact/F3eaXTxJ4oZoZ36fxRSqC6 (private to the owner's Claude account) |
| Eval | `eval/chat/` (50 questions). Results and history in `eval/chat/RESULTS.md`: 98% tool accuracy, 0 invented stats, $0.00096/question on `google/gemini-2.5-flash`. |
| Screenshots | `docs/screenshots/portfolio/` (on the unmerged branch) |

## Shutdown checklist

- [x] Vercel project paused (site down, nothing serves requests).
- [x] **Delete user data from the Neon database.** Done 2026-12-17 with the SQL in "Deleting user data" below; the owner confirmed the preview query then showed 0 rows in every user table.
- [ ] Delete the AI Gateway API key made for the eval (Vercel → AI Gateway → API Keys), and the copy saved in the Claude environment's settings. Production chat does not use a key (it uses Vercel's automatic sign-in), so nothing to remove from the Vercel variables.
- [ ] AI Gateway billing is **team-wide**, shared with the team's other projects. Check they don't need it before removing the card.
- [ ] Optional: disable the project's Cron Jobs in the Vercel dashboard. While paused they call a blocked deployment and do nothing, but they stay scheduled.

## Deleting user data

Two equivalent ways to delete every user's data and the copies of their league data
while keeping the public NFL data. Vercel stores the database credentials write-only,
so both must be run by you, with access to the Neon database.

**Option A: Neon SQL Editor (nothing to install).** Open the Neon console → your
project → **SQL Editor**. Paste `scripts/shelve-delete-user-data.sql` one block at a
time: run BLOCK 1 (a read-only preview; an `UNKNOWN TABLE` row means stop), then
BLOCK 2 (the irreversible deletes, safe to re-run), then BLOCK 1 again (every row
above the `KEPT` rows should be 0).

**Option B: script from a checkout.** `scripts/shelve-delete-user-data.ts` does the
same thing. It is a dry run unless you pass `--yes`, prints the database host first, and
refuses to run if the schema has a table it doesn't know.

```bash
# Neon console → Connect → turn OFF "Connection pooling" → copy the string
DATABASE_URL='postgresql://…' npx tsx scripts/shelve-delete-user-data.ts        # preview
DATABASE_URL='postgresql://…' npx tsx scripts/shelve-delete-user-data.ts --yes  # delete
```

Deleted: accounts, sessions, saved leagues (including the encrypted ESPN cookies and
cached league snapshots), chats, sign-in tokens, usage and analytics rows, ESPN league
history, and league-scoped stat rows. Kept: `Player`, public
`PlayerWeekStat`/`PlayerTrendSnapshot`, `DefenseWeekAllow`, `DataIssue`,
`PlayerPoolSnapshot`.

Both were tested only on a local Postgres with the same schema. If the database was
set up with Neon Auth, also check its own `neon_auth` schema in the Neon console (this
app signs users in with Auth.js, so it should be empty).

To wipe everything instead: delete the Neon project. A new database refills from the
public feeds (see step 7 below); you lose only history.

## Reviving it

1. **Merge the pending work.** Merge `claude/gallant-knuth-s276p8` (fixes the first chat
   message vanishing and the false "AI chat unavailable" notice). Review and merge
   **PR #168** (security) and, if still wanted, #249–#251.
2. **New season.** Change `DEFAULT_ESPN_SEASON` and `NEXT_PUBLIC_DEFAULT_SEASON` in
   Vercel (production and preview).
3. **Dependencies.** `npm audit --omit=dev`, then upgrade Next.js. The build fails on
   Next.js versions with known advisories (it did on 16.4.3). `npm run audit:prod` runs in CI.
4. **Database.** If the Neon project still exists, nothing to do: the build runs
   `prisma migrate deploy`. If it was deleted, create a new one and update the `DATABASE_*` variables.
5. **AI Gateway.** Top up credits. The free tier allows only 5 model requests per minute for
   the whole team (about 2 chat questions a minute) and blocked the Claude models I tried. Confirm
   `CHAT_DISABLED` is `0` and the `CHAT_*_DAILY_TOKEN_BUDGET` variables are what you want.
6. **Check the other variables** exist and still work: `AUTH_SECRET`, `AUTH_URL`,
   Google OAuth ID/secret (and the redirect URL), `RESEND_API_KEY`/`EMAIL_FROM`,
   Turnstile site/secret keys, `CRON_SECRET`, `ESPN_COOKIE_ENCRYPTION_KEY`,
   `ADMIN_EMAILS` (for `/admin/metrics`), `OPS_ALERT_WEBHOOK_URL`.
7. **Unpause** (`unpause_project` through the Vercel connector, or the dashboard) and redeploy
   `main`. Then load the player data by calling the crons, each with
   `Authorization: Bearer $CRON_SECRET`:
   - `GET /api/cron/pool-refresh` once.
   - `GET /api/cron/nflverse-usage` **repeatedly**: each call rebuilds about two weeks of
     stats; stop when the response shows `actualsRebuild.complete: true`.
   - Then `pool-refresh` again. The scheduled crons keep it fresh after that.
8. **Check the data sources still work:** ESPN's scoreboard and league-settings formats,
   Sleeper's API, and the nflverse file names. They change between seasons.
9. **Test:** `npm run verify:offline`, `npm run verify:golden` (the golden fixture lists
   players' teams, so offseason trades make it fail until updated: Josh Downs did),
   and `npm run eval:chat -- --reps 3` (needs `AI_GATEWAY_API_KEY`; costs well under $1).
   Then click through as a guest and with a real league.

## Schedules (vercel.json)

Cleanup daily 08:00 UTC · nflverse stats Tue 17:00 and Wed 14:00 UTC ·
league sync (rosters) daily 11:00 and 23:00 UTC.

## Known gaps and ideas

- Chat tools only take players chosen with an @ mention; typed names can't be looked up (needs a `find_players` tool).
- TE-premium scoring shows in labels but doesn't change TE valuation; kickers and defenses are thin.
- No Yahoo support (the connect screen no longer mentions it).
- No paid plan, Sentry, or legal review yet.
- The redesign mockups (link above) are not built. The cheapest start is the "This Week" home screen (matchup, before-kickoff to-do list) and the 4-tab navigation. The playoff bracket would need new data from Sleeper (`/winners_bracket`) and ESPN.
- `next dev` rewrites `AGENTS.md` on start; don't commit that change.
