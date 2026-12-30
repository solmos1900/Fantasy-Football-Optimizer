@AGENTS.md

# Gridiron IQ

Weekly fantasy football advice (start/sit, trades, waivers) for ESPN and Sleeper leagues, or with no league.
Next.js 16 App Router, Auth.js, Prisma + Postgres (Neon), Tailwind, on Vercel.

**Find code with [`docs/APP_MAP.md`](docs/APP_MAP.md)**: it lists the files behind each screen and job.
Look up your area there and open only those files. **Read `docs/ACCURACY_RULES.md` before changing any
number, label or advice**; it holds the owner's hard rules.

## Rules
- **Never invent data.** Unknown stays `null` and shows as "—" or "no projection yet", never 0.0.
  `pointsOrZero` is for sorting and sums only; never save its result.
- **Full PPR, one quarterback** is the no-league default. Connected leagues use their own scoring, labelled
  (`src/lib/league/scoring.ts`).
- **Actual points in the no-league pool come from nflverse only.** ESPN gives injuries and ownership,
  Sleeper gives projections.
- **Completed weeks only** for averages, trends and defense comparisons.
- **Pages that give league advice read the league through `src/lib/league/fresh-league.ts`**, not the stored copy.
- **One rule for "can this player play":** `src/lib/insights/availability.ts`. Don't re-check statuses elsewhere.
- **Always show full player name and team** (`formatPlayerLabel`). Match players by id, never by name alone,
  and pass team codes through `src/lib/espn/pro-teams.ts` (WSH and WAS are the same team).
- **Guests never see another person's league.** ESPN cookies are encrypted and must never reach the browser or logs.
- **Accounts join only on a verified email** (`src/lib/auth/oauth-email-policy.ts`).
- Trade grades and advice are rule-based TypeScript. In chat, numbers come from the tools, never the model.
- Database changes need a new folder in `prisma/migrations/`. Never edit an old one. Only production and local builds run migrations.

The Home screen is a tools page. The AI chat (`src/components/chat/chat-home.tsx`) is built but not on any
live screen, though the README says otherwise.

## Check your work
```bash
npm run lint
npm run typecheck
npm run verify:offline
npx next build
```

These match the CI checks. While working, run just the `verify:*` script for your area (the map says which).
Add new checks as `scripts/verify-<name>.ts` and include them in `verify:offline`. `verify:insights`,
`verify:golden`, `verify:pool` and `verify:sleeper-proj-name-match` aren't in that suite: they need a filled
database or live feeds, so they can fail for outside reasons.
`npm run build` runs migrations on `DATABASE_URL`; use `npx next build` unless you mean to.

## Keep this guide useful
When you add, move or remove a file listed in the map, update `docs/APP_MAP.md` in the same pull request.
Add a rule here only if breaking it would cause a real bug. Keep this file under 60 lines.
