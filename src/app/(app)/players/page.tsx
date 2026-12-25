import { auth } from "@/lib/auth";
import { getFreshLeagueForUser } from "@/lib/league/fresh-league";
import { getNoLeaguePlayerPool } from "@/lib/players/pool-snapshot";
import { PlayersDirectory } from "@/components/players-directory";
import { PoolFreshnessBanner } from "@/components/pool-freshness-banner";
import type { LeagueData } from "@/lib/types";

export default async function PlayersPage() {
  const session = await auth();
  const fresh = session?.user?.id
    ? await getFreshLeagueForUser(session.user.id)
    : null;
  const connected = fresh?.league ?? null;

  // No league: search the whole NFL pool (same one Trades uses), full PPR.
  const pool = connected ? null : await getNoLeaguePlayerPool();
  const league: LeagueData = connected ?? {
    leagueId: "",
    season: pool!.freshness.season,
    name: "NFL players",
    currentWeek: pool!.freshness.currentWeek,
    scoringPeriodId: pool!.freshness.currentWeek,
    isDemo: false,
    teams: [],
    matchups: [],
    freeAgents: pool!.players,
    lastSyncedAt: "",
  };

  return (
    <div className="space-y-6">
      <div className="animate-fade-up">
        <h1 className="type-page text-emerald-950">Players</h1>
        <p className="type-body mt-2 text-emerald-950/60">
          {pool
            ? "Every NFL player with projections and recent form, scored as full PPR. Connect a league to see who owns whom."
            : "Owned players and free agents — projections, actuals, and league-wide ownership when your host publishes it (ESPN does, Sleeper doesn\u2019t)."}
        </p>
      </div>
      <PoolFreshnessBanner freshness={(fresh ?? pool!).freshness} />
      <div className="animate-fade-up-delay surface-card px-2 py-3 sm:px-3 sm:py-4">
        <PlayersDirectory league={league} noLeague={!connected} />
      </div>
    </div>
  );
}
