import { prisma } from "@/lib/db";

/**
 * Who may own an email address through OAuth (#231).
 *
 * GitHub can hand an OAuth app an address its user never proved they own, and
 * Google sign-ins are linked onto an existing user by email. Together that let
 * someone pre-register a victim's address through GitHub and share the account
 * once the victim signed in with Google.
 */

const GITHUB_EMAILS_URL = "https://api.github.com/user/emails";
const GITHUB_TIMEOUT_MS = 8_000;

export function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  return email.trim().toLowerCase() || null;
}

/** True when GitHub's own email list says this address is verified. */
export function isVerifiedGithubEmail(emails: unknown, email: string): boolean {
  if (!Array.isArray(emails)) return false;
  return emails.some(
    (e: { email?: unknown; verified?: unknown } | null) =>
      e?.verified === true && normalizeEmail(e.email) === email,
  );
}

/** Asks GitHub whether the address is verified. Any failure means "no". */
export async function githubEmailIsVerified(
  accessToken: string | null | undefined,
  email: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!accessToken || !email) return false;
  try {
    const res = await fetchImpl(GITHUB_EMAILS_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "gridiron-iq",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    return isVerifiedGithubEmail(await res.json(), email);
  } catch {
    return false;
  }
}

export type GoogleLinkTarget = {
  emailVerified: Date | null;
  accounts: { provider: string }[];
} | null;

/**
 * Google may join an existing user only when that user already signs in with
 * Google, or proved they own the address (email code, or a verified GitHub
 * email).
 */
export function mayLinkGoogle(existing: GoogleLinkTarget): boolean {
  if (!existing) return true;
  if (existing.accounts.some((a) => a.provider === "google")) return true;
  return existing.emailVerified != null;
}

export async function googleMayUseEmail(email: string | null): Promise<boolean> {
  if (!email) return false;
  return mayLinkGoogle(
    await prisma.user.findUnique({
      where: { email },
      select: { emailVerified: true, accounts: { select: { provider: true } } },
    }),
  );
}

/** Remember that a returning GitHub user owns the address on their account. */
export async function markGithubEmailVerified(
  providerAccountId: string,
  email: string,
): Promise<void> {
  await prisma.user.updateMany({
    where: {
      email,
      emailVerified: null,
      accounts: { some: { provider: "github", providerAccountId } },
    },
    data: { emailVerified: new Date() },
  });
}
