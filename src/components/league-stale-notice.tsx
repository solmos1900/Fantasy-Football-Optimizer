import { SyncButton } from "@/components/sync-button";

/** Shown only when the stored league copy is old. */
export function LeagueStaleNotice({ warning }: { warning: string | null }) {
  if (!warning) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-600/30 bg-orange-50/40 px-3 py-2 text-sm text-orange-800"
    >
      <p className="min-w-0 flex-1 basis-56">{warning}</p>
      <SyncButton />
    </div>
  );
}
