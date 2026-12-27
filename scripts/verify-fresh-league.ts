/**
 * Connected-league pages must not give advice from an old copy (#206, #176).
 * Run: npm run verify:fresh-league
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildFreshLeague,
  leagueStaleWarning,
  overlayFreshPool,
} from "../src/lib/league/fresh-league";
import { INJURY_REFRESH_FAILED } from "../src/lib/players/pool";
import type { FantasyPlayer, LeagueData } from "../src/lib/types";

const p = (over: Partial<FantasyPlayer>): FantasyPlayer => ({
  id: `espn-${over.espnId}`,
  espnId: 1,
  name: "Josh Allen",
  position: "QB",
  nflTeam: "BUF",
  injuryStatus: "ACTIVE",
  projectedPoints: 21,
  actualPoints: 0,
  percentOwned: 99,
  percentStarted: 99,
  opponent: "@LV",
  recentWeeks: [{ week: 5, points: 20 }],
  ...over,
});
const kicker = p({ id: "k", espnId: 9, name: "Kicker", position: "K" });

const league = (over: Partial<LeagueData> = {}): LeagueData => ({
  leagueId: "1",
  season: 2026,
  name: "L",
  currentWeek: 6,
  scoringPeriodId: 6,
  isDemo: false,
  teams: [
    {
      id: 1, name: "Me", abbrev: "ME", ownerName: "Me", wins: 0, losses: 0, ties: 0,
      pointsFor: 0, pointsAgainst: 0, standing: 1, roster: [p({}), kicker],
    },
  ],
  matchups: [],
  freeAgents: [],
  lastSyncedAt: "2026-10-16T12:00:00.000Z",
  ...over,
});
const pool = (
  player: Partial<FantasyPlayer> = {},
  fresh: { currentWeek?: number; projectionsUpdatedAt?: string | null; warning?: string | null } = {},
) => ({
  players: [
    p({
      injuryStatus: "OUT",
      projectedPoints: 24,
      actualPoints: null,
      opponent: "vs BAL",
      recentWeeks: [{ week: 7, points: 30 }, { week: 6, points: 18.3 }, { week: 5, points: 99 }],
      ...player,
    }),
  ],
  freshness: {
    season: 2026,
    currentWeek: 8,
    statsThroughWeek: 7,
    statsUpdatedAt: null,
    projectionsUpdatedAt: "2026-10-28T12:00:00.000Z",
    latestWeekMissing: false,
    warning: null,
    scoringLabel: "Full PPR",
    ...fresh,
  },
});
const roster = (l: LeagueData) => l.teams[0]!.roster;

// The reported case: a Week 6 copy opened in Week 8.
{
  const [allen, k] = roster(overlayFreshPool(league(), pool()));
  assert.equal(allen!.injuryStatus, "OUT");
  assert.equal(allen!.opponent, "vs BAL");
  assert.equal(allen!.projectedPoints, 24);
  assert.equal(allen!.actualPoints, null, "an unplayed game is not 0.0");
  assert.deepEqual(
    allen!.recentWeeks!.map((w) => [w.week, w.points]),
    [[7, 30], [6, 18.3], [5, 20]],
    "missing weeks are filled; the league's own scores stay",
  );
  assert.equal(k!.opponent, "vs BAL", "kickers get their team's opponent");
  assert.equal(k!.projectedPoints, null, "last week's projection is dropped");
  assert.equal(overlayFreshPool(league(), pool()).currentWeek, 8);
}
// Other scoring never borrows full-PPR points.
{
  const half = overlayFreshPool(league({ scoringFormat: "half_ppr" }), pool());
  assert.equal(roster(half)[0]!.projectedPoints, null);
  assert.equal(roster(half)[0]!.recentWeeks!.length, 1);
  assert.equal(roster(half)[0]!.injuryStatus, "OUT");
}
// Same week: scores and projections stay, injuries move on in both directions.
{
  const same = { currentWeek: 6 };
  const a = roster(overlayFreshPool(league(), pool({}, same)))[0]!;
  assert.equal(a.projectedPoints, 21);
  assert.equal(a.actualPoints, 0);
  assert.equal(a.injuryStatus, "OUT");
  const hurt = league();
  hurt.teams[0]!.roster[0]!.injuryStatus = "QUESTIONABLE";
  const cleared = { injuryStatus: "ACTIVE" as const };
  assert.equal(roster(overlayFreshPool(hurt, pool(cleared, same)))[0]!.injuryStatus, "ACTIVE");
  // …but a failed injury feed can't clear anyone, and IR isn't loosened to OUT.
  const failed = { ...same, warning: `${INJURY_REFRESH_FAILED} (down).` };
  assert.equal(roster(overlayFreshPool(hurt, pool(cleared, failed)))[0]!.injuryStatus, "QUESTIONABLE");
  hurt.teams[0]!.roster[0]!.injuryStatus = "IR";
  assert.equal(roster(overlayFreshPool(hurt, pool({}, same)))[0]!.injuryStatus, "IR");
}
// A copy newer than the pool, or an undated pool, is left alone.
{
  const newer = league({ lastSyncedAt: "2026-10-29T00:00:00.000Z" });
  assert.equal(overlayFreshPool(newer, pool()), newer);
  const l = league();
  assert.equal(overlayFreshPool(l, pool({}, { projectionsUpdatedAt: null })), l);
}
// Old copies say so; fresh ones don't. The label is the sync time, not "now".
{
  const now = Date.parse("2026-10-28T12:00:00.000Z");
  assert.match(leagueStaleWarning("2026-10-16T12:00:00.000Z", now) ?? "", /last synced/);
  assert.equal(leagueStaleWarning("2026-10-28T01:00:00.000Z", now), null);
  assert.ok(leagueStaleWarning("", now));
  const f = buildFreshLeague(league(), pool(), now).freshness;
  assert.equal(f.statsUpdatedAt, "2026-10-16T12:00:00.000Z");
  assert.equal(f.projectionsUpdatedAt, null);
  assert.equal(f.statsThroughWeek, 7);
  assert.equal(buildFreshLeague(league(), null, now).league.currentWeek, 6);
}
const trades = fs.readFileSync("src/app/(app)/trades/page.tsx", "utf8");
assert.doesNotMatch(trades, /projectionsUpdatedAt:[^,]*new Date\(\)/);

console.log("verify-fresh-league: ok");
