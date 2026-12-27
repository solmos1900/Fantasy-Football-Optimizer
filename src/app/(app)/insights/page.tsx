import { auth } from "@/lib/auth";
import { getFreshLeagueForUser } from "@/lib/league/fresh-league";
import { resolveUserTeam } from "@/lib/league/service";
import { LeagueStaleNotice } from "@/components/league-stale-notice";
import { EmptyLeagueConnect } from "@/components/empty-league-connect";
import { SelectTeamPrompt } from "@/components/select-team-prompt";
import { InsightsBoard } from "@/components/insights/insights-board";
import { buildRosterInsightsSignals } from "@/lib/insights/roster-signals";
import {
  enrichPlayersWithSnapshots,
  loadTrendMap,
} from "@/lib/insights/trends";

export default async function InsightsPage() {
  const session = await auth();
  const fresh = session?.user?.id
    ? await getFreshLeagueForUser(session.user.id)
    : null;
  const rawLeague = fresh?.league ?? null;

  if (!fresh || !rawLeague) {
    return (
      <EmptyLeagueConnect
        title="Insights"
        message="Connect your ESPN or Sleeper league to unlock roster signals — weekly points, usage, matchup chips, and waiver watch. Trade Analyzer / Who to Start work without a league."
      />
    );
  }

  const selected = resolveUserTeam(rawLeague);
  if (!selected) {
    return <SelectTeamPrompt title="Pick your team for Insights" />;
  }

  // Trends are persisted when the league is connected or synced (the only
  // times the league data changes). Re-writing them here cost ~12s per view.
  let trendMap = await loadTrendMap(rawLeague);
  if (trendMap.size === 0) {
    const { computeTrendsFromLeague } = await import("@/lib/insights/trends");
    trendMap = computeTrendsFromLeague(rawLeague);
  }
  const league = enrichPlayersWithSnapshots(rawLeague, trendMap);

  const you = resolveUserTeam(league);

  if (!you) {
    return <SelectTeamPrompt title="Pick your team for Insights" />;
  }

  const bundle = await buildRosterInsightsSignals(league, you);

  return (
    <div className="space-y-4">
      <LeagueStaleNotice warning={fresh.freshness.warning} />
      <InsightsBoard you={you} bundle={bundle} />
    </div>
  );
}
