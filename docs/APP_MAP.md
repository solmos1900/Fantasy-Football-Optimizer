# App map

Which files to open for each part of the app. Go to your row, open those files, and stop there if they answer it.
Paths are under `src/`; pages are under `src/app/(app)/`.

## Screens

| Screen | Page | Main files |
| --- | --- | --- |
| Tabs and layout | `app/(app)/layout.tsx` | `components/app-nav.tsx`, `components/navigation-progress.tsx` |
| Landing | `app/page.tsx` | `components/{landing-entrance,install-app,brand}.tsx` |
| Sign in, guest entry | `app/login/page.tsx` | `components/{login-actions,bot-check}.tsx` |
| Home (tools) | `app/(app)/dashboard/page.tsx` | all in the page |
| My Team | `app/(app)/team/page.tsx` | `components/{player-row,roster-status-chips}.tsx`, `lib/roster-order.ts` |
| League | `app/(app)/league/page.tsx` | `components/{league-standings,sync-button}.tsx` |
| Players | `app/(app)/players/page.tsx` | `components/players-directory.tsx`, `lib/players/search.ts` |
| Player detail | `app/(app)/players/[playerId]/page.tsx` | `components/{player-detail-sheet,trend-panel}.tsx`, `lib/insights/player-detail.ts` |
| Insights | `app/(app)/insights/page.tsx` | `components/insights/{insights-board,player-signal-row,week-points-strip}.tsx`, `lib/insights/roster-signals.ts` |
| Trades: analyzer | `app/(app)/trades/page.tsx` | `components/{trades-hub,trade-analyzer,tool-player-card}.tsx`, `lib/insights/{trade-analyzer,trade-value,trade-benefits,trade-eligibility}.ts` |
| Trades: Who to Start | `app/(app)/trades/page.tsx` | `components/{who-to-start,start-sit-board}.tsx`, `lib/insights/who-to-start.ts` |
| Connect a league | `app/(app)/connect/page.tsx` | `components/{connect-league-form,sleeper-connect-card,select-team-prompt}.tsx`, `components/onboarding/` |
| Account, delete account | `app/(app)/account/page.tsx` | `components/delete-account-panel.tsx`, `lib/account/delete.ts` |
| Old-data and empty notices | | `components/{league-stale-notice,pool-freshness-banner,empty-league-connect,league-locked}.tsx` |
| AI chat (not on a live screen) | `app/ui-preview/chat/page.tsx` | `components/chat/`, `lib/chat/`, `app/api/chat/`, guide in `docs/CHAT.md` |
| Usage numbers (admin) | `app/admin/metrics/page.tsx` | `lib/analytics/{events,metrics,client}.ts` |

## How things work

| Job | Files | Check (`npm run …`) |
| --- | --- | --- |
| Shared types | `lib/types.ts`, database in `prisma/schema.prisma` | `typecheck` |
| Connect and sync a league | `lib/league/{service,team,scoring}.ts`, `app/api/league/` | `verify:sync-freshness`, `verify:team-selection`, `verify:league-scoring` |
| Scheduled sync | `lib/league/scheduled-sync.ts`, `app/api/cron/league-sync/` | `verify:scheduled-league-sync` |
| Current injuries, week and opponents on a stored league | `lib/league/fresh-league.ts` | `verify:fresh-league` |
| ESPN league data | `lib/espn/{client,scoreboard,stats,pro-teams,injuries,news}.ts` | `verify:espn-null-stats`, `verify:unplayed-actuals`, `verify:injury-more-serious` |
| ESPN private-league cookies | `lib/espn/cookie-crypto.ts` | `verify:cookie-crypto`, `verify:cookie-reconnect`, `verify:sync-stale-cookies` |
| Sleeper leagues, players, projections | `lib/sleeper/{league,players,projections,id-crosswalk}.ts` | `verify:sleeper-league`, `verify:sleeper-ppr` |
| No-league player pool | `lib/players/{pool,pool-snapshot,espn-public,roster-authority}.ts` | `verify:no-league`, `verify:pool-injury-merge`, `verify:picker-eligibility` |
| Real points and usage (nflverse) | `lib/nflverse/{ingest,map,actuals-rebuild,backfill-missing-weeks,week-completeness}.ts`, `app/api/cron/nflverse-usage/` | `verify:nflverse`, `verify:nflverse-backfill`, `verify:actuals-rebuild` |
| Weekly trends | `lib/insights/{trends,trend-labels}.ts` | `verify:trend-null-wipe`, `verify:trend-fa-wipe` |
| Insights: defense, injured teammates, waivers, trade ideas | `lib/insights/{engine,defense-matchups,defense-vs-position,teammate-injury,waivers,trades}.ts` | `verify:insights`, `verify:defense`, `verify:teammate-injury` |
| Can this player play? | `lib/insights/availability.ts` | `verify:availability-advice` |
| Trade grades | `lib/insights/{trade-analyzer,trade-value,trade-benefits}.ts` | `verify:trade-benefits`, `verify:trade-value-ppg`, `verify:trade-verdict-tiers`, `verify:trade-injury-consistency` |
| Shared wording and "—" | `lib/insights/{tool-display,player-label,format-null}.ts`, `lib/utils.ts` | `verify:missing-projection-advice` |
| Sign-in, accounts, guests | `lib/auth.ts`, `lib/auth/{oauth-email-policy,safe-adapter,email-verification,auth-throttle}.ts`, `lib/cleanup/` | `verify:auth-linking`, `verify:email-auth`, `verify:guest`, `verify:cleanup` |
| Rate limits, outside requests | `lib/http/{rate-limit,api-guard,secure-fetch}.ts` | `verify:chat-rate-limit` |
| Data checks and alerts | `lib/accuracy/{data-issues,data-freshness,golden-check}.ts`, `lib/ops/alert.ts` | `verify:data-freshness-week`, `verify:golden` |
| Demo league | `lib/demo/seed.ts` | `verify:guest` |

Schedules are in `vercel.json`. More detail: `docs/DATA_SOURCES.md`, `docs/projections-and-trends.md`,
`docs/ephemeral-cleanup.md`, `docs/espn-history-schema.md`.
