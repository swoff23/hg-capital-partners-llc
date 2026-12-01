import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { makeClient } from "@/lib/db-client";
import { scratchRows } from "@/lib/scratch-rows";
import { createPortalAccountIn, recordJoinSignInIn } from "./accounts-core";
import { JOB_EMAIL_SELECT, jobEmailState } from "./job-emails";

/**
 * Joining with an invite or the shared sign-up link counts as the first
 * sign-in (accounts-core.ts recordJoinSignInIn), so job emails start at once
 * (job-emails.ts), and the migration that gives logins made that way before
 * the fix their first sign-in.
 *
 * `npm test` skips it unless HG_SCRATCH_DATABASE_URL names a local scratch
 * database (its name must contain "scratch") with the migrations applied; it
 * deletes its rows when it finishes (scratch-rows.ts).
 */

const URL_ENV = process.env.HG_SCRATCH_DATABASE_URL ?? "";

function isLocalScratch(raw: string): boolean {
  try {
    const url = new URL(raw);
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) && /^\/[a-z0-9_]*scratch[a-z0-9_]*$/.test(url.pathname);
  } catch {
    return false;
  }
}

const skip = isLocalScratch(URL_ENV) ? false : "set HG_SCRATCH_DATABASE_URL to a local scratch database to run this";
const timeout = 30_000;

const BACKFILL = join(process.cwd(), "prisma/migrations/20261201120000_invited_logins_signed_in/migration.sql");

let prisma: PrismaClient;
const made = scratchRows(() => prisma);
let run: string;

before(async () => {
  if (skip) return;
  prisma = makeClient({ DATABASE_URL: URL_ENV });
  await made.takeTurn(URL_ENV);
  run = randomUUID().slice(0, 8);
});

after(async () => {
  if (skip) return;
  await made.remove();
  await prisma.$disconnect();
});

const emailOf = (name: string) => `${name.toLowerCase().replace(/\s+/g, "-")}-${run}@example.test`;

for (const by of ["invite", "link"] as const) {
  test(`joining with ${by === "invite" ? "an invite" : "the sign-up link"} is a first sign-in, so job emails go`, { skip, timeout }, async () => {
    const contact = await made.contact({ fullName: `Mike ${by}` });
    const accountId = await prisma.$transaction(async (tx) => {
      const account = await createPortalAccountIn(tx, contact.id, emailOf(`mike ${by}`), "scrypt$x", null, { chosenPassword: true, via: by });
      await recordJoinSignInIn(tx, account.id, contact.id, "ip-hash", by);
      return account.id;
    });
    const account = await prisma.portalAccount.findUniqueOrThrow({ where: { id: accountId }, select: JOB_EMAIL_SELECT });
    assert.ok(account.lastSignInAt, "the first sign-in is recorded");
    assert.equal(jobEmailState(account), "on");
    const signIns = await prisma.securityEvent.findMany({ where: { contactId: contact.id, kind: "SIGN_IN_OK" }, select: { data: true, ipHash: true } });
    assert.deepEqual(signIns, [{ data: { by }, ipHash: "ip-hash" }]);
  });
}

test("the migration gives logins made by an invite or the link their first sign-in, and nobody else", { skip, timeout }, async () => {
  const createdAt = new Date("2026-11-20T15:00:00Z");
  const signedIn = new Date("2026-11-25T15:00:00Z");
  async function login(name: string, opts: { via?: "invite" | "link"; startingPassword?: boolean; lastSignInAt?: Date }) {
    const contact = await made.contact({ fullName: name });
    const account = await prisma.portalAccount.create({
      data: {
        contactId: contact.id,
        email: emailOf(name),
        passwordHash: "scrypt$x",
        mustChangePassword: opts.startingPassword ?? false,
        lastSignInAt: opts.lastSignInAt ?? null,
        createdAt,
      },
    });
    await prisma.securityEvent.create({ data: { kind: "ACCOUNT_CREATED", contactId: contact.id, data: opts.via ? { via: opts.via } : {} } });
    return account.id;
  }
  const invited = await login("Invited Ian", { via: "invite" });
  const linked = await login("Linked Lou", { via: "link" });
  const staffMade = await login("Staff Sam", { startingPassword: true });
  const staffChanged = await login("Changed Cam", {});
  const signedInAlready = await login("Signed Sid", { via: "invite", lastSignInAt: signedIn });
  // Joined by invite, then a partner reset the password: they still signed in when they joined.
  const resetSince = await login("Reset Ria", { via: "invite", startingPassword: true });

  const sql = readFileSync(BACKFILL, "utf8");
  await prisma.$executeRawUnsafe(sql);
  await prisma.$executeRawUnsafe(sql);

  const read = async (id: string) => (await prisma.portalAccount.findUniqueOrThrow({ where: { id }, select: { lastSignInAt: true } })).lastSignInAt;
  assert.deepEqual(await read(invited), createdAt);
  assert.deepEqual(await read(linked), createdAt);
  assert.equal(await read(staffMade), null, "a staff-made login on its starting password waits for a real sign-in");
  assert.equal(await read(staffChanged), null, "made by staff, even with the password changed since, so not this migration's to touch");
  assert.deepEqual(await read(signedInAlready), signedIn, "a recorded sign-in stays as it was");
  assert.deepEqual(await read(resetSince), createdAt, "a reset since doesn't make them quiet");
});
