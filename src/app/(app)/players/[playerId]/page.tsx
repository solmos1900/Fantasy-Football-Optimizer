import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getFreshLeagueForUser } from "@/lib/league/fresh-league";
import {
  buildPlayerDetailInsight,
  findPlayerInLeague,
} from "@/lib/insights/player-detail";
import {
  computeTrendsFromLeague,
  enrichPlayersWithSnapshots,
  loadTrendMap,
} from "@/lib/insights/trends";
import {
  fetchEspnPlayerNews,
  newsFromRosterInjuries,
} from "@/lib/espn/news";
import { EmptyLeagueConnect } from "@/components/empty-league-connect";
import { PlayerDetailSheet } from "@/components/player-detail-sheet";
import { formatPoolFreshnessLabel } from "@/lib/players/pool";
import { leagueScoring } from "@/lib/league/scoring";

export const dynamic = "force-dynamic";

export default async function PlayerDetailPage({
  params,
}: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await params;
  const session = await auth();
  const fresh = session?.user?.id
    ? await getFreshLeagueForUser(session.user.id)
    : null;
  const rawLeague = fresh?.league ?? null;

  if (!fresh || !rawLeague) {
    return (
      <EmptyLeagueConnect
        title="Player"
        message="Connect your ESPN or Sleeper league to open player drill-downs with projections and defense comps."
      />
    );
  }

  // Trends are stored when the league syncs. Re-writing them here would save
  // borrowed pool numbers as if they were this league's own.
  let trendMap = await loadTrendMap(rawLeague);
  if (trendMap.size === 0) {
    trendMap = computeTrendsFromLeague(rawLeague);
  }
  const league = enrichPlayersWithSnapshots(rawLeague, trendMap);

  const found = findPlayerInLeague(league, decodeURIComponent(playerId));
  if (!found) notFound();

  const { player } = found;
  const playerTrend = trendMap.get(player.espnId) ?? null;
  const insight = buildPlayerDetailInsight(league, player, playerTrend);

  let news = await fetchEspnPlayerNews([player], 6);
  if (!news.length) {
    news = newsFromRosterInjuries([player]).slice(0, 3);
  } else {
    // Prefer headlines that mention this player by name.
    const named = news.filter((n) =>
      n.playerNames?.some(
        (pn) => pn.toLowerCase() === player.name.toLowerCase(),
      ),
    );
    news = (named.length ? named : news).slice(0, 4);
  }

  return (
    <PlayerDetailSheet
      player={player}
      league={league}
      insight={insight}
      trend={playerTrend}
      news={news}
      scoringLabel={leagueScoring(league).label}
      freshnessLabel={formatPoolFreshnessLabel(fresh.freshness)}
      staleWarning={fresh.freshness.warning}
    />
  );
}
