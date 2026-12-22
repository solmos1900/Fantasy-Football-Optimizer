/**
 * Shared trade chip math and roster-need helpers.
 * Used by Insights auto-suggestions and the interactive Trade Analyzer.
 *
 * Trade value = season fantasy points per game from played weeks (not this
 * week's projection), in whatever scoring those weeks were scored in (league
 * scoring when connected, nflverse full PPR for the NFL pool). Bye / missing
 * projection never zeroes a player out.
 *
 * Scarcity: TE/RB1 > WR1 > QB. In 1QB leagues QBs are discounted (×0.45) and
 * a naked QB-for-skill 1:1 is a hard reject; in superflex leagues QBs are
 * full-value assets (×1.0), two QB starters are needed, and that rule is off.
 * Every `scoring` parameter is optional and defaults to Full PPR, 1QB.
 */

import type {
  FantasyPlayer,
  FantasyTeam,
  PlayerPosition,
  PlayerTrendView,
} from "@/lib/types";
import {
  normalizeTrendLabel,
  trendLabelCopy,
} from "@/lib/insights/trend-labels";
import { formatPlayerLabel } from "@/lib/insights/player-label";
import { knownProjection, pointsOrZero } from "@/lib/utils";
import {
  DEFAULT_SCORING,
  scoringBoardLabel,
  type LeagueScoring,
} from "@/lib/league/scoring";
import { isNonStartStatus } from "@/lib/insights/availability";

export const SKILL_POSITIONS: PlayerPosition[] = ["RB", "WR", "TE"];
/** @deprecated Prefer SKILL_POSITIONS — kept as alias for call-site clarity. */
export const SKILL = SKILL_POSITIONS;

export const STARTER_NEED: Partial<Record<PlayerPosition, number>> = {
  QB: 1,
  RB: 2,
  WR: 2,
  TE: 1,
};

/** Starters a team needs at `pos` (superflex leagues start two QBs). */
export function starterNeed(
  pos: PlayerPosition,
  scoring: LeagueScoring = DEFAULT_SCORING,
): number {
  if (pos === "QB" && scoring.superflex) return 2;
  return STARTER_NEED[pos] ?? 1;
}

/** QB chip multiplier: discounted in 1QB, full value in superflex. */
export function qbChipMultiplier(scoring: LeagueScoring = DEFAULT_SCORING): number {
  return scoring.superflex ? 1 : 0.45;
}

export type TradeTier = "elite" | "high" | "mid" | "low" | "streamer";

export const TIER_RANK: Record<TradeTier, number> = {
  elite: 5,
  high: 4,
  mid: 3,
  low: 2,
  streamer: 1,
};

/** Chip-value ratio above this is treated as outrageous on our 1QB scale. */
export const OUTRAGEOUS_VALUE_RATIO = 1.55;

export type TrendLookup = Map<number, PlayerTrendView> | undefined;

export function isHealthy(p: FantasyPlayer): boolean {
  return !isNonStartStatus(p.injuryStatus);
}

export function byProjectedDesc(a: FantasyPlayer, b: FantasyPlayer): number {
  return pointsOrZero(b.projectedPoints) - pointsOrZero(a.projectedPoints);
}

export function playersAtPosition(
  team: FantasyTeam,
  pos: PlayerPosition,
): FantasyPlayer[] {
  return team.roster
    .filter((p) => p.position === pos && isHealthy(p))
    .sort(byProjectedDesc);
}

export function depthAtPosition(
  team: FantasyTeam,
  pos: PlayerPosition,
): number {
  return playersAtPosition(team, pos).length;
}

function isOnBye(p: FantasyPlayer): boolean {
  return (p.opponent ?? "").toUpperCase() === "BYE";
}

/** Season fantasy PPG from weeks with a real actual (nulls ignored). */
export function seasonPointsPerGame(p: FantasyPlayer): number | null {
  const scoredWeeks = (p.recentWeeks ?? []).filter(
    (w): w is { week: number; points: number; projectedPoints?: number; opponent?: string } =>
      typeof w.points === "number" && Number.isFinite(w.points),
  );
  if (!scoredWeeks.length) return null;
  return scoredWeeks.reduce((a, w) => a + w.points, 0) / scoredWeeks.length;
}

/**
 * This-week projection usable for trade fallback only.
 * Bye and missing projection are ignored — never treated as 0 value.
 */
export function usableTradeProjection(p: FantasyPlayer): number | null {
  if (isOnBye(p)) return null;
  if (
    typeof p.projectedPoints !== "number" ||
    !Number.isFinite(p.projectedPoints)
  ) {
    return null;
  }
  return p.projectedPoints;
}

/** Basis for tier + scarcity: season PPG, else usable this-week proj. */
export function tradeValueBasis(p: FantasyPlayer): number {
  return seasonPointsPerGame(p) ?? usableTradeProjection(p) ?? 0;
}

export function tierOf(p: FantasyPlayer): TradeTier {
  const pts = tradeValueBasis(p);
  if (p.position === "QB") {
    if (pts >= 22) return "elite";
    if (pts >= 18) return "high";
    if (pts >= 15) return "mid";
    return "streamer";
  }
  if (p.position === "TE") {
    if (pts >= 14) return "elite";
    if (pts >= 10) return "high";
    if (pts >= 7) return "mid";
    return "low";
  }
  if (pts >= 16) return "elite";
  if (pts >= 12) return "high";
  if (pts >= 9) return "mid";
  if (pts >= 6) return "low";
  return "streamer";
}

/**
 * Trade-chip value; full-PPR. Season PPG from played weeks (not this-week blend).
 * Scarcity: elite TE ≈ locked RB1 > volume WR1 > QB (1QB).
 */
function trendFor(
  trends: TrendLookup,
  espnId: number,
): PlayerTrendView | undefined {
  if (!trends || typeof trends.get !== "function") return undefined;
  return trends.get(espnId);
}

export type ChipValueOptions = {
  trends?: TrendLookup;
  /**
   * Teammate injury chip deltas (Opp ↑ / Opp ↓), from buildTeammateInjuryIndex.
   * Transparent: Δ = allocatedShare × SHARE_TO_POINTS (see teammate-injury.ts).
   */
  teammateInjuryDelta?: number;
  /** League scoring (superflex changes QB value). Default Full PPR, 1QB. */
  scoring?: LeagueScoring;
};

function isTrendLookup(v: unknown): v is TrendLookup {
  return (
    !!v &&
    typeof v === "object" &&
    typeof (v as { get?: unknown }).get === "function"
  );
}

export function chipValue(
  p: FantasyPlayer,
  trendsOrOpts?: TrendLookup | ChipValueOptions,
): number {
  const opts: ChipValueOptions = isTrendLookup(trendsOrOpts)
    ? { trends: trendsOrOpts }
    : (trendsOrOpts ?? {});
  const trends = opts.trends;
  const basis = tradeValueBasis(p);
  let blended = basis;
  const trend = trendFor(trends, p.espnId);
  // Injury/role outranks hot/cold — InjuryRisk adj is already large negative
  if (trend) blended += trend.restOfSeasonAdj;
  // Teammate injury volume nudge (rule-based; never an LLM grade)
  if (opts.teammateInjuryDelta) blended += opts.teammateInjuryDelta;
  if (isNonStartStatus(p.injuryStatus)) blended *= 0.15;

  if (p.position === "QB") return blended * qbChipMultiplier(opts.scoring);
  if (p.position === "TE") {
    const elite = basis >= 12 || tierOf(p) === "elite";
    return blended * (elite ? 1.2 : 1.05);
  }
  if (p.position === "RB") {
    const locked =
      basis >= 14 ||
      tierOf(p) === "elite" ||
      tierOf(p) === "high";
    return blended * (locked ? 1.15 : 1.05);
  }
  if (tierOf(p) === "elite" || tierOf(p) === "high") return blended * 1.05;
  return blended;
}

/**
 * Display chip: null when there is no projection and no recent week stats
 * (avoids fake 0.0 trade values for practice-squad / unscored players).
 * Pass `knownProj` when Sleeper meta is available so a real 0 overlay is not
 * confused with a missing projection.
 */
export function chipValueOrNull(
  p: FantasyPlayer,
  trendsOrOpts?: TrendLookup | ChipValueOptions,
  knownProj?: number | null,
): number | null {
  if (p.reserveLeftSquad) return null;
  const hasRecent = (p.recentWeeks ?? []).some(
    (w) => typeof w.points === "number" && Number.isFinite(w.points),
  );
  // Season PPG is enough; bye / missing projection must not force a null chip.
  if (hasRecent) return chipValue(p, trendsOrOpts);
  const hasUsableProj =
    !isOnBye(p) &&
    ((knownProj != null && Number.isFinite(knownProj) && knownProj > 0) ||
      (knownProj === undefined &&
        typeof p.projectedPoints === "number" &&
        Number.isFinite(p.projectedPoints) &&
        p.projectedPoints > 0));
  if (!hasUsableProj) return null;
  return chipValue(p, trendsOrOpts);
}

/**
 * Approved chat / free-trade display value: **season points per game**
 * (same as {@link seasonPointsPerGame}). Insights {@link chipValue} still
 * applies scarcity multipliers on top of season PPG — chat totals do not.
 * Bye weeks: weekly projection is ignored here (season PPG only).
 */
export function seasonPpgTradeValue(p: FantasyPlayer): number | null {
  return seasonPointsPerGame(p);
}

/** Sum of {@link seasonPpgTradeValue} for a package (0 when every player lacks weeks). */
export function sideSeasonPpgTradeValue(players: FantasyPlayer[]): number {
  return players.reduce((sum, p) => {
    const v = seasonPpgTradeValue(p);
    return sum + (v ?? 0);
  }, 0);
}

export function sideValue(
  players: FantasyPlayer[],
  trends?: TrendLookup,
  teammateDeltaByEspnId?: Map<number, number>,
  scoring?: LeagueScoring,
): number {
  return players.reduce((a, p) => {
    const delta = teammateDeltaByEspnId?.get(p.espnId) ?? 0;
    return (
      a +
      chipValue(p, {
        trends,
        teammateInjuryDelta: delta,
        scoring,
      })
    );
  }, 0);
}

export function trendBlurb(
  p: FantasyPlayer,
  trends?: TrendLookup,
): string | null {
  const t = trendFor(trends, p.espnId);
  if (!t) return null;
  const label = normalizeTrendLabel(t.trendLabel);
  if (label === "Thin") return null;
  const delta =
    t.avgDelta != null
      ? ` — about ${t.avgDelta >= 0 ? "+" : ""}${t.avgDelta.toFixed(1)} vs projection lately`
      : "";
  return `${formatPlayerLabel(p.name, p.nflTeam)} is ${trendLabelCopy(label).toLowerCase()}${delta}.`;
}

export function needsPosition(
  team: FantasyTeam,
  pos: PlayerPosition,
  scoring?: LeagueScoring,
): boolean {
  const need = starterNeed(pos, scoring);
  const sorted = playersAtPosition(team, pos);
  if (sorted.length < need) return true;
  const floor = pos === "QB" ? 14 : pos === "TE" ? 7 : 9;
  const nth = sorted[need - 1];
  if (!nth) return true;
  // No projection yet is unknown, not a weak 0.0 starter — don't invent a need.
  const nthProj = knownProjection(nth.projectedPoints);
  return nthProj != null && nthProj < floor;
}

export function hasSurplus(
  team: FantasyTeam,
  pos: PlayerPosition,
  scoring?: LeagueScoring,
): boolean {
  const need = starterNeed(pos, scoring);
  const sorted = playersAtPosition(team, pos);
  if (sorted.length <= need) return false;
  const extra = sorted[need];
  return Boolean(
    extra && pointsOrZero(extra.projectedPoints) >= (pos === "QB" ? 14 : 7),
  );
}

export function surplusAt(
  team: FantasyTeam,
  pos: PlayerPosition,
  scoring?: LeagueScoring,
): FantasyPlayer[] {
  const need = starterNeed(pos, scoring);
  return playersAtPosition(team, pos).slice(need);
}

export function isSkillPosition(pos: PlayerPosition): boolean {
  return SKILL_POSITIONS.includes(pos);
}

/** Hard reject (1QB only): naked QB-for-skill 1:1. Normal in superflex. */
export function isForbiddenOneForOne(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  scoring?: LeagueScoring,
): boolean {
  if (scoring?.superflex) return false;
  if (give.length !== 1 || receive.length !== 1) return false;
  return (give[0].position === "QB") !== (receive[0].position === "QB");
}

/** Chip-value ratio used by fairness / hard-reject (same math as displayed totals). */
export function sideValueRatio(gv: number, rv: number): number {
  return Math.max(gv, rv) / Math.max(0.1, Math.min(gv, rv));
}

/** Higher is fairer. Aligns with outrage cap (~1.55). Prefer when side values are already known. */
export function fairnessFromSideValues(gv: number, rv: number): number {
  return Math.max(0, OUTRAGEOUS_VALUE_RATIO - sideValueRatio(gv, rv));
}

export function isOutrageousFromSideValues(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  gv: number,
  rv: number,
): boolean {
  if (sideValueRatio(gv, rv) > OUTRAGEOUS_VALUE_RATIO) return true;

  if (give.length === 1 && receive.length === 1) {
    const gap = Math.abs(
      TIER_RANK[tierOf(give[0])] - TIER_RANK[tierOf(receive[0])],
    );
    if (gap >= 2) return true;
  }
  return false;
}

export function isOutrageousValue(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  trends?: TrendLookup,
  teammateDeltaByEspnId?: Map<number, number>,
  scoring?: LeagueScoring,
): boolean {
  const gv = sideValue(give, trends, teammateDeltaByEspnId, scoring);
  const rv = sideValue(receive, trends, teammateDeltaByEspnId, scoring);
  return isOutrageousFromSideValues(give, receive, gv, rv);
}

/** Higher is fairer. Aligns with outrage cap (~1.55). */
export function fairnessScore(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  trends?: TrendLookup,
  teammateDeltaByEspnId?: Map<number, number>,
  scoring?: LeagueScoring,
): number {
  return fairnessFromSideValues(
    sideValue(give, trends, teammateDeltaByEspnId, scoring),
    sideValue(receive, trends, teammateDeltaByEspnId, scoring),
  );
}

export function trendFitBonus(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  trends?: TrendLookup,
): number {
  if (!trends?.size || typeof trends.get !== "function") return 0;
  let bonus = 0;
  for (const p of receive) {
    const t = trendFor(trends, p.espnId);
    if (!t) continue;
    const label = normalizeTrendLabel(t.trendLabel);
    if (label === "InjuryRisk") bonus -= 0.5;
    if (label === "Fading" || label === "BoomBust") bonus += 0.3;
    if (label === "Rising") bonus += 0.15;
  }
  for (const p of give) {
    const t = trendFor(trends, p.espnId);
    if (!t) continue;
    const label = normalizeTrendLabel(t.trendLabel);
    if (label === "Rising") bonus += 0.2;
    if (label === "Fading") bonus -= 0.15;
    if (label === "InjuryRisk") bonus += 0.1;
  }
  return bonus;
}

export function needFitScore(
  you: FantasyTeam,
  them: FantasyTeam,
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  scoring?: LeagueScoring,
): number {
  let score = 0;
  for (const p of receive) {
    if (needsPosition(you, p.position, scoring)) score += 1.2;
    else if (isSkillPosition(p.position)) score += 0.25;
  }
  for (const p of give) {
    if (needsPosition(them, p.position, scoring)) score += 1.2;
    else if (isSkillPosition(p.position)) score += 0.25;
    if (
      needsPosition(you, p.position, scoring) &&
      !hasSurplus(you, p.position, scoring)
    ) {
      score -= 1.5;
    }
  }
  return score;
}

export function samePosBonus(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
): number {
  if (
    give.length === 1 &&
    receive.length === 1 &&
    give[0].position === receive[0].position
  ) {
    return 0.85;
  }
  return 0;
}

export function acceptanceReason(
  you: FantasyTeam,
  them: FantasyTeam,
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  trends?: TrendLookup,
  teammateDeltaByEspnId?: Map<number, number>,
  sideValues?: { give: number; receive: number },
  scoring: LeagueScoring = DEFAULT_SCORING,
): string {
  const parts: string[] = [];

  if (
    give.length === 1 &&
    receive.length === 1 &&
    give[0].position === receive[0].position
  ) {
    parts.push(
      `Same-position ${give[0].position} swap (${tierOf(give[0])} ↔ ${tierOf(receive[0])}) — the deal shape leagues actually accept.`,
    );
  } else if (
    give.every((p) => isSkillPosition(p.position)) &&
    receive.every((p) => isSkillPosition(p.position))
  ) {
    parts.push(
      `Skill-for-skill (no naked QB) matching surplus on one side to need on the other.`,
    );
  } else if (scoring.superflex) {
    parts.push(
      `QB-for-skill value trade — normal in superflex, where QBs are premium assets.`,
    );
  } else {
    parts.push(
      `QB only appears as a package sweetener beside skill value — never 1:1 for a WR/RB/TE.`,
    );
  }

  const gv =
    sideValues?.give ??
    sideValue(give, trends, teammateDeltaByEspnId, scoring);
  const rv =
    sideValues?.receive ??
    sideValue(receive, trends, teammateDeltaByEspnId, scoring);
  parts.push(
    scoring.superflex
      ? `Chip values close on a ${scoringBoardLabel(scoring)} scale with QBs at full value (${gv.toFixed(1)} vs ${rv.toFixed(1)}).`
      : `Chip values close on a ${scoringBoardLabel(scoring)} scale with QBs discounted (${gv.toFixed(1)} vs ${rv.toFixed(1)}).`,
  );

  const theirNeed = give.filter((p) => needsPosition(them, p.position, scoring));
  const yourNeed = receive.filter((p) => needsPosition(you, p.position, scoring));
  if (theirNeed.length) {
    parts.push(
      `${them.name} has a ${[...new Set(theirNeed.map((p) => p.position))].join("/")} hole this fills.`,
    );
  }
  if (yourNeed.length) {
    parts.push(
      `You have a ${[...new Set(yourNeed.map((p) => p.position))].join("/")} hole this fills.`,
    );
  }

  const buyLow = receive
    .map((p) => trendFor(trends, p.espnId))
    .filter((t) => {
      if (!t) return false;
      const label = normalizeTrendLabel(t.trendLabel);
      return label === "Fading" || label === "BoomBust";
    });
  if (buyLow.length) {
    parts.push(
      `Includes a buy-low on ${buyLow.map((t) => t!.playerName).join(", ")} — they have been cooling off or boom-or-bust lately.`,
    );
  }

  return parts.join(" ");
}

export function hardRejectReasons(
  give: FantasyPlayer[],
  receive: FantasyPlayer[],
  trends?: TrendLookup,
  teammateDeltaByEspnId?: Map<number, number>,
  sideValues?: { give: number; receive: number },
  scoring?: LeagueScoring,
): string[] {
  const reasons: string[] = [];

  if (isForbiddenOneForOne(give, receive, scoring)) {
    const qbSide = give[0].position === "QB" ? give[0] : receive[0];
    const skillSide = give[0].position === "QB" ? receive[0] : give[0];
    reasons.push(
      `Don't swap a skill player 1-for-1 for a QB (${skillSide.name} ↔ ${qbSide.name}). In 1QB leagues, backup QBs are easy to find — star skill players aren't.`,
    );
  }

  const gv =
    sideValues?.give ??
    sideValue(give, trends, teammateDeltaByEspnId, scoring);
  const rv =
    sideValues?.receive ??
    sideValue(receive, trends, teammateDeltaByEspnId, scoring);

  if (isOutrageousFromSideValues(give, receive, gv, rv)) {
    const ratio = sideValueRatio(gv, rv);
    if (ratio > OUTRAGEOUS_VALUE_RATIO) {
      reasons.push(
        `The values are too far apart (${gv.toFixed(1)} vs ${rv.toFixed(1)}). One side is giving up way more than they're getting.`,
      );
    } else if (give.length === 1 && receive.length === 1) {
      reasons.push(
        `These players aren't in the same tier (${tierOf(give[0])} vs ${tierOf(receive[0])}). A straight swap almost never works.`,
      );
    }
  }

  return reasons;
}
