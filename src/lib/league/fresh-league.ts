/**
 * Connected leagues are stored as a copy from the last sync. Injuries,
 * opponents and the NFL week move on without it, so pages that give advice
 * read the league through here: newer facts from the shared player pool are
 * laid over the copy, and an old copy says so (#206, #176).
 */

import { getNoLeaguePlayerPool } from "@/lib/players/pool-snapshot";
import {
  INJURY_REFRESH_FAILED,
  minutesAgoLabel,
  type PlayerPoolBundle,
  type PlayerPoolFreshness,
} from "@/lib/players/pool";
import { getLeagueDataForUser } from "@/lib/league/service";
import { leagueScoring } from "@/lib/league/scoring";
import { isUnavailableStatus } from "@/lib/insights/availability";
import type { FantasyPlayer, InjuryStatus, LeagueData, WeeklyScore } from "@/lib/types";
import { moreSeriousInjuryStatus } from "@/lib/espn/injuries";

/** The scheduled sync runs twice a day, so older than this means it's failing. */
export const LEAGUE_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

type Pool = Pick<PlayerPoolBundle, "players" | "freshness">;

export type FreshLeague = {
  league: LeagueData;
  freshness: PlayerPoolFreshness;
};

export function leagueStaleWarning(
  lastSyncedAt: string,
  now = Date.now(),
): string | null {
  const at = Date.parse(lastSyncedAt);
  if (Number.isFinite(at) && now - at <= LEAGUE_STALE_AFTER_MS) return null;
  const ago = Number.isFinite(at) ? minutesAgoLabel(lastSyncedAt) : null;
  return `Your league was last synced ${ago ?? "a while ago"}. Rosters and lineups may have changed since. Sync your league to update them.`;
}

function mergeWeeks(
  own: WeeklyScore[] | undefined,
  pool: WeeklyScore[] | undefined,
): WeeklyScore[] | undefined {
  const have = new Set(
    (own ?? []).filter((w) => w.points != null).map((w) => w.week),
  );
  const extra = (pool ?? []).filter(
    (w) => w.points != null && !have.has(w.week),
  );
  if (!extra.length) return own;
  const added = new Set(extra.map((w) => w.week));
  return [...(own ?? []).filter((w) => !added.has(w.week)), ...extra].sort(
    (a, b) => b.week - a.week,
  );
}

/** Lay newer pool facts over a stored league copy. Pure. */
export function overlayFreshPool(league: LeagueData, pool: Pool): LeagueData {
  const poolAt = Date.parse(pool.freshness.projectionsUpdatedAt ?? "");
  const syncedAt = Date.parse(league.lastSyncedAt);
  // The league copy is the newer of the two (or the pool has no date).
  if (!Number.isFinite(poolAt) || poolAt <= syncedAt) return league;
  if (pool.freshness.season !== league.season) return league;

  const leagueWeek = league.scoringPeriodId || league.currentWeek;
  const week = pool.freshness.currentWeek;
  if (week < leagueWeek) return league;
  const newWeek = week > leagueWeek;
  const fullPpr = leagueScoring(league).format === "ppr";
  const injuriesOk = !pool.freshness.warning?.includes(INJURY_REFRESH_FAILED);

  const byId = new Map(pool.players.map((p) => [p.espnId, p]));
  // Kickers and defenses aren't in the pool; their team's opponent is.
  const opponentByTeam = new Map<string, string>();
  for (const p of pool.players) {
    if (p.opponent) opponentByTeam.set(p.nflTeam, p.opponent);
  }

  // The newer report wins, except when it failed to load or only words the
  // same absence more loosely (IR reported as OUT).
  const injuryNow = (stored: InjuryStatus, fresh: InjuryStatus) =>
    !injuriesOk || (isUnavailableStatus(stored) && isUnavailableStatus(fresh))
      ? moreSeriousInjuryStatus(stored, fresh)
      : fresh;

  const overlay = (p: FantasyPlayer): FantasyPlayer => {
    const fresh = byId.get(p.espnId);
    const opponent = fresh?.opponent ?? opponentByTeam.get(p.nflTeam);
    const next: FantasyPlayer = {
      ...p,
      ...(fresh
        ? {
            nflTeam: fresh.nflTeam,
            injuryStatus: injuryNow(p.injuryStatus, fresh.injuryStatus),
          }
        : {}),
      // Last week's opponent is wrong this week; unknown is better.
      opponent: opponent ?? (newWeek ? undefined : p.opponent),
    };
    // Pool scores are full PPR, so only a full PPR league can borrow them.
    if (fresh && fullPpr) {
      next.recentWeeks = mergeWeeks(p.recentWeeks, fresh.recentWeeks);
    }
    if (newWeek) {
      next.projectedPoints = (fullPpr ? fresh?.projectedPoints : null) ?? null;
      // The copy's "actual" belongs to the old week and may be half-played.
      next.actualPoints = null;
    }
    return next;
  };

  return {
    ...league,
    currentWeek: week,
    scoringPeriodId: week,
    teams: league.teams.map((t) => ({ ...t, roster: t.roster.map(overlay) })),
    freeAgents: league.freeAgents.map(overlay),
  };
}

export function buildFreshLeague(
  stored: LeagueData,
  pool: Pool | null,
  now = Date.now(),
): FreshLeague {
  const league = pool ? overlayFreshPool(stored, pool) : stored;
  return {
    league,
    freshness: {
      season: league.season,
      currentWeek: league.currentWeek,
      statsThroughWeek:
        pool?.freshness.statsThroughWeek ?? Math.max(0, league.currentWeek - 1),
      statsUpdatedAt: stored.lastSyncedAt || null,
      // The label falls back to the sync time, which is what these pages show.
      projectionsUpdatedAt: null,
      latestWeekMissing: false,
      warning: leagueStaleWarning(stored.lastSyncedAt, now),
      scoringLabel: leagueScoring(league).label,
    },
  };
}

export async function getFreshLeagueForUser(
  userId: string,
): Promise<FreshLeague | null> {
  const stored = await getLeagueDataForUser(userId);
  if (!stored) return null;
  let pool: Pool | null = null;
  try {
    pool = await getNoLeaguePlayerPool();
  } catch (err) {
    console.error("[league] player pool unavailable; showing the synced copy", err);
  }
  return buildFreshLeague(stored, pool);
}
