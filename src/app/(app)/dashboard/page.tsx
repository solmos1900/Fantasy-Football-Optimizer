import {
  ArrowLeftRight,
  Lightbulb,
  MessageCircle,
  Shirt,
  Trophy,
  Users,
} from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { auth } from "@/lib/auth";
import { getUserLeagueConnection } from "@/lib/league/service";
import { PendingLink } from "@/components/pending-link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Icon = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

const TOOLS: {
  href: string;
  title: string;
  blurb: string;
  icon: Icon;
  needsLeague: boolean;
}[] = [
  {
    href: "/trades",
    title: "Trade Analyzer",
    blurb: "Grade both sides of a trade with real projections.",
    icon: ArrowLeftRight,
    needsLeague: false,
  },
  {
    href: "/trades?tool=who-to-start",
    title: "Who to Start",
    blurb: "Compare two players and get a start/sit call.",
    icon: Users,
    needsLeague: false,
  },
  {
    href: "/insights",
    title: "Insights",
    blurb: "Start/sit, waiver and drop advice for your roster.",
    icon: Lightbulb,
    needsLeague: true,
  },
  {
    href: "/team",
    title: "My Team",
    blurb: "Your roster with injuries, trends and matchups.",
    icon: Shirt,
    needsLeague: true,
  },
  {
    href: "/league",
    title: "League",
    blurb: "Standings and every team in your league.",
    icon: Trophy,
    needsLeague: true,
  },
  {
    href: "/players",
    title: "Players",
    blurb: "Search every player with form and projections.",
    icon: Users,
    needsLeague: false,
  },
];

const cardClass =
  "flex h-full flex-col gap-2 rounded-2xl border border-emerald-950/10 bg-[var(--surface)] p-4";

/** Landing screen after sign-in / guest entry. */
export default async function DashboardPage() {
  const session = await auth();
  const connection = session?.user?.id
    ? await getUserLeagueConnection(session.user.id)
    : null;
  const hasLeague = Boolean(connection);
  const firstName = session?.user?.name?.trim().split(/\s+/)[0];

  return (
    <div className="space-y-6">
      <div>
        <p className="type-caption uppercase tracking-wide text-emerald-950/50">
          Gridiron IQ
        </p>
        <h1 className="type-page text-emerald-950">
          {firstName ? `Hey ${firstName}` : "Welcome"}
        </h1>
        <p className="type-body mt-1 text-emerald-950/65">
          Fantasy football help with numbers you can check.
        </p>
      </div>

      {!hasLeague && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-500/25 bg-orange-50/30 px-4 py-3">
          <p className="type-body text-emerald-950/80">
            Trade Analyzer, Who to Start and Players work for everyone. Connect
            an ESPN or Sleeper league to unlock the rest.
          </p>
          <PendingLink
            href="/connect"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            Connect a league
          </PendingLink>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TOOLS.map(({ href, title, blurb, icon: Icon, needsLeague }) => (
          <PendingLink
            key={href}
            href={href}
            className={cn(cardClass, "transition-colors hover:border-brand/40")}
            contentClassName="flex h-full w-full flex-col items-start justify-start gap-2 text-left"
          >
            <Icon className="h-5 w-5 text-brand" aria-hidden />
            <span className="type-body font-semibold text-emerald-950">
              {title}
            </span>
            <span className="type-caption text-emerald-950/60">{blurb}</span>
            {needsLeague && !hasLeague && (
              <span className="type-caption mt-auto text-orange-700">
                Needs a connected league
              </span>
            )}
          </PendingLink>
        ))}

        <div className={cn(cardClass, "border-dashed opacity-80")}>
          <div className="flex items-center justify-between">
            <MessageCircle className="h-5 w-5 text-brand" aria-hidden />
            <span className="rounded-full border border-brand/40 px-2 py-0.5 text-xs font-semibold text-brand">
              Coming soon
            </span>
          </div>
          <span className="type-body font-semibold text-emerald-950">
            AI Chat
          </span>
          <span className="type-caption text-emerald-950/60">
            Ask about a trade, start/sit or waiver in plain English.
          </span>
        </div>
      </div>
    </div>
  );
}
