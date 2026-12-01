-- A login made by an invite or the shared sign-up link is signed in on the spot (src/lib/portal/invites.ts), but
-- until now that first sign-in wasn't recorded, so job emails (src/lib/portal/job-emails.ts) waited for a second
-- one. Logins made that way get their creation time as the first sign-in. Only those carry `via` on their
-- ACCOUNT_CREATED row (accounts-core.ts createPortalAccountIn); a staff-made login has none, and a contact never has a
-- second login. A partner's password reset since (mustChangePassword) doesn't matter: they signed in when they joined,
-- and a reset never makes a contractor quiet again. Data only, and run twice it changes nothing.
UPDATE "PortalAccount" a
SET "lastSignInAt" = a."createdAt"
WHERE a."lastSignInAt" IS NULL
  AND EXISTS (
    SELECT 1 FROM "SecurityEvent" e
    WHERE e."contactId" = a."contactId"
      AND e."kind" = 'ACCOUNT_CREATED'
      AND e."data"->>'via' IN ('invite', 'link')
  );
