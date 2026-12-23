/**
 * Forgiving player search shared by every picker (trade, who-to-start,
 * players list, @-mentions). Pure functions, no I/O.
 *
 * Matching is by tier, lower is better:
 *   0  every word appears in the name/team/position (after normalising)
 *   1  words run together or apart: "wan dale", "a j brown", "jamarr"
 *   2  a word is a typo or a half-typed word: "pukka nacua", "mahom"
 * Normalising drops case, accents, apostrophes, dots, hyphens and Jr/Sr/II/III.
 */

import { normalizeNflAbbrev } from "@/lib/espn/pro-teams";

export type SearchablePlayer = {
  name: string;
  nflTeam?: string | null;
  position?: string | null;
};

/** Strip punctuation / normalize for fuzzy includes (keeps letters & digits). */
export function normalizeSearchText(raw: string): string {
  return (raw ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[''`.]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Edit distance where swapping two neighbours ("jmaes") costs 1. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push(new Array<number>(b.length + 1).fill(0));
    rows[i]![0] = i;
  }
  for (let j = 0; j <= b.length; j++) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(
        rows[i - 1]![j]! + 1,
        rows[i]![j - 1]! + 1,
        rows[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, rows[i - 2]![j - 2]! + 1);
      }
      rows[i]![j] = d;
    }
  }
  return rows[a.length]![b.length]!;
}

/** Typos allowed for a query word: none for short ones, so "wr"/"cin" stay exact. */
function allowedTypos(len: number): number {
  if (len <= 3) return 0;
  return len <= 7 ? 1 : 2;
}

function fuzzyWordMatch(word: string, hayWords: string[]): boolean {
  const max = allowedTypos(word.length);
  if (max === 0) return false;
  return hayWords.some(
    (h) =>
      editDistance(word, h, max) <= max ||
      // Half-typed AND mistyped: compare against the same-length start.
      (h.length > word.length &&
        editDistance(word, h.slice(0, word.length), max) <= max),
  );
}

/** Lower is better; null when the player does not match. Empty query: null. */
export function playerMatchTier(
  player: SearchablePlayer,
  rawQuery: string,
): number | null {
  const q = normalizeSearchText(rawQuery);
  if (!q) return null;
  const name = normalizeSearchText(player.name);
  const hay = [
    name,
    normalizeSearchText(normalizeNflAbbrev(player.nflTeam) ?? ""),
    (player.position ?? "").toLowerCase(),
  ]
    .filter(Boolean)
    .join(" ");
  const words = q.split(" ");

  if (words.every((w) => hay.includes(w))) return 0;
  if (
    q.replace(/ /g, "").length >= 3 &&
    name.replace(/ /g, "").includes(q.replace(/ /g, ""))
  ) {
    return 1;
  }
  const nameWords = name.split(" ");
  const hayWords = hay.split(" ");
  const ok = words.every(
    (w) =>
      hay.includes(w) ||
      fuzzyWordMatch(w, nameWords) ||
      fuzzyWordMatch(w, hayWords),
  );
  return ok ? 2 : null;
}

export function matchesPlayerQuery(
  player: SearchablePlayer,
  rawQuery: string,
): boolean {
  return playerMatchTier(player, rawQuery) !== null;
}
