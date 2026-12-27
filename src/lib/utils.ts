import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

/**
 * Coalesce unknown proj/actual to 0 for ranking, sums, and display math only.
 * Never use this when persisting — missing must stay null in storage.
 */
export function pointsOrZero(n: number | null | undefined): number {
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

/**
 * A projection that is really there: finite number, else null.
 * Advice (start/sit, drops, streaming, trade needs) must compare only real
 * projections — "no projection yet" is not 0.0 points.
 */
export function knownProjection(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** "12.3" for a real projection, "no projection yet" when it's missing. */
export function formatProjection(n: number | null | undefined): string {
  const v = knownProjection(n);
  return v == null ? "no projection yet" : v.toFixed(1);
}

/** Total of the real numbers (null when there are none) and how many are missing. */
export function sumKnownPoints(values: (number | null | undefined)[]): {
  total: number | null;
  missing: number;
} {
  const known = values.map(knownProjection).filter((v) => v != null);
  return {
    total: known.length ? known.reduce((a, b) => a + b, 0) : null,
    missing: values.length - known.length,
  };
}

/** "12.3 proj" for advice copy, or "no projection yet" when it's missing. */
export function projectionPhrase(
  n: number | null | undefined,
  unit = "proj",
): string {
  const v = knownProjection(n);
  return v == null ? "no projection yet" : `${v.toFixed(1)} ${unit}`;
}

export function formatRecord(wins: number, losses: number, ties: number) {
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

/** Always-uppercase roster/injury codes for badges and slot labels (e.g. IR, OUT). */
export function formatStatusCode(status: string): string {
  return status.trim().toUpperCase();
}

/**
 * Copula + injury for sentences like "Player ___."
 * IR → "is on the IR" (never "is IR" / "is ir").
 * Other statuses: "is OUT" (code) or "is out" (prose).
 */
export function injuryIsPhrase(
  status: string,
  style: "code" | "prose" = "code",
): string {
  const code = formatStatusCode(status);
  if (code === "IR") return "is on the IR";
  if (style === "prose") return `is ${code.toLowerCase()}`;
  return `is ${code}`;
}

/**
 * Standalone injury phrasing for headlines / evidence.
 * IR → "on the IR"; others stay uppercase codes (or lowercase prose).
 */
export function injuryStatusPhrase(
  status: string,
  style: "code" | "prose" | "listed" = "code",
): string {
  const code = formatStatusCode(status);
  if (code === "IR") return "on the IR";
  if (style === "prose") return code.toLowerCase();
  if (style === "listed") return `listed ${code}`;
  return code;
}

export function statusColor(status: string) {
  switch (formatStatusCode(status)) {
    case "QUESTIONABLE":
      return "border border-warning/40 bg-warning/15 font-sans font-semibold text-[color-mix(in_srgb,var(--warning)_55%,white)]";
    case "DOUBTFUL":
      return "border border-warning/45 bg-warning/20 font-sans font-semibold text-[color-mix(in_srgb,var(--warning)_55%,white)]";
    case "OUT":
    case "IR":
    case "PUP":
    case "SUSPENSION":
      return "border border-danger/40 bg-danger/15 font-sans font-semibold text-[color-mix(in_srgb,var(--danger)_55%,white)]";
    default:
      return "border border-emerald-950/15 bg-emerald-100 font-sans font-semibold text-emerald-700";
  }
}

export function priorityColor(priority: string) {
  switch (priority) {
    case "high":
      return "border-l-danger bg-danger/10";
    case "medium":
      return "border-l-warning bg-warning/10";
    default:
      return "border-l-emerald-950/25 bg-emerald-50/80";
  }
}
