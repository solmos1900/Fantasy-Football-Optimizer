-- Gridiron IQ: delete ALL user data, keep the public NFL data.
-- Same effect as scripts/shelve-delete-user-data.ts, for the Neon console's
-- SQL Editor (nothing to install, the database password never leaves Neon).
--
-- How to use: run BLOCK 1, read the result, run BLOCK 2 (irreversible), then
-- run BLOCK 1 again: every row above the "KEPT" rows should now show 0.
-- Paste one block at a time into the SQL Editor. BLOCK 2 is safe to re-run.
--
-- Deleted: accounts, sessions, saved leagues (incl. encrypted ESPN cookies and
-- cached league snapshots), chats, sign-in tokens, usage and analytics rows,
-- ESPN league history, league-scoped stat rows.
-- Kept: Player, public PlayerWeekStat / PlayerTrendSnapshot (leagueId = ''),
-- DefenseWeekAllow, DataIssue, PlayerPoolSnapshot.


-- ===================== BLOCK 1: PREVIEW (read-only) =====================
SELECT 'User' AS "table", count(*) AS "rows" FROM "User"
UNION ALL SELECT 'Account', count(*) FROM "Account"
UNION ALL SELECT 'Session', count(*) FROM "Session"
UNION ALL SELECT 'LeagueConnection', count(*) FROM "LeagueConnection"
UNION ALL SELECT 'ChatConversation', count(*) FROM "ChatConversation"
UNION ALL SELECT 'ChatMessage', count(*) FROM "ChatMessage"
UNION ALL SELECT 'VerificationToken', count(*) FROM "VerificationToken"
UNION ALL SELECT 'EmailVerificationChallenge', count(*) FROM "EmailVerificationChallenge"
UNION ALL SELECT 'ChatRateLimit', count(*) FROM "ChatRateLimit"
UNION ALL SELECT 'ApiRateLimit', count(*) FROM "ApiRateLimit"
UNION ALL SELECT 'ChatUsage', count(*) FROM "ChatUsage"
UNION ALL SELECT 'AnalyticsEvent', count(*) FROM "AnalyticsEvent"
UNION ALL SELECT 'ActiveDay', count(*) FROM "ActiveDay"
UNION ALL SELECT 'EspnLeague', count(*) FROM "EspnLeague"
UNION ALL SELECT 'EspnSeason', count(*) FROM "EspnSeason"
UNION ALL SELECT 'EspnMember', count(*) FROM "EspnMember"
UNION ALL SELECT 'EspnHistoryPlayer', count(*) FROM "EspnHistoryPlayer"
UNION ALL SELECT 'EspnRawResponse', count(*) FROM "EspnRawResponse"
UNION ALL SELECT 'PlayerWeekStat (league-scoped)', count(*) FROM "PlayerWeekStat" WHERE "leagueId" <> ''
UNION ALL SELECT 'PlayerTrendSnapshot (league-scoped)', count(*) FROM "PlayerTrendSnapshot" WHERE "leagueId" <> ''
UNION ALL SELECT 'KEPT: Player', count(*) FROM "Player"
UNION ALL SELECT 'KEPT: PlayerWeekStat (public)', count(*) FROM "PlayerWeekStat" WHERE "leagueId" = ''
UNION ALL SELECT 'KEPT: PlayerTrendSnapshot (public)', count(*) FROM "PlayerTrendSnapshot" WHERE "leagueId" = ''
UNION ALL SELECT 'KEPT: PlayerPoolSnapshot', count(*) FROM "PlayerPoolSnapshot"
-- Safety net: any table this script doesn't know shows up here. If you see an
-- "UNKNOWN TABLE" row, stop and ask before running BLOCK 2.
UNION ALL SELECT 'UNKNOWN TABLE: ' || table_name, 0
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  AND table_name NOT IN (
    'User','Account','Session','VerificationToken','EmailVerificationChallenge',
    'LeagueConnection','Player','PlayerWeekStat','PlayerTrendSnapshot','DefenseWeekAllow',
    'EspnLeague','EspnSeason','EspnMember','EspnTeam','EspnTeamOwner','EspnHistoryPlayer',
    'EspnMatchup','EspnRosterSlot','EspnDraftPick','EspnTransaction','EspnSeasonChampion',
    'EspnTrade','EspnMemberRecord','EspnRawResponse','DataIssue','ChatConversation',
    'ChatMessage','ChatRateLimit','ApiRateLimit','ChatUsage','AnalyticsEvent','ActiveDay',
    'PlayerPoolSnapshot','_prisma_migrations'
  );


-- ================= BLOCK 2: DELETE (IRREVERSIBLE, re-runnable) =================
DELETE FROM "User";                  -- also removes Account, Session, LeagueConnection, ChatConversation, ChatMessage
DELETE FROM "VerificationToken";
DELETE FROM "EmailVerificationChallenge";
DELETE FROM "ChatRateLimit";
DELETE FROM "ApiRateLimit";
DELETE FROM "ChatUsage";
DELETE FROM "AnalyticsEvent";
DELETE FROM "ActiveDay";
DELETE FROM "EspnLeague";            -- also removes seasons, members, teams, matchups, rosters, drafts, trades, records
DELETE FROM "EspnHistoryPlayer";
DELETE FROM "EspnRawResponse";
DELETE FROM "PlayerWeekStat" WHERE "leagueId" <> '';
DELETE FROM "PlayerTrendSnapshot" WHERE "leagueId" <> '';
