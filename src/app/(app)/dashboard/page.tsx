import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { chatDisabled } from "@/lib/chat/config";
import { getUserLeagueConnection } from "@/lib/league/service";
import { ChatHome } from "@/components/chat/chat-home";

/**
 * Landing screen after sign-in / guest entry — fantasy AI chat home.
 * Existing tools remain reachable via bottom nav + in-chat links.
 */
export default async function DashboardPage() {
  // The whole page is the chat; with the kill-switch on, land on the tools.
  if (chatDisabled()) redirect("/trades");
  const session = await auth();
  const connection = session?.user?.id
    ? await getUserLeagueConnection(session.user.id)
    : null;

  return (
    <ChatHome
      isGuest={Boolean(session?.user?.isGuest)}
      hasLeague={Boolean(connection)}
      userName={session?.user?.name}
    />
  );
}
