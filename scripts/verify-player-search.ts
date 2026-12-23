/** Forgiving player search. Run: npx tsx scripts/verify-player-search.ts */
import assert from "node:assert/strict";
import { playerMatchTier } from "../src/lib/players/search";

const players = [
  { name: "Wan'Dale Robinson", nflTeam: "NYG", position: "WR" },
  { name: "Puka Nacua", nflTeam: "LAR", position: "WR" },
  { name: "Ja'Marr Chase", nflTeam: "CIN", position: "WR" },
  { name: "A.J. Brown", nflTeam: "PHI", position: "WR" },
  { name: "Amon-Ra St. Brown", nflTeam: "DET", position: "WR" },
  { name: "Odell Beckham Jr.", nflTeam: "MIA", position: "WR" },
  { name: "Patrick Mahomes", nflTeam: "KC", position: "QB" },
  { name: "Travis Kelce", nflTeam: "KC", position: "TE" },
];

function find(q: string): string[] {
  return players
    .filter((p) => playerMatchTier(p, q) !== null)
    .map((p) => p.name);
}
function assertFinds(q: string, name: string) {
  assert.ok(
    find(q).includes(name),
    `"${q}" should find ${name}, got ${find(q)}`,
  );
}

// Punctuation, spacing, case, word order.
for (const q of [
  "wandale",
  "wan'dale",
  "Wan Dale",
  "WANDALE ROBINSON",
  "robinson wandale",
])
  assertFinds(q, "Wan'Dale Robinson");
for (const q of ["jamarr", "ja marr chase", "chase ja'marr"])
  assertFinds(q, "Ja'Marr Chase");
for (const q of ["aj brown", "a.j. brown", "a j brown", "brown aj"])
  assertFinds(q, "A.J. Brown");
for (const q of ["amon ra", "amonra st brown", "st brown"])
  assertFinds(q, "Amon-Ra St. Brown");
assertFinds("odell beckham", "Odell Beckham Jr.");

// Typos and half-typed words.
assertFinds("pukka nacua", "Puka Nacua");
assertFinds("nakua", "Puka Nacua");
assertFinds("mahomies", "Patrick Mahomes");
assertFinds("mahom", "Patrick Mahomes");
assertFinds("wandal robinsen", "Wan'Dale Robinson");

// Team / position still work, and unrelated names stay out.
assertFinds("kc", "Travis Kelce");
assert.deepEqual(find("kelsey"), [], "kelsey is not Kelce");
assert.deepEqual(find("zzzz"), []);
assert.equal(playerMatchTier(players[0]!, ""), null);

// Exact beats fuzzy.
assert.equal(playerMatchTier(players[1]!, "puka"), 0);
assert.equal(playerMatchTier(players[1]!, "pukka"), 2);

console.log("verify-player-search: ok");
