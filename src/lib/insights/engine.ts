import type {
  FantasyPlayer,
  FantasyTeam,
  InsightRecommendation,
  InsightsBundle,
  LeagueData,
  PlayerNewsItem,
  PlayerPosition,
} from "@/lib/types";
import {
  analyzeDefenseMatchup,
  averageRecentPoints,
  matchupContextFromLeague,
  recentFormSummary,
} from "@/lib/insights/defense-matchups";
import { buildRealisticTrades } from "@/lib/insights/trades";
import { buildWaiverShark } from "@/lib/insights/waivers";
import type { PlayerTrendView } from "@/lib/types";
import { humanTrendSentence } from "@/lib/insights/trend-labels";
import { resolveUserTeam } from "@/lib/league/team";
import { formatStatusCode, knownProjection, pointsOrZero } from "@/lib/utils";
import { isNonStartStatus, isUnavailableStatus } from "@/lib/insights/availability";

const SKILL_POSITIONS: PlayerPosition[] = ["QB", "RB", "WR", "TE"];

function injuryCodeLabel(status: string): string {
  return formatStatusCode(status) === "IR"
    ? "on the IR"
    : formatStatusCode(status);
}

/** Missing projections ("no projection yet") are never treated as 0.0. */
function hasProjection(p: FantasyPlayer): boolean {
  return knownProjection(p.projectedPoints) != null;
}

/** Highest real projection first; players without one sort last. */
function byKnownProjectionDesc(a: FantasyPlayer, b: FantasyPlayer): number {
  const pa = knownProjection(a.projectedPoints);
  const pb = knownProjection(b.projectedPoints);
  if (pa == null && pb == null) return 0;
  if (pa == null) return 1;
  if (pb == null) return -1;
  return pb - pa;
}

function projectedPhrase(p: FantasyPlayer): string {
  const v = knownProjection(p.projectedPoints);
  return v == null ? "no projection yet" : `${v.toFixed(1)} projected`;
}

function startersOf(team: FantasyTeam): FantasyPlayer[] {
  return team.roster.filter((p) => p.isStarter);
}

function benchOf(team: FantasyTeam): FantasyPlayer[] {
  return team.roster.filter((p) => !p.isStarter && p.slot !== "IR");
}

function rosterPool(league: LeagueData): FantasyPlayer[] {
  return league.teams.flatMap((t) => t.roster);
}

function avgProjected(
  teams: FantasyTeam[],
  pos: PlayerPosition,
): number {
  const values: number[] = [];
  for (const team of teams) {
    const best = startersOf(team)
      .filter((p) => p.position === pos && hasProjection(p))
      .map((p) => pointsOrZero(p.projectedPoints));
    if (best.length) values.push(best.reduce((a, b) => a + b, 0) / best.length);
  }
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function depthAt(team: FantasyTeam, pos: PlayerPosition): number {
  return team.roster.filter(
    (p) =>
      p.position === pos && !isUnavailableStatus(p.injuryStatus),
  ).length;
}

function byPriority(
  a: InsightRecommendation,
  b: InsightRecommendation,
): number {
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return rank[a.priority] - rank[b.priority];
}

function currentTeam(league: LeagueData): FantasyTeam | undefined {
  // Never invent a team — teams[0] would be another manager's roster.
  return resolveUserTeam(league);
}

function buildStartSit(
  league: LeagueData,
  team: FantasyTeam,
): InsightRecommendation[] {
  const out: InsightRecommendation[] = [];
  const starters = startersOf(team);
  const bench = benchOf(team);
  const pool = rosterPool(league);
  const matchupCtx = matchupContextFromLeague(league);

  for (const b of bench) {
    if (isUnavailableStatus(b.injuryStatus)) continue;
    // No projection yet → no start/sit call; a missing number is not 0.0.
    if (!hasProjection(b)) continue;

    const comparable = starters.filter(
      (s) =>
        hasProjection(s) &&
        (s.position === b.position ||
          (s.slot === "FLEX" && ["RB", "WR", "TE"].includes(b.position))),
    );
    const weakest = [...comparable].sort(
      (a, c) => pointsOrZero(a.projectedPoints) - pointsOrZero(c.projectedPoints),
    )[0];
    if (!weakest) continue;

    const projDelta = pointsOrZero(b.projectedPoints) - pointsOrZero(weakest.projectedPoints);
    const recentB = averageRecentPoints(b.recentWeeks);
    const recentW = averageRecentPoints(weakest.recentWeeks);
    const formDelta =
      recentB != null && recentW != null ? recentB - recentW : null;

    const defense = analyzeDefenseMatchup(b, pool, matchupCtx);
    const sitDefense = analyzeDefenseMatchup(weakest, pool, matchupCtx);
    const toughForBench = Boolean(
      defense && defense.samples.length > 0 && defense.toughMatchup,
    );
    const toughForStarter = Boolean(
      sitDefense && sitDefense.samples.length > 0 && sitDefense.toughMatchup,
    );

    const shouldStart =
      (projDelta >= 1.5 || (formDelta != null && formDelta >= 2)) &&
      !toughForBench;
    const sitDespiteProj = projDelta >= 1.5 && toughForBench;
    if (!shouldStart && !sitDespiteProj) continue;

    const reasoning: string[] = [
      shouldStart
        ? `Start ${b.name} over ${weakest.name} — ${pointsOrZero(b.projectedPoints).toFixed(1)} projected vs ${pointsOrZero(weakest.projectedPoints).toFixed(1)} (${projDelta >= 0 ? "+" : ""}${projDelta.toFixed(1)} edge).`
        : `Leave ${b.name} on the bench this week despite the higher projection — the ${defense?.opponent ?? "opponent"} matchup has been rough.`,
      `${b.name} is on your bench at ${pointsOrZero(b.projectedPoints).toFixed(1)} projected points (full PPR).`,
      `${weakest.name} is starting in the ${weakest.slot} slot at only ${pointsOrZero(weakest.projectedPoints).toFixed(1)}.`,
    ];
    const formB = recentFormSummary(b);
    const formW = recentFormSummary(weakest);
    if (formB) reasoning.push(formB);
    if (formW) reasoning.push(formW);
    if (formDelta != null) {
      reasoning.push(
        `Over recent weeks, ${b.name} has scored about ${formDelta >= 0 ? "+" : ""}${formDelta.toFixed(1)} more points per game than ${weakest.name}.`,
      );
    }
    if (defense && defense.samples.length > 0) reasoning.push(defense.summary);
    if (sitDefense && sitDefense.samples.length > 0) {
      reasoning.push(`For ${weakest.name}: ${sitDefense.summary}`);
    }
    if (weakest.injuryStatus !== "ACTIVE") {
      reasoning.push(
        `${weakest.name} injury status: ${injuryCodeLabel(weakest.injuryStatus)}.`,
      );
    }
    if (b.injuryStatus !== "ACTIVE") {
      reasoning.push(
        `${b.name} injury status: ${injuryCodeLabel(b.injuryStatus)}.`,
      );
    }
    if (sitDespiteProj && defense) {
      out.push({
        id: `start-sit-caution-${b.id}-${weakest.id}`,
        type: "start_sit",
        priority: "medium",
        verdict: "SIT",
        title: `SIT ${b.name} despite higher projection — tough ${defense.opponent} matchup`,
        summary: `${b.name} projects ${pointsOrZero(b.projectedPoints).toFixed(1)} but similar ${b.position === "RB" ? "running backs" : b.position === "WR" ? "receivers" : b.position === "TE" ? "tight ends" : "players"} have struggled vs ${defense.opponent}.`,
        reasoning,
        relatedPlayerIds: [b.id, weakest.id],
      });
    } else if (shouldStart) {
      out.push({
        id: `start-sit-${b.id}-${weakest.id}`,
        type: "start_sit",
        priority:
          projDelta >= 3 || (formDelta != null && formDelta >= 4)
            ? "high"
            : "medium",
        verdict: "START",
        title: `START ${b.name} over ${weakest.name}`,
        summary: `${b.name} projects ${pointsOrZero(b.projectedPoints).toFixed(1)} vs ${weakest.name}'s ${pointsOrZero(weakest.projectedPoints).toFixed(1)}${toughForStarter ? ` — and ${weakest.name}'s matchup looks worse historically` : ""}.`,
        reasoning,
        relatedPlayerIds: [b.id, weakest.id],
      });
    }
  }

  for (const s of starters) {
    if (!isNonStartStatus(s.injuryStatus)) continue;
    const replacement = bench
      .filter(
        (b) =>
          (b.position === s.position ||
            (s.slot === "FLEX" && ["RB", "WR", "TE"].includes(b.position))) &&
          !isUnavailableStatus(b.injuryStatus),
      )
      .sort(byKnownProjectionDesc)[0];

    const reasoning = [
      replacement
        ? `Sit ${s.name} (${injuryCodeLabel(s.injuryStatus)}) and start ${replacement.name} instead.`
        : `Sit ${s.name} (${injuryCodeLabel(s.injuryStatus)}) — no healthy same-position bench option yet.`,
      `${s.name} is still listed in a starting slot (${formatStatusCode(s.slot ?? s.position)}) with injury status ${injuryCodeLabel(s.injuryStatus)}.`,
      replacement
        ? `Best bench option: ${replacement.name} (${projectedPhrase(replacement)}, ${injuryCodeLabel(replacement.injuryStatus)}).`
        : `Check the waiver wire for a healthy ${s.position}.`,
    ];
    const form = recentFormSummary(replacement ?? s);
    if (form) reasoning.push(form);
    if (replacement) {
      const def = analyzeDefenseMatchup(
        replacement,
        pool,
        matchupContextFromLeague(league),
      );
      if (def && def.samples.length > 0) reasoning.push(def.summary);
    }

    out.push({
      id: `injury-sit-${s.id}`,
      type: "start_sit",
      priority: "high",
      verdict: "SIT",
      title: `SIT ${s.name} (${formatStatusCode(s.injuryStatus)})${replacement ? ` — START ${replacement.name}` : ""}`,
      summary: replacement
        ? `Move ${replacement.name} into the lineup over injured ${s.name}.`
        : `Sit ${s.name}; no clear bench replacement.`,
      reasoning,
      relatedPlayerIds: replacement ? [s.id, replacement.id] : [s.id],
    });
  }

  return out;
}

function buildMatchupNotes(
  league: LeagueData,
  team: FantasyTeam,
): InsightRecommendation[] {
  const out: InsightRecommendation[] = [];
  const pool = rosterPool(league);
  const matchupCtx = matchupContextFromLeague(league);

  for (const s of startersOf(team)) {
    if (!SKILL_POSITIONS.includes(s.position)) continue;
    if (isNonStartStatus(s.injuryStatus)) continue;

    const def = analyzeDefenseMatchup(s, pool, matchupCtx);
    if (!def || def.samples.length === 0 || !def.toughMatchup) continue;

    const formAvg = averageRecentPoints(s.recentWeeks);
    const punch =
      formAvg != null
        ? `${s.name} faces a tough ${def.opponent} matchup — similar players have been held down lately. Consider a safer option if you have one.`
        : `${s.name} faces a tough ${def.opponent} matchup based on how similar players have scored there.`;
    out.push({
      id: `matchup-note-${s.id}`,
      type: "matchup_note",
      priority: "medium",
      verdict: "SIT",
      title: `Matchup caution: ${s.name} vs ${def.opponent}`,
      summary: punch,
      reasoning: [
        punch,
        hasProjection(s)
          ? `${s.name} is projected for ${pointsOrZero(s.projectedPoints).toFixed(1)} points this week vs ${def.opponent}.`
          : `${s.name} has no projection yet this week vs ${def.opponent}.`,
        def.summary,
        formAvg != null
          ? `${s.name} has been averaging about ${formAvg.toFixed(1)} points in recent games.`
          : `Not enough recent scores stored yet — leaning on this week's projection and the defense history.`,
      ],
      relatedPlayerIds: [s.id],
    });
  }

  return out;
}

function buildOther(
  league: LeagueData,
  team: FantasyTeam,
): InsightRecommendation[] {
  const out: InsightRecommendation[] = [];
  const starters = startersOf(team);
  const bench = benchOf(team);
  const owned = new Set(rosterPool(league).map((p) => p.espnId));

  for (const pos of SKILL_POSITIONS) {
    const myStarters = starters.filter(
      (p) => p.position === pos && hasProjection(p),
    );
    if (!myStarters.length) continue;
    const myAvg =
      myStarters.reduce((a, p) => a + pointsOrZero(p.projectedPoints), 0) /
      myStarters.length;
    const leagueAvg = avgProjected(league.teams, pos);
    if (leagueAvg > 0 && myAvg < leagueAvg - 2) {
      out.push({
        id: `weak-${pos}`,
        type: "weak_position",
        priority: myAvg < leagueAvg - 4 ? "high" : "medium",
        title: `${pos} looks below league average`,
        summary: `Your ${pos} starters project ${myAvg.toFixed(1)} vs league ${leagueAvg.toFixed(1)}.`,
        reasoning: [
          `League-average starting ${pos} projection: ${leagueAvg.toFixed(1)}.`,
          `Your starting ${pos} average: ${myAvg.toFixed(1)} (${(myAvg - leagueAvg).toFixed(1)} gap).`,
          `Heuristic: gaps worse than −2 projected points flag a positional weakness.`,
          `Consider waiver adds or the trade suggestions targeting ${pos}.`,
        ],
        relatedPositions: [pos],
        relatedPlayerIds: myStarters.map((p) => p.id),
      });
    }
  }

  // Drop/add advice compares projections, so both sides need a real one.
  const drops = bench
    .filter(hasProjection)
    .filter(
      (p) =>
        p.percentOwned < 35 ||
        isUnavailableStatus(p.injuryStatus) ||
        pointsOrZero(p.projectedPoints) < 4,
    )
    .sort((a, b) => pointsOrZero(a.projectedPoints) - pointsOrZero(b.projectedPoints));

  // Best FAs first; each drop pairs with the best unused FA at the same position.
  const adds = league.freeAgents
    .filter((fa) => !owned.has(fa.espnId))
    .filter(hasProjection)
    .filter(
      (fa) =>
        pointsOrZero(fa.projectedPoints) >= 8 || fa.percentOwned >= 30,
    )
    .sort((a, b) => pointsOrZero(b.projectedPoints) - pointsOrZero(a.projectedPoints));

  const usedAddIds = new Set<string>();
  let dropAddCount = 0;
  for (const drop of drops) {
    if (dropAddCount >= 2) break;
    const add = adds.find(
      (fa) =>
        !usedAddIds.has(fa.id) &&
        fa.position === drop.position &&
        pointsOrZero(fa.projectedPoints) >=
          pointsOrZero(drop.projectedPoints) + 1,
    );
    if (!add) continue;
    usedAddIds.add(add.id);
    dropAddCount += 1;

    out.push({
      id: `drop-add-${drop.id}-${add.id}`,
      type: "drop_add",
      priority: pointsOrZero(add.projectedPoints) - pointsOrZero(drop.projectedPoints) >= 4 ? "high" : "medium",
      title: `Drop ${drop.name} → add ${add.name}`,
      summary: `${add.name} projects ${pointsOrZero(add.projectedPoints).toFixed(1)} vs ${drop.name}'s ${pointsOrZero(drop.projectedPoints).toFixed(1)}.`,
      reasoning: [
        `${drop.name} is benched with ${pointsOrZero(drop.projectedPoints).toFixed(1)} projected and ${drop.percentOwned.toFixed(0)}% ownership.`,
        drop.injuryStatus !== "ACTIVE"
          ? `Drop candidate injury status: ${injuryCodeLabel(drop.injuryStatus)}.`
          : `Low utilization / projection makes the roster spot costly.`,
        `${add.name} is available (${add.percentOwned.toFixed(0)}% owned) projecting ${pointsOrZero(add.projectedPoints).toFixed(1)}.`,
        `Projection uplift: +${(pointsOrZero(add.projectedPoints) - pointsOrZero(drop.projectedPoints)).toFixed(1)} if the add earns a role.`,
      ],
      relatedPlayerIds: [drop.id, add.id],
      relatedPositions: [drop.position],
    });
  }

  const matchup = league.matchups.find(
    (m) =>
      // A copy synced last week still holds last week's matchup.
      m.week === league.currentWeek &&
      (m.homeTeamId === team.id || m.awayTeamId === team.id),
  );
  if (matchup) {
    const iAmHome = matchup.homeTeamId === team.id;
    const myProj = iAmHome ? matchup.homeProjected : matchup.awayProjected;
    const oppProj = iAmHome ? matchup.awayProjected : matchup.homeProjected;
    const oppId = iAmHome ? matchup.awayTeamId : matchup.homeTeamId;
    const opp = league.teams.find((t) => t.id === oppId);
    const delta = myProj - oppProj;

    if (Math.abs(delta) >= 8) {
      out.push({
        id: `mismatch-week-${matchup.week}`,
        type: "mismatch",
        priority: Math.abs(delta) >= 15 ? "high" : "medium",
        title:
          delta >= 0
            ? `Favorable matchup vs ${opp?.name ?? "opponent"}`
            : `Tough matchup vs ${opp?.name ?? "opponent"}`,
        summary: `Projected ${myProj.toFixed(1)} to ${oppProj.toFixed(1)} (${delta >= 0 ? "+" : ""}${delta.toFixed(1)}).`,
        reasoning: [
          `Your team projects ${myProj.toFixed(1)} points this week.`,
          `${opp?.name ?? "Opponent"} projects ${oppProj.toFixed(1)} points.`,
          delta >= 0
            ? `You are favored by ${delta.toFixed(1)} — lock in high-floor plays.`
            : `You are underdogs by ${Math.abs(delta).toFixed(1)} — prioritize ceiling plays.`,
          `Based on ESPN projected team totals for week ${matchup.week}.`,
        ],
      });
    }
  }

  for (const pos of ["K", "D/ST"] as PlayerPosition[]) {
    const mine = starters.find((p) => p.position === pos);
    if (!mine || !hasProjection(mine)) continue;
    const betterFa = league.freeAgents
      .filter(
        (fa) =>
          fa.position === pos &&
          hasProjection(fa) &&
          pointsOrZero(fa.projectedPoints) >
            pointsOrZero(mine.projectedPoints) + 1.5,
      )
      .sort((a, b) => pointsOrZero(b.projectedPoints) - pointsOrZero(a.projectedPoints))[0];
    if (betterFa) {
      out.push({
        id: `stream-${pos}-${betterFa.id}`,
        type: "streaming",
        priority: "low",
        title: `Stream ${pos}: ${betterFa.name} over ${mine.name}`,
        summary: `${betterFa.name} projects ${pointsOrZero(betterFa.projectedPoints).toFixed(1)} vs ${pointsOrZero(mine.projectedPoints).toFixed(1)}.`,
        reasoning: [
          `${pos} is highly matchup-dependent; streaming is a common efficiency tactic.`,
          `Current starter ${mine.name}: ${pointsOrZero(mine.projectedPoints).toFixed(1)} projected.`,
          `Available ${betterFa.name}: ${pointsOrZero(betterFa.projectedPoints).toFixed(1)} projected (${betterFa.percentOwned.toFixed(0)}% owned).`,
          `Uplift of ${(pointsOrZero(betterFa.projectedPoints) - pointsOrZero(mine.projectedPoints)).toFixed(1)} on a replaceable roster spot.`,
        ],
        relatedPlayerIds: [mine.id, betterFa.id],
        relatedPositions: [pos],
      });
    }
  }

  return out.sort(byPriority);
}

function newsToInsights(items: PlayerNewsItem[]): InsightRecommendation[] {
  return items.map((item) => ({
    id: `news-${item.id}`,
    type: "news" as const,
    priority: /out|doubtful|ir|injur/i.test(item.headline) ? "high" : "medium",
    title: item.headline,
    summary: item.description ?? `Source: ${item.source}`,
    reasoning: [
      item.description ?? "Headline from public ESPN feed.",
      `Source: ${item.source}. Gridiron IQ never invents injury details.`,
      item.playerNames.length
        ? `Matched roster players: ${item.playerNames.join(", ")}.`
        : `Matched via team/context on your roster.`,
    ],
    newsUrl: item.url,
    source: item.source,
    publishedAt: item.publishedAt,
  }));
}

/** Full insights bundle — start/sit, waivers, mutual trades, news, matchup notes, other. */
export function buildInsightsBundle(
  league: LeagueData,
  newsItems: PlayerNewsItem[] = [],
  trends?: Map<number, PlayerTrendView>,
): InsightsBundle {
  const team = currentTeam(league);
  if (!team) {
    return {
      startSit: [],
      trades: [],
      waivers: [],
      news: [],
      matchupNotes: [],
      other: [],
    };
  }

  const startSit = buildStartSit(league, team);
  // Prefer a plain-English trend sentence as the Why punch line when available
  if (trends?.size) {
    for (const insight of startSit) {
      for (const pid of insight.relatedPlayerIds ?? []) {
        const player = rosterPool(league).find((p) => p.id === pid);
        const t = player ? trends.get(player.espnId) : undefined;
        if (t && t.trendLabel !== "thin" && t.trendLabel !== "Thin") {
          const sentence = humanTrendSentence(t);
          if (!insight.reasoning.includes(sentence)) {
            // Keep the actionable headline first; trend sentence is supporting why
            insight.reasoning.splice(1, 0, sentence);
          }
          break;
        }
      }
    }
  }

  return {
    startSit,
    trades: buildRealisticTrades(league, team, trends),
    waivers: buildWaiverShark(league, team, newsItems),
    news: newsToInsights(newsItems),
    matchupNotes: buildMatchupNotes(league, team),
    other: buildOther(league, team),
  };
}

/** Flat list for older call sites (dashboard teasers, etc.). */
export function generateInsights(league: LeagueData): InsightRecommendation[] {
  const bundle = buildInsightsBundle(league, []);
  return [
    ...bundle.waivers,
    ...bundle.startSit,
    ...bundle.trades,
    ...bundle.matchupNotes,
    ...bundle.other,
  ].sort(byPriority);
}

export function leaguePositionalAverages(
  league: LeagueData,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const pos of SKILL_POSITIONS) {
    result[pos] = Number(avgProjected(league.teams, pos).toFixed(1));
  }
  return result;
}
