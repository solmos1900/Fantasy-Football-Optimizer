import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeNflAbbrev } from "@/lib/espn/pro-teams";
import { rankMentionHits, type MentionPlayer } from "@/lib/chat/mention-search";

export const dynamic = "force-dynamic";

const ROWS_TTL_MS = 5 * 60_000;
let cachedRows: { at: number; rows: MentionPlayer[] } | null = null;

async function loadSearchRows(): Promise<MentionPlayer[]> {
  if (cachedRows && Date.now() - cachedRows.at < ROWS_TTL_MS) {
    return cachedRows.rows;
  }
  const rows = await prisma.player.findMany({
    where: { position: { in: ["QB", "RB", "WR", "TE"] } },
    select: { espnId: true, name: true, position: true, nflTeam: true },
    orderBy: { name: "asc" },
  });
  cachedRows = { at: Date.now(), rows };
  return rows;
}

const querySchema = z.object({
  q: z.string().max(64).optional().default(""),
  limit: z.coerce.number().int().min(1).max(12).optional().default(8),
});

/**
 * Fast @-mention typeahead over the Player table (Neon).
 * Auth required (app shell already gates guests/accounts).
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const parsed = querySchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    limit: url.searchParams.get("limit") ?? 8,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const { q, limit } = parsed.data;
  const trimmed = q.trim();

  // Typos ("wandale") cannot be found by a DB `contains`, so rank in memory
  // over every skill-position player (a few thousand small rows, cached).
  const rows = await loadSearchRows();

  const hits = rankMentionHits(rows, trimmed, limit);
  return NextResponse.json({
    players: hits.map((h) => ({
      espnId: h.espnId,
      name: h.name,
      position: h.position,
      nflTeam: normalizeNflAbbrev(h.nflTeam),
      label: h.label,
    })),
  });
}
