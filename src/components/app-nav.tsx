"use client";

import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTransition, type ComponentType, type SVGProps } from "react";
import {
  ArrowLeftRight,
  Home,
  Lightbulb,
  Lock,
  Shirt,
  Trophy,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandWordmark } from "@/components/brand";
import { InstallHowToLink } from "@/components/install-app";
import { PendingLink } from "@/components/pending-link";
import { Button } from "@/components/ui/button";

type TabIcon = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

const PRIMARY_TABS: {
  href: string;
  label: string;
  shortLabel: string;
  icon: TabIcon;
  /** Greyed with a lock until a league is connected. */
  needsLeague?: boolean;
}[] = [
  { href: "/dashboard", label: "Home", shortLabel: "Home", icon: Home },
  {
    href: "/team",
    label: "My Team",
    shortLabel: "Team",
    icon: Shirt,
    needsLeague: true,
  },
  {
    href: "/league",
    label: "League",
    shortLabel: "League",
    icon: Trophy,
    needsLeague: true,
  },
  { href: "/players", label: "Players", shortLabel: "Players", icon: Users },
  {
    href: "/insights",
    label: "Insights",
    shortLabel: "Insights",
    icon: Lightbulb,
    needsLeague: true,
  },
  {
    href: "/trades",
    label: "Trade & Start Tools",
    shortLabel: "Tools",
    icon: ArrowLeftRight,
  },
];

function isTabActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type AppNavLeague = {
  name: string | null;
  isDemo: boolean;
};

export function AppNav({ league = null }: { league?: AppNavLeague | null }) {
  const pathname = usePathname();
  const { data } = useSession();
  const [signingOut, startSignOut] = useTransition();

  const leagueLabel =
    league?.name?.trim() ||
    (league?.isDemo ? "Demo league" : null) ||
    "Manage league";

  return (
    <>
      {/*
        Slim top chrome — on ~390px brand gets its own row so “Gridiron IQ”
        stays fully readable; utilities sit below with real gaps.
      */}
      <header className="sticky top-0 z-40 border-b-[1.5px] border-emerald-950/12 bg-[color-mix(in_srgb,var(--surface)_88%,var(--kraft))]/95 shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_8px_24px_-18px_rgba(0,0,0,0.55)] backdrop-blur-md pt-[env(safe-area-inset-top,0px)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-4">
          <PendingLink
            href="/dashboard"
            className="group relative min-w-0 self-start"
            contentClassName="min-w-0 max-w-full gap-0"
            pendingHintClassName="absolute right-0 top-1/2 -translate-y-1/2"
          >
            <BrandWordmark
              markSize={26}
              className="gap-1.5 transition-opacity group-hover:opacity-90 sm:gap-2.5 [&_.type-brand]:text-[0.9375rem] sm:[&_.type-brand]:text-lg"
            />
          </PendingLink>

          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end sm:gap-x-3.5">
            {/* Install + league: fr column ellipsizes; never underlaps actions */}
            <div className="flex min-w-0 items-center gap-3">
              <InstallHowToLink className="shrink-0 px-1 py-1 text-xs font-medium text-emerald-950/55 hover:text-orange-700 sm:px-1.5 sm:text-sm">
                Install
              </InstallHowToLink>
              {league ? (
                <PendingLink
                  href="/connect"
                  title={leagueLabel}
                  className="block min-w-0 flex-1 overflow-hidden px-1 py-1 text-xs font-medium text-emerald-950/55 hover:text-orange-700 sm:max-w-[12rem] sm:flex-initial sm:px-1.5 sm:text-sm"
                  contentClassName="flex min-w-0 w-full max-w-full items-center gap-0 overflow-hidden"
                  pendingHintClassName="absolute right-0 top-1/2 -translate-y-1/2"
                >
                  <span className="min-w-0 flex-1 truncate">{leagueLabel}</span>
                </PendingLink>
              ) : (
                <PendingLink
                  href="/connect"
                  className="shrink-0 px-1 py-1 text-xs font-semibold text-orange-700 hover:text-orange-800 sm:px-1.5 sm:text-sm"
                  contentClassName="gap-0"
                  pendingHintClassName="absolute right-0 top-1/2 -translate-y-1/2"
                >
                  Connect
                </PendingLink>
              )}
            </div>
            {/* Guest + Sign out: auto column — always fully visible */}
            <div className="flex shrink-0 items-center justify-end gap-2.5 sm:gap-3">
              {data?.user?.isGuest ? (
                <PendingLink
                  href="/account"
                  aria-label="Guest account"
                  className="stamp stamp-start shrink-0 text-[10px]"
                  contentClassName="gap-0"
                >
                  Guest
                </PendingLink>
              ) : (
                <PendingLink
                  href="/account"
                  aria-label="Account"
                  className="max-w-[10rem] truncate px-1 py-1 text-xs font-medium text-emerald-950/60 hover:text-orange-700 sm:text-sm"
                  contentClassName="gap-0"
                >
                  <span className="hidden md:inline">
                    {data?.user?.name ?? data?.user?.email ?? "Account"}
                  </span>
                  <span className="md:hidden">Account</span>
                </PendingLink>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={signingOut}
                disabled={signingOut}
                aria-label={signingOut ? "Signing out" : "Sign out"}
                onClick={() =>
                  startSignOut(() => {
                    void (async () => {
                      // Wipe guest User + LeagueConnection before clearing the JWT.
                      // Real accounts skip wipe on the server.
                      try {
                        await fetch("/api/guest/end-session", {
                          method: "POST",
                          keepalive: true,
                        });
                      } catch {
                        // Still sign out even if cleanup fails; cron is a backstop.
                      }
                      await signOut({ callbackUrl: "/" });
                    })();
                  })
                }
                className="!h-9 !min-h-9 !shrink-0 !gap-1 !px-2.5 !text-xs !font-semibold whitespace-nowrap sm:!px-3 sm:!text-sm"
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Primary destinations — fixed bottom tab bar (all breakpoints) */}
      <nav
        aria-label="Primary"
        data-testid="primary-nav"
        className="fixed inset-x-0 bottom-0 z-40 border-t-[1.5px] border-emerald-950/12 bg-[color-mix(in_srgb,var(--surface)_90%,var(--kraft))]/95 shadow-[0_-8px_24px_-18px_rgba(27,48,34,0.35)] backdrop-blur-md pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="mx-auto grid max-w-6xl grid-cols-6 px-1 pb-1.5 pt-1.5 sm:px-2 sm:pb-2">
          {PRIMARY_TABS.map((tab) => {
            const active = isTabActive(pathname, tab.href);
            const Icon = tab.icon;
            const locked = Boolean(tab.needsLeague && !league);
            return (
              <PendingLink
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                aria-label={
                  locked
                    ? `${tab.label} (connect a league to unlock)`
                    : tab.label
                }
                title={
                  locked
                    ? `${tab.label} — connect a league to unlock`
                    : tab.label
                }
                className={cn(
                  "flex min-h-12 items-stretch justify-center rounded-lg px-0.5 py-1 transition-colors sm:min-h-[3.25rem] sm:px-1",
                  active
                    ? "text-emerald-950"
                    : "text-emerald-950/45 hover:text-emerald-950/75",
                  locked && !active && "opacity-60",
                )}
                contentClassName="relative flex w-full flex-col items-center justify-end gap-0.5 pb-0.5"
                pendingHintClassName="absolute -right-0.5 top-0 h-2.5 w-2.5"
              >
                <span
                  className={cn(
                    "relative flex h-7 w-7 items-center justify-center rounded-md transition-colors sm:h-8 sm:w-8",
                    active &&
                      "bg-[#353535] text-emerald-950 ring-1 ring-emerald-950/20",
                  )}
                >
                  <Icon
                    className="h-[1.125rem] w-[1.125rem] sm:h-5 sm:w-5"
                    strokeWidth={active ? 2.25 : 1.75}
                    aria-hidden
                  />
                  {locked && (
                    <Lock
                      className="absolute -right-1 top-0 h-2.5 w-2.5 text-orange-600"
                      aria-hidden
                    />
                  )}
                </span>
                {/*
                  leading-tight (not leading-none) + no overflow:hidden so
                  descenders on "League" / "Insights" are not clipped.
                */}
                <span
                  className={cn(
                    "max-w-full text-center text-[10px] font-semibold leading-tight tracking-tight sm:text-[11px]",
                    active ? "text-emerald-950" : "text-emerald-950/55",
                  )}
                >
                  {tab.shortLabel}
                </span>
              </PendingLink>
            );
          })}
        </div>
      </nav>
    </>
  );
}
