import { isUnavailable } from "@/lib/insights/availability";
import {
  preferredProjOrNull,
  type ToolDisplayMeta,
} from "@/lib/insights/tool-display";
import type { FantasyPlayer } from "@/lib/types";
import { cn, formatStatusCode, statusColor } from "@/lib/utils";

/**
 * Right side of a search suggestion: injury status, and this week's projection
 * unless the player cannot play (a projection next to "IR" would mislead).
 */
export function SuggestionStatus({
  player,
  toolMeta,
}: {
  player: FantasyPlayer;
  toolMeta?: ToolDisplayMeta | null;
}) {
  // RosterStatusChips already says "not playing" for these.
  if (player.reserveLeftSquad) return null;
  const proj = preferredProjOrNull(player, toolMeta);
  return (
    <div className="flex shrink-0 items-center gap-2 text-right">
      {player.injuryStatus !== "ACTIVE" && (
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
            statusColor(player.injuryStatus),
          )}
        >
          {formatStatusCode(player.injuryStatus)}
        </span>
      )}
      {!isUnavailable(player) && (
        <div className="type-caption text-emerald-950/50">
          <div className="type-stat text-base leading-none text-[#C026FF]">
            {proj == null ? "—" : proj.toFixed(1)}
          </div>
          <div>{proj == null ? "No proj" : "Proj"}</div>
        </div>
      )}
    </div>
  );
}
