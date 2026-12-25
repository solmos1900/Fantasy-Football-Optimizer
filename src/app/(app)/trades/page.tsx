import { auth } from "@/lib/auth";
import { getFreshLeagueForUser } from "@/lib/league/fresh-league";
import { resolveUserTeam } from "@/lib/league/service";
import {
  computeTrendsFromLeague,
  enrichPlayersWithSnapshots,
  loadTrendMap,
} from "@/lib/insights/trends";
import { getNoLeaguePlayerPool } from "@/lib/players/pool-snapshot";
import { buildTradeTeammateInjuryIndex } from "@/lib/insights/build-trade-injury-index";
import { loadToolDisplayMeta } from "@/lib/insights/tool-display";
import { TradesHub } from "@/components/trades-hub";
import { leagueScoring } from "@/lib/league/scoring";
import { SelectTeamPrompt } from "@/components/select-team-prompt";
import type { FantasyPlayer, FantasyTeam, PlayerTrendView } from "@/lib/types";

export default async function TradesPage({
  searchParams,
}: {
  searchParams: Promise<{
    partner?: string;
    give?: string;
    get?: string;
    tool?: string;
  }>;
}) {
  const session = await auth();
  const fresh = session?.user?.id
    ? await getFreshLeagueForUser(session.user.id)
    : null;
  const rawLeague = fresh?.league ?? null;
  const params = await searchParams;

  const initialTool =
    params.tool === "who-to-start" || params.tool === "start"
      ? "who-to-start"
      : "analyzer";

  // ── No league: full NFL player pool (DB-first + short TTL refresh) ──
  if (!fresh || !rawLeague) {
    const pool = await getNoLeaguePlayerPool();
    const phantomYou: FantasyTeam = {
      id: 0,
      name: "Side A",
      abbrev: "A",
      ownerName: session?.user?.name ?? "You",
      wins: 0,
      losses: 0,
      ties: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      standing: 0,
      roster: [],
      isCurrentUser: true,
    };
    // Precomputed with the pool snapshot; compute only for older snapshots.
    const [teammateInjury, toolMeta] = await Promise.all([
      pool.teammateInjury ??
        buildTradeTeammateInjuryIndex(pool.players, pool.freshness.season),
      pool.toolMeta ??
        loadToolDisplayMeta({
          season: pool.freshness.season,
          players: pool.players,
        }),
    ]);

    return (
      <TradesHub
        league={pool.contextLeague}
        you={phantomYou}
        partners={[]}
        poolPlayers={pool.players}
        trends={pool.trends}
        isDemo={false}
        noLeague
        freshness={pool.freshness}
        initialTool={initialTool}
        teammateInjury={teammateInjury}
        toolMeta={toolMeta}
      />
    );
  }

  let trendMap = await loadTrendMap(rawLeague);
  if (trendMap.size === 0) {
    trendMap = computeTrendsFromLeague(rawLeague);
  }
  const league = enrichPlayersWithSnapshots(rawLeague, trendMap);

  const you = resolveUserTeam(league);

  if (!you) {
    return <SelectTeamPrompt title="Pick your team for trades" />;
  }

  const partners = league.teams.filter((t) => t.id !== you.id);
  const partnerId = params.partner ? Number(params.partner) : undefined;
  const giveIds = params.give
    ? params.give.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const receiveIds = params.get
    ? params.get.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  const trendsByEspnId: Record<string, PlayerTrendView> = {};
  for (const [espnId, trend] of trendMap) {
    trendsByEspnId[String(espnId)] = trend;
  }

  const poolById = new Map<string, FantasyPlayer>();
  for (const team of league.teams) {
    for (const player of team.roster) {
      if (!poolById.has(player.id)) poolById.set(player.id, player);
    }
  }
  for (const player of league.freeAgents) {
    if (!poolById.has(player.id)) poolById.set(player.id, player);
  }

  const poolPlayers = [...poolById.values()];
  // Projections and copy follow the league's own scoring (PPR / half / std).
  const scoring = leagueScoring(league);
  const [teammateInjury, toolMeta] = await Promise.all([
    buildTradeTeammateInjuryIndex(poolPlayers, league.season),
    loadToolDisplayMeta({ season: league.season, players: poolPlayers, scoring }),
  ]);

  // League-mode freshness from tool meta week snapshot + league sync.
  const freshness = {
    ...fresh.freshness,
    currentWeek: toolMeta.currentWeek,
    statsThroughWeek: toolMeta.statsThroughWeek,
    projectionsUpdatedAt: toolMeta.sleeperEmpty
      ? null
      : (toolMeta.projectionsFetchedAt ?? null),
    warning:
      [
        fresh.freshness.warning,
        toolMeta.sleeperEmpty
          ? "Weekly projections unavailable — showing — where missing."
          : null,
      ]
        .filter(Boolean)
        .join(" ") || null,
  };

  return (
    <TradesHub
      league={league}
      you={you}
      partners={partners}
      poolPlayers={poolPlayers}
      trends={trendsByEspnId}
      initialPartnerId={
        partnerId != null && !Number.isNaN(partnerId) ? partnerId : undefined
      }
      initialGiveIds={giveIds}
      initialReceiveIds={receiveIds}
      isDemo={false}
      noLeague={false}
      freshness={freshness}
      initialTool={initialTool}
      teammateInjury={teammateInjury}
      toolMeta={toolMeta}
    />
  );
}
