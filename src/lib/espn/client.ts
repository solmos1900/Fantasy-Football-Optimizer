/**
 * ESPN Fantasy Football unofficial API client (2025–2026).
 *
 * Public leagues: leagueId + season only.
 * Private leagues: pass SWID + espn_s2 cookies from fantasy.espn.com.
 *
 * Primary endpoint pattern (season 2018+):
 *   https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/{season}/segments/0/leagues/{leagueId}
 *
 * Common views: mTeam, mRoster, mMatchup, mSettings, mStandings, kona_player_info
 */

import type {
  FantasyPlayer,
  FantasyTeam,
  InjuryStatus,
  LeagueData,
  Matchup,
  PlayerPosition,
  WeeklyScore,
} from "@/lib/types";
import { nflTeamFromEspn } from "@/lib/espn/pro-teams";
import {
  enrichLeagueOpponents,
  enrichRecentWeekOpponents,
  parseEspnScoreboard,
  type NflScheduleEntry,
  type ScoreboardEvent,
} from "@/lib/espn/scoreboard";
import { finiteEspnAppliedTotal } from "@/lib/espn/stats";
import type { EspnPlayerStatBlock, EspnRawPlayer } from "@/lib/espn/types";
import { defaultEspnSeason } from "@/lib/season";
import { scoringFromEspnSettings } from "@/lib/league/scoring";
import { secureFetch } from "@/lib/http/secure-fetch";
import {
  ESPN_SCOREBOARD_TIMEOUT_MS,
  ESPN_TIMEOUT_MS,
} from "@/lib/espn/timeouts";

const ESPN_BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl";

const SLOT_MAP: Record<number, PlayerPosition | "FLEX" | "BN" | "IR"> = {
  0: "QB",
  2: "RB",
  4: "WR",
  6: "TE",
  16: "D/ST",
  17: "K",
  20: "BN",
  21: "IR",
  23: "FLEX",
};

const POS_MAP: Record<number, PlayerPosition> = {
  1: "QB",
  2: "RB",
  3: "WR",
  4: "TE",
  5: "K",
  16: "D/ST",
};

export interface EspnCredentials {
  leagueId: string;
  season: number;
  swid?: string;
  espnS2?: string;
  /** ESPN team id for the logged-in manager, if known */
  teamId?: number;
}

export class EspnApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "EspnApiError";
    this.status = status;
  }
}

function cookieHeader(swid?: string, espnS2?: string): string | undefined {
  const parts: string[] = [];
  if (swid) parts.push(`SWID=${swid}`);
  if (espnS2) parts.push(`espn_s2=${espnS2}`);
  return parts.length ? parts.join("; ") : undefined;
}

export type EspnFetchOptions = {
  /**
   * When true (explicit Sync league), skip Next's Data Cache so we always hit
   * ESPN and rewrite lastSyncedAt. Background/live polls may keep revalidate.
   */
  bypassCache?: boolean;
  /**
   * Prior free-agent list from the cached league payload. Used only when the
   * kona_player_info refresh fails so Sync does not silently write [].
   */
  fallbackFreeAgents?: FantasyPlayer[];
};

/** Surfaced on LeagueData.syncWarnings when FA refresh fails (issue #109). */
export const FREE_AGENT_REFRESH_WARNING =
  "Could not refresh free agents from ESPN. Showing the last saved waiver pool.";

/**
 * Choose free agents after a failed kona_player_info refresh.
 * Prefer the previously cached list over writing an empty pool.
 */
export function freeAgentsAfterRefreshFailure(
  previous: FantasyPlayer[] | undefined,
): FantasyPlayer[] {
  return previous ?? [];
}

async function espnFetch(
  path: string,
  creds: EspnCredentials,
  params: Record<string, string | string[]> = {},
  headers: Record<string, string> = {},
  options: EspnFetchOptions = {},
): Promise<unknown> {
  const url = new URL(`${ESPN_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(key, v);
    } else {
      url.searchParams.set(key, value);
    }
  }

  const cookie = cookieHeader(creds.swid, creds.espnS2);
  // Bounded time + one retry on network errors / 5xx (GET is idempotent).
  const res = await secureFetch(url.toString(), {
    headers: {
      Accept: "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    timeoutMs: ESPN_TIMEOUT_MS,
    retries: 1,
    ...(options.bypassCache
      ? { cache: "no-store" as const }
      : { next: { revalidate: 60 } }),
  }).catch((err: unknown) => {
    const timedOut = err instanceof Error && err.name === "AbortError";
    throw new EspnApiError(
      timedOut
        ? "ESPN did not respond in time. Try Sync again in a minute."
        : "Could not reach ESPN. Try Sync again in a minute.",
      504,
    );
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) {
      throw new EspnApiError(
        "ESPN rejected the request — private leagues need valid SWID + espn_s2 cookies.",
        res.status,
      );
    }
    throw new EspnApiError(
      `ESPN API error ${res.status}: ${body.slice(0, 200) || res.statusText}`,
      res.status,
    );
  }

  return res.json();
}

function injuryFromPlayer(player: Record<string, unknown>): InjuryStatus {
  const injury = player.injuryStatus as string | undefined;
  if (!injury) return "ACTIVE";
  const upper = injury.toUpperCase();
  if (upper.includes("QUESTIONABLE")) return "QUESTIONABLE";
  if (upper.includes("DOUBTFUL")) return "DOUBTFUL";
  if (upper.includes("OUT")) return "OUT";
  if (upper.includes("INJURY") || upper === "IR") return "IR";
  if (upper === "PUP" || upper.includes("PHYSICALLY UNABLE")) return "PUP";
  if (upper.includes("SUSPENSION")) return "SUSPENSION";
  return "ACTIVE";
}

/** NFL abbrev from a weekly ESPN stats row's proTeamId (0 / missing → undefined). */
function nflTeamFromWeekStat(stat: EspnPlayerStatBlock): string | undefined {
  const weekProTeamId = Number(stat.proTeamId ?? 0);
  if (!weekProTeamId) return undefined;
  const abbrev = nflTeamFromEspn(weekProTeamId);
  return abbrev === "FA" ? undefined : abbrev;
}

/** Map an ESPN roster / player-pool entry. Exported for regression tests. */
export function mapPlayer(
  entry: Record<string, unknown>,
  scoringPeriodId: number,
): FantasyPlayer {
  const playerPoolEntry = (entry.playerPoolEntry ?? entry) as Record<string, unknown>;
  const player = (playerPoolEntry.player ?? playerPoolEntry) as EspnRawPlayer;
  const stats: EspnPlayerStatBlock[] = player.stats ?? [];
  const projected = stats.find(
    (s) =>
      s.scoringPeriodId === scoringPeriodId &&
      s.statSourceId === 1 &&
      s.statSplitTypeId === 1,
  );
  const actual = stats.find(
    (s) =>
      s.scoringPeriodId === scoringPeriodId &&
      s.statSourceId === 0 &&
      s.statSplitTypeId === 1,
  );

  const defaultPositionId = Number(player.defaultPositionId ?? 0);
  const position = POS_MAP[defaultPositionId] ?? "WR";
  const lineupSlotId = Number(entry.lineupSlotId ?? 20);
  const slot = SLOT_MAP[lineupSlotId] ?? "BN";
  const ownership = player.ownership ?? {};
  const proTeamId = Number(player.proTeamId ?? 0);
  // Prefer an abbreviation ESPN already returned; fall back to the proTeamId table.
  const preferredAbbrev =
    (typeof player.proTeamAbbreviation === "string"
      ? player.proTeamAbbreviation
      : undefined) ??
    (typeof player.proTeamAbbrev === "string" ? player.proTeamAbbrev : undefined) ??
    (typeof player.proTeam?.abbrev === "string" ? player.proTeam.abbrev : undefined);

  const recentWeeks = (() => {
    const byWeek = new Map<number, WeeklyScore>();

    for (const s of stats) {
      const week = Number(s.scoringPeriodId);
      if (!week || week <= 0 || week >= scoringPeriodId) continue;
      if (Number(s.statSplitTypeId) !== 1) continue;
      const total = finiteEspnAppliedTotal(s.appliedTotal);
      if (total == null) continue;

      const existing = byWeek.get(week) ?? { week, points: null };
      const weekTeam = nflTeamFromWeekStat(s);
      if (Number(s.statSourceId) === 0) {
        existing.points = total;
        // Actual week's proTeamId is the club the player played for that week.
        if (weekTeam) existing.nflTeam = weekTeam;
      } else if (Number(s.statSourceId) === 1) {
        existing.projectedPoints = total;
        // Projection only fills historical team when actual hasn't set it.
        if (weekTeam && !existing.nflTeam) existing.nflTeam = weekTeam;
      }
      byWeek.set(week, existing);
    }

    return [...byWeek.values()]
      .filter((w) => w.points != null || w.projectedPoints != null)
      // Every completed week: season averages are built from this list (#157).
      .sort((a, b) => b.week - a.week);
  })();

  return {
    id: `espn-${player.id ?? playerPoolEntry.id}`,
    espnId: Number(player.id ?? 0),
    name: String(player.fullName ?? "Unknown"),
    position,
    nflTeam: nflTeamFromEspn(proTeamId, preferredAbbrev),
    injuryStatus: injuryFromPlayer(player as Record<string, unknown>),
    // Missing ESPN stat blocks → null (unknown). Real published 0.0 stays 0.
    projectedPoints: finiteEspnAppliedTotal(projected?.appliedTotal),
    actualPoints: finiteEspnAppliedTotal(actual?.appliedTotal),
    percentOwned: Number(ownership.percentOwned ?? 0),
    percentStarted: Number(ownership.percentStarted ?? 0),
    slot,
    isStarter: slot !== "BN" && slot !== "IR",
    recentWeeks: recentWeeks.length ? recentWeeks : undefined,
  };
}

function mapTeam(
  team: Record<string, unknown>,
  scoringPeriodId: number,
  userTeamId?: number,
): FantasyTeam {
  const record = (team.record as { overall?: Record<string, number> } | undefined)?.overall ?? {};
  const roster = (team.roster as { entries?: Record<string, unknown>[] } | undefined)?.entries ?? [];
  const id = Number(team.id);

  return {
    id,
    name: String(team.name ?? `Team ${id}`),
    abbrev: String(team.abbrev ?? "TM"),
    ownerName: String(
      (team.owners as string[] | undefined)?.[0] ??
        (team.primaryOwner as string | undefined) ??
        "Manager",
    ),
    wins: Number(record.wins ?? 0),
    losses: Number(record.losses ?? 0),
    ties: Number(record.ties ?? 0),
    pointsFor: Number(record.pointsFor ?? team.points ?? 0),
    pointsAgainst: Number(record.pointsAgainst ?? 0),
    standing: Number(team.playoffSeed ?? team.rankCalculatedFinal ?? id),
    roster: roster.map((e) => mapPlayer(e, scoringPeriodId)),
    isCurrentUser: userTeamId != null ? id === userTeamId : false,
  };
}

export async function fetchEspnLeague(
  creds: EspnCredentials,
  options: EspnFetchOptions = {},
): Promise<LeagueData> {
  const path = `/seasons/${creds.season}/segments/0/leagues/${creds.leagueId}`;

  const raw = (await espnFetch(
    path,
    creds,
    {
      view: ["mTeam", "mRoster", "mMatchup", "mSettings", "mStandings"],
    },
    {},
    options,
  )) as Record<string, unknown>;

  const status = (raw.status as Record<string, number> | undefined) ?? {};
  const settings =
    (raw.settings as
      | ({ name?: string } & Parameters<typeof scoringFromEspnSettings>[0])
      | undefined) ?? {};
  const scoringPeriodId = Number(status.latestScoringPeriod ?? status.currentMatchupPeriod ?? 1);
  const teamsRaw = (raw.teams as Record<string, unknown>[]) ?? [];
  const schedule = (raw.schedule as Record<string, unknown>[]) ?? [];

  const teams = teamsRaw
    .map((t) => mapTeam(t, scoringPeriodId, creds.teamId))
    .sort((a, b) => a.standing - b.standing || b.pointsFor - a.pointsFor);

  const matchups: Matchup[] = schedule
    .filter((m) => Number(m.matchupPeriodId) === scoringPeriodId)
    .map((m, idx) => {
      const home = (m.home as Record<string, unknown>) ?? {};
      const away = (m.away as Record<string, unknown>) ?? {};
      return {
        id: Number(m.id ?? idx),
        week: scoringPeriodId,
        homeTeamId: Number(home.teamId ?? 0),
        awayTeamId: Number(away.teamId ?? 0),
        homeScore: Number(home.totalPointsLive ?? home.totalPoints ?? 0),
        awayScore: Number(away.totalPointsLive ?? away.totalPoints ?? 0),
        homeProjected: Number(home.totalProjectedPointsLive ?? home.totalProjectedPoints ?? 0),
        awayProjected: Number(away.totalProjectedPointsLive ?? away.totalProjectedPoints ?? 0),
        isLive: Boolean(m.isLiveOrRecent ?? false) || Number(status.currentMatchupPeriod) === scoringPeriodId,
      };
    });

  let freeAgents: FantasyPlayer[] = [];
  const syncWarnings: string[] = [];
  try {
    freeAgents = await fetchEspnFreeAgents(
      creds,
      scoringPeriodId,
      50,
      options,
    );
  } catch (err) {
    // Do not wipe the waiver pool on auth/rate-limit/upstream failures (#109).
    console.error("[espn] free agent fetch failed", err);
    freeAgents = freeAgentsAfterRefreshFailure(options.fallbackFreeAgents);
    syncWarnings.push(FREE_AGENT_REFRESH_WARNING);
  }

  const league: LeagueData = {
    leagueId: String(creds.leagueId),
    season: creds.season,
    name: String(settings.name ?? `League ${creds.leagueId}`),
    currentWeek: scoringPeriodId,
    scoringPeriodId,
    isDemo: false,
    teams,
    matchups,
    freeAgents,
    lastSyncedAt: new Date().toISOString(),
    userTeamId: creds.teamId,
    platform: "espn",
    ...(scoringFromEspnSettings(settings) ?? {}),
    ...(syncWarnings.length > 0 ? { syncWarnings } : {}),
  };

  return enrichLeagueWithScoreboard(league);
}

/**
 * Stamp opponents from ESPN's public NFL scoreboard onto any LeagueData
 * (ESPN or Sleeper): this week's home/away/BYE label, plus real opponents on
 * completed-week scores (for defense comps). Never fabricates matchups.
 */
export async function enrichLeagueWithScoreboard(
  input: LeagueData,
): Promise<LeagueData> {
  let league = input;
  // Bake opponent / venue from the public NFL scoreboard so My Team, Insights,
  // and player detail all see the same home/away (or BYE) label — not TBD.
  try {
    const board = (await fetchEspnScoreboard(
      league.scoringPeriodId,
      league.season,
    )) as { events?: ScoreboardEvent[] };
    league = enrichLeagueOpponents(league, parseEspnScoreboard(board));
  } catch (err) {
    console.error("[espn] scoreboard opponent enrichment failed", err);
  }

  // Attach real opponents onto completed-week PPR scores (for defense comps).
  // Uses the same public scoreboard — no keys, no fabricated matchups.
  try {
    return await enrichLeagueWithCompletedWeekOpponents(league);
  } catch (err) {
    console.error("[espn] completed-week opponent enrichment failed", err);
    return league;
  }
}

/**
 * For every completed week present on roster/FA recentWeeks, fetch ESPN's
 * public scoreboard and stamp real opponent labels. Filters out current/future weeks.
 */
export async function enrichLeagueWithCompletedWeekOpponents(
  league: LeagueData,
): Promise<LeagueData> {
  const currentWeek = league.scoringPeriodId || league.currentWeek;
  const weeksNeeded = new Set<number>();
  for (const team of league.teams) {
    for (const p of team.roster) {
      for (const w of p.recentWeeks ?? []) {
        if (w.week >= 1 && w.week < currentWeek && !w.opponent) {
          weeksNeeded.add(w.week);
        }
      }
    }
  }
  for (const p of league.freeAgents) {
    for (const w of p.recentWeeks ?? []) {
      if (w.week >= 1 && w.week < currentWeek && !w.opponent) {
        weeksNeeded.add(w.week);
      }
    }
  }

  // Always drop incomplete weeks even when every row already has an opponent.
  if (weeksNeeded.size === 0) {
    return enrichRecentWeekOpponents(league, new Map());
  }

  const weekSchedules = new Map<number, Map<string, NflScheduleEntry>>();
  await Promise.all(
    [...weeksNeeded].map(async (week) => {
      try {
        const board = (await fetchEspnScoreboard(week, league.season)) as {
          events?: ScoreboardEvent[];
        };
        const parsed = parseEspnScoreboard(board);
        if (parsed.eventCount > 0) {
          weekSchedules.set(week, parsed.byTeam);
        }
      } catch (err) {
        console.error(`[espn] scoreboard week ${week} failed`, err);
      }
    }),
  );

  return enrichRecentWeekOpponents(league, weekSchedules);
}

export async function fetchEspnFreeAgents(
  creds: EspnCredentials,
  scoringPeriodId: number,
  limit = 50,
  options: EspnFetchOptions = {},
): Promise<FantasyPlayer[]> {
  const path = `/seasons/${creds.season}/segments/0/leagues/${creds.leagueId}`;
  const filter = {
    players: {
      filterStatus: { value: ["FREEAGENT", "WAIVERS"] },
      filterSlotIds: { value: [0, 2, 4, 6, 16, 17] },
      limit,
      sortPercOwned: { sortPriority: 1, sortAsc: false },
    },
  };

  const raw = (await espnFetch(
    path,
    creds,
    { view: "kona_player_info", scoringPeriodId: String(scoringPeriodId) },
    { "x-fantasy-filter": JSON.stringify(filter) },
    options,
  )) as { players?: Record<string, unknown>[] };

  return (raw.players ?? []).map((entry) => mapPlayer(entry, scoringPeriodId));
}

/**
 * Public NFL scoreboard from ESPN site API (no key required).
 * Used for live game status refresh on the dashboard / team pages.
 */
export async function fetchEspnScoreboard(week?: number, season?: number): Promise<unknown> {
  const year = season ?? defaultEspnSeason();
  const url = new URL("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard");
  url.searchParams.set("seasontype", "2");
  // ESPN treats bare `dates=<year>` as a calendar dump and often returns week 18
  // with every game final. Only pin the season year when a specific week is requested;
  // otherwise omit `dates` so the live current week is returned.
  if (week) {
    url.searchParams.set("dates", String(year));
    url.searchParams.set("week", String(week));
  }

  const res = await secureFetch(url.toString(), {
    headers: { Accept: "application/json" },
    next: { revalidate: 30 },
    timeoutMs: ESPN_SCOREBOARD_TIMEOUT_MS,
    retries: 1,
  });
  if (!res.ok) {
    throw new EspnApiError(`Scoreboard error ${res.status}`, res.status);
  }
  return res.json();
}
