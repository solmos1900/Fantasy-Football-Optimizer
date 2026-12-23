import assert from "node:assert/strict";
import {
  applyRosterAuthorityToPool,
  isPickerEligible,
  type AuthoritativeRosterEntry,
} from "../src/lib/players/roster-authority";

const base = { sleeperOk: false, weeklyOk: true, sleeperActive: false };

// Injured-reserve star: Sleeper says inactive, nflverse has him on the club.
assert.equal(isPickerEligible({ ...base, weeklyStatus: "RES" }), true, "RES");
assert.equal(isPickerEligible({ ...base, injuryStatus: "IR" }), true, "IR");
assert.equal(isPickerEligible({ ...base, weeklyStatus: "PUP" }), true, "PUP");
// Inactive for other reasons (retired / cut) stays out.
assert.equal(
  isPickerEligible({ ...base, weeklyStatus: "ACT" }),
  false,
  "inactive ACT",
);
assert.equal(
  isPickerEligible({ ...base, weeklyOk: false, weeklyStatus: "RES" }),
  false,
  "not on club",
);
// Normal cases unchanged.
assert.equal(
  isPickerEligible({ ...base, sleeperOk: true }),
  true,
  "sleeper ok",
);
assert.equal(
  isPickerEligible({ ...base, sleeperActive: true }),
  true,
  "weekly + active",
);
// A reserve player kept in the pool must never look healthy; a known status stays.
const roster = new Map([
  [1, { nflTeam: "NYG", pickerEligible: true, onReserve: true } as AuthoritativeRosterEntry],
  [2, { nflTeam: "KC", pickerEligible: true, onReserve: false } as AuthoritativeRosterEntry],
]);
const row = (espnId: number, injuryStatus: string) => ({
  espnId, name: "P", nflTeam: "NYG", injuryStatus,
});
const statusOf = (r: ReturnType<typeof row>) =>
  applyRosterAuthorityToPool([r], roster).players[0]?.injuryStatus;
assert.equal(statusOf(row(1, "ACTIVE")), "OUT", "reserve is not healthy");
assert.equal(statusOf(row(1, "IR")), "IR", "known status kept");
assert.equal(statusOf(row(2, "ACTIVE")), "ACTIVE", "healthy unchanged");

console.log("verify-picker-eligibility: ok");
