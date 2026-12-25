/**
 * Shared Trade Analyzer / Who to Start display helpers — Insights parity.
 *
 * Full name + team, nflverse week PPR strips, labeled Sleeper proj,
 * DVP matchup with @/vs + fantasy impact, injury tags. No Opp/TGT%/szn jargon.
 */

import {
  buildDefenseVsPositionMap,
  dvpForPlayer,
  type DvpChip,
} from "@/lib/insights/defense-vs-position";
import {
  fetchSleeperProjections,
  sleeperProjForPlayer,
  type SleeperProjectionMap,
} from "@/lib/sleeper/projections";
import { fetchNflWeekSnapshot } from "@/lib/players/week";
import { memoTtl } from "@/lib/cache/memo";
import {
  DEFAULT_SCORING,
  FORMAT_LABEL,
  type LeagueScoring,
} from "@/lib/league/scoring";
import { formatPlayerLabel } from "@/lib/insights/player-label";
import { formatStatusCode, injuryStatusPhrase } from "@/lib/utils";
import type {
  FantasyPlayer,
  InjuryStatus,
  PlayerPosition,
} from "@/lib/types";
import type { WeekPointCell } from "@/lib/insights/roster-signals";
import type { TeammateInjuryImpact } from "@/lib/insights/teammate-injury";

export type ToolDisplayMeta = {
  season: number;
  currentWeek: number;
  statsThroughWeek: number;
  weekAxis: number[];
  /** "DEF|POS" → DvpChip (JSON-safe). */
  dvpByKey: Record<string, DvpChip>;
  /** espnId string → Sleeper proj in the league's scoring (null omitted). */
  sleeperByEspnId: Record<string, number>;
  /**
   * Scoring the projections / verdict copy use, e.g. "Half PPR". Absent on
   * snapshots stored before scoring support → Full PPR.
   */
  scoringLabel?: string;
  sleeperEmpty: boolean;
  /** When the projections were read from Sleeper (absent on old snapshots). */
  projectionsFetchedAt?: string;
  maxPts: number;
};

export type ToolPlayerCard = {
  player: FantasyPlayer;
  label: string;
  weeks: WeekPointCell[];
  matchup: DvpChip | null;
  sleeperProj: number | null;
  /** e.g. "Projected 15.3 this week" */
  sleeperLine: string;
  /** Last 3 vs season form with fantasy impact. */
  formLine: string | null;
  injuryTag: string | null;
  injuryNote: string | null;
  byeThisWeek: boolean;
};

function mean(vals: number[]): number | null {
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/** Build week cells from player.recentWeeks (nflverse full PPR) + Sleeper proj. */
export function weekCellsFromPlayer(options: {
  player: FantasyPlayer;
  currentWeek: number;
  statsThroughWeek: number;
  sleeperProj: number | null;
}): WeekPointCell[] {
  const { player, currentWeek, statsThroughWeek, sleeperProj } = options;
  const byWeek = new Map<number, { pts: number | null; opp?: string }>();

  for (const w of player.recentWeeks ?? []) {
    if (w.week < 1 || w.week > statsThroughWeek) continue;
    const pts =
      typeof w.points === "number" && Number.isFinite(w.points)
        ? Math.round(w.points * 10) / 10
        : null;
    byWeek.set(w.week, {
      pts,
      opp: w.opponent ?? undefined,
    });
  }

  const cells: WeekPointCell[] = [];
  for (let week = 1; week <= currentWeek; week++) {
    if (week > statsThroughWeek) {
      const bye = (player.opponent ?? "").toUpperCase() === "BYE";
      cells.push(
        bye
          ? { week, kind: "bye", value: null }
          : { week, kind: "proj", value: sleeperProj },
      );
      continue;
    }
    const known = byWeek.get(week);
    const opp = (known?.opp ?? "").toUpperCase();
    if (opp === "BYE") {
      cells.push({ week, kind: "bye", value: null });
      continue;
    }
    if (known && known.pts != null) {
      cells.push({ week, kind: "played", value: known.pts });
      continue;
    }
    // Missing completed week → empty (—), never fake 0
    cells.push({ week, kind: "empty", value: null });
  }
  return cells;
}

export function formImpactLine(player: FantasyPlayer): string | null {
  const weeks = [...(player.recentWeeks ?? [])]
    .filter((w) => typeof w.points === "number" && Number.isFinite(w.points))
    .sort((a, b) => b.week - a.week);
  if (weeks.length < 2) return null;
  const last3 = weeks
    .slice(0, 3)
    .map((w) => w.points)
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  const season = weeks
    .map((w) => w.points)
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  const avg3 = mean(last3);
  const seasonAvg = mean(season);
  if (avg3 == null || seasonAvg == null || seasonAvg === 0) return null;
  const pct = (avg3 - seasonAvg) / Math.abs(seasonAvg);
  const dir =
    pct >= 0.15
      ? "trending up"
      : pct <= -0.15
        ? "trending down"
        : "holding steady";
  return `Last 3 games avg ${avg3.toFixed(1)} vs season ${seasonAvg.toFixed(1)}: ${dir}`;
}

export function injuryTagFor(status: InjuryStatus): string | null {
  const code = formatStatusCode(status);
  if (code === "ACTIVE" || code === "UNKNOWN") return null;
  if (code === "QUESTIONABLE") return "Q";
  if (code === "DOUBTFUL") return "D";
  if (code === "OUT") return "O";
  if (code === "IR") return "IR";
  if (code === "PUP") return "PUP";
  if (code === "SUSPENSION") return "SUS";
  return code;
}

export function injuryNoteFor(player: FantasyPlayer): string | null {
  if (player.injuryStatus === "ACTIVE") return null;
  const who = formatPlayerLabel(player.name, player.nflTeam);
  const phrase = injuryStatusPhrase(player.injuryStatus, "listed");
  return `${who} is ${phrase} (from roster sync — Gridiron IQ does not invent injury details).`;
}

export function sleeperProjLine(proj: number | null): string {
  if (proj == null || !Number.isFinite(proj)) {
    return "No projection this week";
  }
  return `Projected ${proj.toFixed(1)} this week`;
}

/** Null when no Sleeper projection is available (UI should show —, not 0.0). */
export function preferredProjOrNull(
  player: FantasyPlayer,
  meta?: ToolDisplayMeta | null,
): number | null {
  if (meta?.sleeperByEspnId) {
    const fromSleeper = meta.sleeperByEspnId[String(player.espnId)];
    if (fromSleeper != null && Number.isFinite(fromSleeper)) return fromSleeper;
    // Meta loaded and this player has no Sleeper row → missing
    return null;
  }
  if (
    typeof player.projectedPoints === "number" &&
    Number.isFinite(player.projectedPoints) &&
    player.projectedPoints > 0
  ) {
    return player.projectedPoints;
  }
  return null;
}

/** True when recentWeeks has at least one finite scored week. */
export function hasRecentWeekStats(player: FantasyPlayer): boolean {
  return (player.recentWeeks ?? []).some(
    (w) => typeof w.points === "number" && Number.isFinite(w.points),
  );
}

/**
 * Trade-value chips need a real projection and/or 2026 week stats.
 * Without either, UI must show — (never a fabricated 0.0).
 */
export function hasTradeValueInputs(
  player: FantasyPlayer,
  meta?: ToolDisplayMeta | null,
): boolean {
  if (player.reserveLeftSquad) return false;
  return preferredProjOrNull(player, meta) != null || hasRecentWeekStats(player);
}

/** Why trade value / projection is blank — owner-facing. */
export function missingValueReason(
  player: FantasyPlayer,
  meta?: ToolDisplayMeta | null,
): string | null {
  if (player.reserveLeftSquad) return "Not playing";
  if (hasTradeValueInputs(player, meta)) return null;
  return "No projection yet";
}

/** Owner-facing projection caption (never "Projected —" / fake 0). */
export function projectionCaption(
  player: FantasyPlayer,
  meta?: ToolDisplayMeta | null,
): string {
  if (player.reserveLeftSquad) {
    return "Reserve/Left Squad — not playing";
  }
  return sleeperProjLine(preferredProjOrNull(player, meta));
}

export function dvpMapToRecord(
  map: Map<string, DvpChip>,
): Record<string, DvpChip> {
  const out: Record<string, DvpChip> = {};
  for (const [k, v] of map) out[k] = v;
  return out;
}

export function dvpMapFromRecord(
  record: Record<string, DvpChip> | undefined,
): Map<string, DvpChip> {
  const map = new Map<string, DvpChip>();
  if (!record) return map;
  for (const [k, v] of Object.entries(record)) map.set(k, v);
  return map;
}

/**
 * Load DVP + Sleeper meta shared by Trade / Who to Start (server).
 * Week strips still come from each player's recentWeeks (nflverse full PPR).
 */
/** How long per-instance tool inputs (DVP map, Sleeper projections) live. */
const TOOL_INPUT_TTL_MS = 10 * 60 * 1000;

export async function loadToolDisplayMeta(options: {
  season: number;
  players: FantasyPlayer[];
  /** League scoring; default Full PPR, 1QB (the NFL-pool board). */
  scoring?: LeagueScoring;
}): Promise<ToolDisplayMeta> {
  const scoring = options.scoring ?? DEFAULT_SCORING;
  const weekSnap = await fetchNflWeekSnapshot(options.season).catch(() => null);
  const currentWeek =
    weekSnap?.currentWeek ??
    Math.max(
      1,
      ...options.players.flatMap((p) =>
        (p.recentWeeks ?? []).map((w) => w.week),
      ),
      1,
    );
  const statsThroughWeek =
    weekSnap?.latestCompletedWeek ?? Math.max(0, currentWeek - 1);

  // Both inputs are the same for every request in a given week: cache them
  // per instance instead of re-reading Neon / re-downloading Sleeper.
  const throughWeek = Math.max(statsThroughWeek, 0);
  const [dvpMap, sleeper] = await Promise.all([
    memoTtl(`dvp:${options.season}:${throughWeek}:4`, TOOL_INPUT_TTL_MS, () =>
      buildDefenseVsPositionMap({
        season: options.season,
        throughWeek,
        lookback: 4,
      }),
    ),
    memoTtl(
      `sleeper-proj:${options.season}:${currentWeek}:${scoring.format}`,
      TOOL_INPUT_TTL_MS,
      async () => {
        const map = await fetchSleeperProjections({
          season: options.season,
          week: currentWeek,
          format: scoring.format,
        });
        // An empty feed is usually an upstream blip — don't pin it for 10 min.
        if (map.emptyFeed) throw new Error("sleeper projections empty");
        return map;
      },
    ).catch(
      (): SleeperProjectionMap => ({
        byEspnId: new Map(),
        byNameTeam: new Map(),
        season: options.season,
        week: currentWeek,
        fetchedAt: new Date().toISOString(),
        emptyFeed: true,
      }),
    ),
  ]);

  const sleeperByEspnId: Record<string, number> = {};
  let maxPts = 1;
  for (const p of options.players) {
    const proj = sleeperProjForPlayer(sleeper, p);
    if (proj != null && Number.isFinite(proj)) {
      sleeperByEspnId[String(p.espnId)] = proj;
      maxPts = Math.max(maxPts, proj);
    }
    for (const w of p.recentWeeks ?? []) {
      if (typeof w.points === "number" && Number.isFinite(w.points)) {
        maxPts = Math.max(maxPts, w.points);
      }
    }
  }

  return {
    season: options.season,
    currentWeek,
    statsThroughWeek: Math.max(statsThroughWeek, 0),
    weekAxis: Array.from({ length: currentWeek }, (_, i) => i + 1),
    dvpByKey: dvpMapToRecord(dvpMap),
    sleeperByEspnId,
    scoringLabel: FORMAT_LABEL[scoring.format],
    sleeperEmpty: sleeper.emptyFeed,
    projectionsFetchedAt: sleeper.fetchedAt,
    maxPts: Math.round(maxPts * 10) / 10,
  };
}

export function buildToolPlayerCard(
  player: FantasyPlayer,
  meta: ToolDisplayMeta | null | undefined,
  teammateImpacts: TeammateInjuryImpact[] = [],
): ToolPlayerCard {
  const dvpMap = dvpMapFromRecord(meta?.dvpByKey);
  const currentWeek = meta?.currentWeek ?? 1;
  const statsThroughWeek = meta?.statsThroughWeek ?? 0;
  // Sleeper only — never fall back to ESPN/pool 0 as a labeled projection.
  const fromMeta = meta?.sleeperByEspnId?.[String(player.espnId)];
  const sleeperProj =
    fromMeta != null && Number.isFinite(fromMeta) ? fromMeta : null;
  const hasSleeper = sleeperProj != null && !meta?.sleeperEmpty;

  const matchup = dvpForPlayer(dvpMap, player.opponent, player.position);
  const byeThisWeek = (player.opponent ?? "").toUpperCase() === "BYE";
  const weeks = weekCellsFromPlayer({
    player,
    currentWeek,
    statsThroughWeek,
    sleeperProj: hasSleeper ? sleeperProj : null,
  });

  // Suppress unused warning — teammate chips rendered by callers
  void teammateImpacts;

  const sleeperLine = hasSleeper
    ? sleeperProjLine(sleeperProj)
    : "No projection this week";

  return {
    player,
    label: formatPlayerLabel(player.name, player.nflTeam),
    weeks,
    matchup,
    sleeperProj: hasSleeper ? sleeperProj : null,
    sleeperLine,
    formLine: formImpactLine(player),
    injuryTag: injuryTagFor(player.injuryStatus),
    injuryNote: injuryNoteFor(player),
    byeThisWeek,
  };
}

/**
 * Preferred projection for verdict math: Sleeper full-PPR only.
 * Never falls back to ESPN 0 — missing → 0 for ranking (UI shows —).
 * Pool builders should already overlay Sleeper onto player.projectedPoints.
 */
export function preferredProj(
  player: FantasyPlayer,
  meta?: ToolDisplayMeta | null,
): number {
  const fromSleeper = meta?.sleeperByEspnId?.[String(player.espnId)];
  if (fromSleeper != null && Number.isFinite(fromSleeper)) return fromSleeper;
  // Pool may already carry Sleeper onto projectedPoints (never ESPN after overlay).
  if (
    meta == null &&
    typeof player.projectedPoints === "number" &&
    Number.isFinite(player.projectedPoints) &&
    player.projectedPoints > 0
  ) {
    return player.projectedPoints;
  }
  return 0;
}

export function positionPlural(position: PlayerPosition): string {
  if (position === "RB") return "RBs";
  if (position === "WR") return "WRs";
  if (position === "TE") return "TEs";
  if (position === "QB") return "QBs";
  return position;
}
