"use client";

import { matchesPlayerQuery, playerMatchTier } from "@/lib/players/search";
import { useMemo, useState } from "react";
import type { FantasyPlayer, LeagueData } from "@/lib/types";
import { PlayerRow } from "@/components/player-row";
import {
  formatPositionLabel,
  positionChipClassName,
} from "@/components/position-chip";
import { cn, pointsOrZero } from "@/lib/utils";
import { leagueReportsOwnership } from "@/lib/league/team";

const POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "K", "D/ST"] as const;

export function PlayersDirectory({
  league,
  noLeague = false,
}: {
  league: LeagueData;
  /** No league connected: league is just the NFL pool, so hide ownership. */
  noLeague?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<string>("ALL");
  const [pool, setPool] = useState<"all" | "owned" | "free">("all");

  const ownership = useMemo(() => {
    const map = new Map<number, string>();
    for (const team of league.teams) {
      for (const p of team.roster) {
        map.set(p.espnId, team.name);
      }
    }
    return map;
  }, [league.teams]);

  const allPlayers: FantasyPlayer[] = useMemo(() => {
    const byId = new Map<number, FantasyPlayer>();
    for (const team of league.teams) {
      for (const p of team.roster) byId.set(p.espnId, p);
    }
    for (const p of league.freeAgents) {
      if (!byId.has(p.espnId)) byId.set(p.espnId, p);
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        pointsOrZero(b.projectedPoints) - pointsOrZero(a.projectedPoints),
    );
  }, [league]);
  const ranked = useMemo(
    () =>
      query.trim()
        ? [...allPlayers].sort(
            (a, b) =>
              (playerMatchTier(a, query) ?? 9) -
              (playerMatchTier(b, query) ?? 9),
          )
        : allPlayers,
    [allPlayers, query],
  );

  const filtered = ranked.filter((p) => {
    if (position !== "ALL" && p.position !== position) return false;
    const owned = ownership.has(p.espnId);
    if (pool === "owned" && !owned) return false;
    if (pool === "free" && owned) return false;
    if (query) {
      if (!matchesPlayerQuery(p, query)) return false;
    }
    return true;
  });

  const weekLabel = `WK${league.currentWeek}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block flex-1 text-sm">
          <span className="mb-1.5 block font-medium text-emerald-950">
            Search
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, team, position…"
            className="field-input"
          />
        </label>
        {!noLeague && (
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-emerald-950">
              Pool
            </span>
            <select
              value={pool}
              onChange={(e) => setPool(e.target.value as typeof pool)}
              className="field-input"
            >
              <option value="all">All</option>
              <option value="owned">Owned</option>
              <option value="free">Free agents</option>
            </select>
          </label>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {POSITIONS.map((pos) => {
          const active = position === pos;
          if (pos === "ALL") {
            return (
              <button
                key={pos}
                type="button"
                onClick={() => setPosition(pos)}
                className={cn(
                  "shrink-0 rounded px-2.5 py-1.5 text-[11px] font-bold tracking-wide transition",
                  active
                    ? "bg-emerald-950 text-emerald-50"
                    : "bg-emerald-100 text-emerald-950/55 hover:bg-emerald-200 hover:text-emerald-950/80",
                )}
              >
                ALL
              </button>
            );
          }
          return (
            <button
              key={pos}
              type="button"
              onClick={() => setPosition(pos)}
              className={cn(
                positionChipClassName(
                  pos,
                  "h-auto min-w-0 px-2.5 py-1.5 text-[11px] transition",
                ),
                !active && "opacity-55 hover:opacity-90",
                active && "ring-1 ring-emerald-950/35",
              )}
              aria-pressed={active}
            >
              {formatPositionLabel(pos)}
            </button>
          );
        })}
      </div>

      <p className="text-xs text-emerald-950/50">{filtered.length} players</p>

      <ul className="divide-y divide-emerald-950/10">
        {filtered.slice(0, 80).map((p, i) => (
          <li key={p.id}>
            <PlayerRow
              player={p}
              showSlotBadge={false}
              showOwnership={!noLeague && leagueReportsOwnership(league)}
              preferProjected
              ownerLabel={
                noLeague ? undefined : (ownership.get(p.espnId) ?? "FA")
              }
              rank={i + 1}
              weekLabel={weekLabel}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
