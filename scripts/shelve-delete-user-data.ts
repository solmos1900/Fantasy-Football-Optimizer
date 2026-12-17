/**
 * Delete ALL user data from a Gridiron IQ database, keeping the public NFL
 * data so the app can be revived quickly. IRREVERSIBLE once run with --yes.
 *
 * DRY RUN by default: prints what it would delete and changes nothing.
 *
 *   DATABASE_URL='postgres://…'  npx tsx scripts/shelve-delete-user-data.ts          # preview
 *   DATABASE_URL='postgres://…'  npx tsx scripts/shelve-delete-user-data.ts --yes    # delete
 *
 * Use the UNPOOLED connection string from the Neon console (Connection Details →
 * uncheck "Pooled connection"). Run it from your own terminal; the connection
 * string never needs to be shared with anyone.
 *
 * DELETED (user data and copies of users' league data):
 *   User (cascades: Account, Session, LeagueConnection incl. encrypted ESPN
 *   cookies + cached league snapshot, ChatConversation, ChatMessage),
 *   VerificationToken, EmailVerificationChallenge, ChatRateLimit, ApiRateLimit,
 *   ChatUsage, AnalyticsEvent, ActiveDay,
 *   EspnLeague (cascades seasons, members, teams, matchups, rosters, drafts,
 *   transactions, trades, champions, records), EspnHistoryPlayer, EspnRawResponse,
 *   PlayerWeekStat and PlayerTrendSnapshot rows scoped to a league (leagueId <> '').
 *
 * KEPT (public NFL data, rebuilt by the crons if you drop it anyway):
 *   Player, PlayerWeekStat / PlayerTrendSnapshot with leagueId = '',
 *   DefenseWeekAllow, DataIssue, PlayerPoolSnapshot.
 *
 * The script refuses to run if the schema has a table it doesn't know about
 * (a table added after this script was written), so new user data is never
 * silently skipped.
 */

import { Prisma, PrismaClient } from "@prisma/client";

const DELETED_WHOLE = [
  "User",
  "Account", // cascade of User
  "Session", // cascade of User
  "LeagueConnection", // cascade of User
  "ChatConversation", // cascade of User
  "ChatMessage", // cascade of ChatConversation
  "VerificationToken",
  "EmailVerificationChallenge",
  "ChatRateLimit",
  "ApiRateLimit",
  "ChatUsage",
  "AnalyticsEvent",
  "ActiveDay",
  "EspnLeague",
  "EspnSeason", // cascade of EspnLeague
  "EspnMember", // cascade of EspnLeague
  "EspnTeam", // cascade of EspnSeason
  "EspnTeamOwner", // cascade of EspnTeam
  "EspnMatchup", // cascade of EspnSeason
  "EspnRosterSlot", // cascade of EspnSeason
  "EspnDraftPick", // cascade of EspnSeason
  "EspnTransaction", // cascade of EspnSeason
  "EspnSeasonChampion", // cascade of EspnSeason
  "EspnTrade", // cascade of EspnSeason
  "EspnMemberRecord", // cascade of EspnMember
  "EspnHistoryPlayer",
  "EspnRawResponse",
] as const;

/** Only the league-scoped rows (leagueId <> '') of these are deleted. */
const DELETED_LEAGUE_SCOPED = ["PlayerWeekStat", "PlayerTrendSnapshot"] as const;

/** Public data, left untouched. */
const KEPT = [
  "Player",
  "DefenseWeekAllow",
  "DataIssue",
  "PlayerPoolSnapshot",
] as const;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
type CountDelegate = { count: (args?: unknown) => Promise<number> };

const prisma = new PrismaClient();
const db = (name: string) => (prisma as unknown as Record<string, CountDelegate>)[lowerFirst(name)]!;

async function counts() {
  const out: { table: string; rows: number; note?: string }[] = [];
  for (const t of DELETED_WHOLE) out.push({ table: t, rows: await db(t).count() });
  for (const t of DELETED_LEAGUE_SCOPED) {
    out.push({
      table: t,
      rows: await db(t).count({ where: { leagueId: { not: "" } } }),
      note: "league-scoped rows only",
    });
  }
  return out;
}

async function main() {
  const execute = process.argv.includes("--yes");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to the database you want to clean.");
  const host = new URL(url).host;

  const known = new Set<string>([...DELETED_WHOLE, ...DELETED_LEAGUE_SCOPED, ...KEPT, "PlayerWeekStat", "PlayerTrendSnapshot"]);
  const unknown = Prisma.dmmf.datamodel.models.map((m) => m.name).filter((n) => !known.has(n));
  if (unknown.length) {
    throw new Error(
      `Schema has tables this script doesn't know: ${unknown.join(", ")}. ` +
        "Decide whether each holds user data and add it to the DELETED or KEPT list.",
    );
  }

  console.log(`Database host: ${host}`);
  console.log(execute ? "MODE: DELETE (--yes)\n" : "MODE: dry run (nothing will change)\n");

  const before = await counts();
  console.table(before.map((r) => ({ table: r.table, "rows to delete": r.rows, note: r.note ?? "" })).filter((r) => r["rows to delete"] > 0));
  const total = before.reduce((n, r) => n + r.rows, 0);
  console.log(`Total rows in user-data tables: ${total}`);

  if (!execute) {
    console.log("\nDry run only. Re-run with --yes to delete these rows permanently.");
    return;
  }

  await prisma.$transaction(
    [
      // Cascades to Account, Session, LeagueConnection, ChatConversation, ChatMessage.
      prisma.user.deleteMany(),
      prisma.verificationToken.deleteMany(),
      prisma.emailVerificationChallenge.deleteMany(),
      prisma.chatRateLimit.deleteMany(),
      prisma.apiRateLimit.deleteMany(),
      prisma.chatUsage.deleteMany(),
      prisma.analyticsEvent.deleteMany(),
      prisma.activeDay.deleteMany(),
      // Cascades to seasons, members, teams, matchups, rosters, drafts, trades, …
      prisma.espnLeague.deleteMany(),
      prisma.espnHistoryPlayer.deleteMany(),
      prisma.espnRawResponse.deleteMany(),
      prisma.playerWeekStat.deleteMany({ where: { leagueId: { not: "" } } }),
      prisma.playerTrendSnapshot.deleteMany({ where: { leagueId: { not: "" } } }),
    ],
  );

  const after = await counts();
  const left = after.filter((r) => r.rows > 0);
  console.log("\nAfter deletion:");
  if (left.length) {
    console.table(left);
    throw new Error("Some user-data tables still have rows (see above).");
  }
  console.log("All user-data tables are empty.");
  for (const t of KEPT) console.log(`  kept ${t}: ${await db(t).count()} rows`);
  console.log(`  kept Player-level stats: ${await prisma.playerWeekStat.count()} PlayerWeekStat rows (public)`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
