import { userStillExists } from "@/lib/auth/user-exists";
import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { CredentialsSignin } from "next-auth";
import type { Provider } from "next-auth/providers";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { deleteGuestUserById } from "@/lib/cleanup/ephemeral";
import { createSafePrismaAdapter } from "@/lib/auth/safe-adapter";
import { clearUnverifiedCredentialsBlocker } from "@/lib/auth/email-verification";
import {
  githubEmailIsVerified,
  googleMayUseEmail,
  markGithubEmailVerified,
  normalizeEmail,
} from "@/lib/auth/oauth-email-policy";
import {
  allowGuestCreation,
  allowLoginAttempt,
  requestIp,
} from "@/lib/auth/auth-throttle";
import { verifyBotCheck } from "@/lib/auth/bot-check";
import {
  ATTRIBUTION_COOKIE,
  attributionFromCookieHeader,
  normalizeAttributionSource,
  trackEvent,
} from "@/lib/analytics/events";

/** Surfaced to the client as `result.code` from signIn(). */
class RateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

class BotCheckFailedSignin extends CredentialsSignin {
  code = "bot_check_failed";
}

const authSecret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;

if (!authSecret) {
  console.error(
    "[auth] AUTH_SECRET is missing. Set AUTH_SECRET (openssl rand -base64 32) in the environment. On Vercel: Project → Settings → Environment Variables.",
  );
} else if (authSecret.length < 16) {
  console.error(
    "[auth] AUTH_SECRET is set but looks too short. Use a strong value from: openssl rand -base64 32",
  );
}

/** Accept Auth.js and common alternate env names for OAuth. */
function oauthEnv(primary: string, ...aliases: string[]): string | undefined {
  const keys = [primary, ...aliases];
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

const googleId = oauthEnv("AUTH_GOOGLE_ID", "GOOGLE_CLIENT_ID");
const googleSecret = oauthEnv("AUTH_GOOGLE_SECRET", "GOOGLE_CLIENT_SECRET");
const githubId = oauthEnv("AUTH_GITHUB_ID", "GITHUB_ID");
const githubSecret = oauthEnv("AUTH_GITHUB_SECRET", "GITHUB_SECRET");

export const googleOAuthConfigured = Boolean(googleId && googleSecret);
export const githubOAuthConfigured = Boolean(githubId && githubSecret);

const providers: Provider[] = [];

if (googleOAuthConfigured) {
  providers.push(
    Google({
      clientId: googleId!,
      clientSecret: googleSecret!,
      // Always show Google's account picker so sign-out → sign-in does not
      // silently reuse the previously chosen Google account.
      authorization: {
        params: {
          prompt: "select_account",
        },
      },
      // Safe only because the signIn callback refuses to link onto a user who
      // never proved they own the address (googleMayUseEmail), and
      // createSafePrismaAdapter clears unverified credentials-only blockers.
      allowDangerousEmailAccountLinking: true,
    }),
  );
}

if (githubOAuthConfigured) {
  providers.push(
    GitHub({
      clientId: githubId!,
      clientSecret: githubSecret!,
      // Do NOT enable allowDangerousEmailAccountLinking for GitHub.
      // Unlike Google, GitHub does not always guarantee the returned email
      // is verified for the signing-in user, so silent email-based account
      // merge would enable takeover. Prefer Auth.js default (no auto-link)
      // so GitHub accounts are only linked via explicit signed-in linking.
      // Also reject unverified GitHub emails in the signIn callback below.
    }),
  );
}

// Email / password — works without OAuth secrets
providers.push(
  Credentials({
    id: "credentials",
    name: "Email",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(credentials, request) {
      if (!authSecret) {
        console.error("[auth] Credentials sign-in rejected: AUTH_SECRET is not configured.");
        return null;
      }

      const email =
        typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
      const password =
        typeof credentials?.password === "string" ? credentials.password : "";

      if (!email || !password) return null;

      if (!(await allowLoginAttempt(email, requestIp(request)))) {
        throw new RateLimitedSignin();
      }

      try {
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.passwordHash || user.isGuest) return null;

        // Unverified password accounts must not be usable (and must not sit
        // around as OAuth link targets — see createSafePrismaAdapter).
        if (!user.emailVerified) return null;

        const ok = await verifyPassword(password, user.passwordHash);
        if (!ok) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          isGuest: false,
        };
      } catch (error) {
        console.error(
          "[auth] Credentials sign-in failed talking to the database. Ensure DATABASE_URL points at Postgres and migrations have been applied.",
          error,
        );
        return null;
      }
    },
  }),
);

// Guest mode — temporary user, no OAuth secrets required
providers.push(
  Credentials({
    id: "guest",
    name: "Guest",
    credentials: {
      name: { label: "Name", type: "text" },
      botToken: { label: "Bot check", type: "text" },
    },
    async authorize(credentials, request) {
      if (!authSecret) {
        console.error("[auth] Guest sign-in rejected: AUTH_SECRET is not configured.");
        return null;
      }

      // Every guest is a fresh user with its own chat quota — throttle
      // creation per IP and (when configured) require a Turnstile pass.
      const ip = requestIp(request);
      if (!(await verifyBotCheck(credentials?.botToken, ip))) {
        throw new BotCheckFailedSignin();
      }
      if (!(await allowGuestCreation(ip))) {
        throw new RateLimitedSignin();
      }

      const displayName =
        typeof credentials?.name === "string" && credentials.name.trim().length > 0
          ? credentials.name.trim().slice(0, 48)
          : "Guest";

      try {
        const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
        const email = `guest-${suffix}@guest.local`;

        const user = await prisma.user.create({
          data: {
            email,
            name: displayName,
            isGuest: true,
            image: null,
          },
        });
        await trackEvent({
          name: "guest_created",
          userId: user.id,
          isGuest: true,
          source: attributionFromCookieHeader(request?.headers?.get("cookie")),
        });

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          isGuest: true,
        };
      } catch (error) {
        console.error(
          "[auth] Guest sign-in failed talking to the database. Ensure DATABASE_URL points at Postgres and migrations have been applied.",
          error,
        );
        return null;
      }
    },
  }),
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: authSecret,
  trustHost: true,
  adapter: createSafePrismaAdapter(prisma),
  // Shorter than the 30-day default so a stale login can't linger for long;
  // the jwt callback also drops sessions whose user row no longer exists.
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  providers,
  pages: {
    signIn: "/login",
    error: "/login",
  },
  events: {
    // New Google / GitHub account (credentials + guest users are created in
    // their own authorize paths and tracked there).
    async createUser({ user }) {
      if (!user.id) return;
      // The signIn callback only lets provider-verified addresses this far.
      if (user.email) {
        try {
          await prisma.user.update({
            where: { id: user.id },
            data: { emailVerified: new Date() },
          });
        } catch (error) {
          console.error("[auth] could not mark OAuth email verified", error);
        }
      }
      let source: string | null = null;
      try {
        const { cookies } = await import("next/headers");
        source = normalizeAttributionSource(
          (await cookies()).get(ATTRIBUTION_COOKIE)?.value,
        );
      } catch {
        // No request scope — record without a source.
      }
      await trackEvent({
        name: "account_created",
        userId: user.id,
        props: { method: "oauth" },
        source,
      });
    },
    // Backup for guest wipe when sign-out bypasses /api/guest/end-session
    // (e.g. Auth.js default signOut). JWT strategy → message.token.
    async signOut(message) {
      const token =
        message && typeof message === "object" && "token" in message
          ? (message as { token?: { sub?: string; isGuest?: boolean } }).token
          : undefined;
      if (!token?.sub || !token.isGuest) return;
      try {
        await deleteGuestUserById(token.sub);
      } catch (err) {
        console.error("[auth] guest cleanup on signOut failed", err);
      }
    },
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      // Credentials / guest: authorize() already enforced verification.
      if (!account || account.provider === "credentials" || account.provider === "guest") {
        return true;
      }

      // Use the provider's address: for returning users `user` is our own row.
      const email = normalizeEmail(profile?.email ?? user.email);

      if (account.provider === "google") {
        // Google is linked onto existing accounts by email, so only accept an
        // email Google says the person has verified.
        const verified = (profile as { email_verified?: boolean } | undefined)
          ?.email_verified;
        if (verified !== true) return false;
      } else if (account.provider === "github") {
        // GitHub can return an address its user never verified (#231).
        if (!(await githubEmailIsVerified(account.access_token, email))) {
          return "/login?error=GitHubEmailUnverified";
        }
        await markGithubEmailVerified(account.providerAccountId, email!);
      }

      // Drop any leftover unverified password-only User so OAuth is not linked
      // onto an attacker's pre-registered row (legacy rows + race safety).
      // Runs only once the provider has vouched for the address.
      await clearUnverifiedCredentialsBlocker(email);

      if (account.provider === "google" && !(await googleMayUseEmail(email))) {
        return "/login?error=OAuthAccountNotLinked";
      }

      return true;
    },
    async jwt({ token, user }) {
      // Revoke sessions for accounts deleted from another device (or guests
      // that were cleaned up). Returning null ends the session.
      if (!user && token.sub) {
        try {
          const exists = await userStillExists(token.sub, async (id) => {
            const row = await prisma.user.findUnique({
              where: { id },
              select: { id: true },
            });
            return row !== null;
          });
          if (!exists) return null;
        } catch (error) {
          // Database hiccup: keep the session rather than sign everyone out.
          console.error("[auth] user existence check failed", error);
        }
      }
      if (user) {
        token.sub = user.id;
        token.isGuest = Boolean(
          (user as { isGuest?: boolean }).isGuest ?? false,
        );
      } else if (token.sub && token.isGuest === undefined) {
        try {
          const dbUser = await prisma.user.findUnique({
            where: { id: token.sub },
            select: { isGuest: true },
          });
          token.isGuest = dbUser?.isGuest ?? false;
        } catch {
          token.isGuest = false;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        session.user.isGuest = Boolean(token.isGuest);
      }
      return session;
    },
  },
});
