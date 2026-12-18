import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { todayYmdEastern, ymdToDate } from "../../src/lib/dates";
import { hashPassword } from "../../src/lib/password";
import { goneJobStreet } from "../../src/lib/portal/gone-job-text";
import { generateStartingPassword, hashToken, newToken, residentLinkToken, signupLinkToken } from "../../src/lib/portal/tokens";
import { addDaysYmd } from "../../src/lib/quick-dates";
import { signSessionToken } from "../../src/lib/session-token";
import * as core from "../../src/lib/tasks/core";
import * as draws from "../../src/lib/draws/core";
import * as invoices from "../../src/lib/invoices/core";
import * as specs from "../../src/lib/specs/core";
import type { InvoiceFileMeta } from "../../src/lib/invoices/core";
import { forgetInvoiceEmails } from "../../src/lib/invoices/notify";
import { rentableUnitLabels } from "../../src/lib/property-types";
import * as waitlist from "../../src/lib/waitlist/core";
import { readSignUp } from "../../src/lib/waitlist/fields";
import { PORTAL_FIXTURE_EMAIL, ROUTE_SESSION_OVERRIDE, SAMPLE_PARAMS, TODO_FIXTURE_MARK, listRoutes } from "./routes";

/**
 * Runs once before any test: looks up a real row for every dynamic route,
 * signs a session cookie for the first local user who can sign in (using the
 * throwaway SESSION_SECRET playwright.config.ts handed this run's server),
 * and seeds two fixture contractor logins for the (portal) pages. All of it
 * reaches the test workers through process.env.
 *
 * Staff data is otherwise read; the writes are fixtures, each made once and
 * reused. The portal fixtures: for each, a Contact, its PortalAccount and a
 * fresh PortalSession, reused across runs by email, plus one job assigned to
 * the "portal" contractor. A DB with no open rehab also gets one, so
 * /draws/[id] has a page to load. A DB with no coming-soon listing gets two
 * on the sample property page, one with two sign-ups, so Rentals, the
 * listing row and its Waiting section render with them. Like
 * `npm run db:dev-passwords`, it refuses anything but a localhost
 * DATABASE_URL.
 *
 *  - "portal": a contractor who has chosen a password, for every /p page,
 *    with a job of its own so My jobs and the job page render with data.
 *  - "portal-setup": one who came in by an invite and is partway through
 *    setup, for /p/setup.
 *  - "portal-welcome": one still on a starting password, for
 *    /p/welcome/password, which sends anyone else on to /p.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DAY_MS = 24 * 60 * 60 * 1000;

interface PortalFixture {
  email: string;
  name: string;
  mustChangePassword: boolean;
}

const PORTAL_FIXTURE: PortalFixture = {
  email: PORTAL_FIXTURE_EMAIL,
  name: "Device Check Contractor",
  mustChangePassword: false,
};
const PORTAL_WELCOME_FIXTURE: PortalFixture = {
  email: "device-check-welcome@hg.localhost",
  name: "Device Check Newcomer",
  mustChangePassword: true,
};
/** Someone who came in by an invite and is partway through setup, for /p/setup and the card above My jobs. */
const PORTAL_SETUP_FIXTURE: PortalFixture = {
  email: "device-check-setup@hg.localhost",
  name: "Device Check Signup",
  mustChangePassword: false,
};

function assertLocalDb(): void {
  // @prisma/client has loaded .env by the time this runs.
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is unset, so the portal fixture can't be seeded. Is .env filled in?");
  if (process.env.VERCEL_ENV) throw new Error("Refusing to seed the portal fixture: VERCEL_ENV is set.");
  const host = new URL(raw).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to seed the portal fixture: DATABASE_URL host is ${host}, not localhost.`);
  }
}

/** Create or reuse a fixture contractor, put it back in its expected state, and mint a session token. */
async function seedPortalFixture(db: PrismaClient, fixture: PortalFixture): Promise<{ token: string; contactId: string }> {
  assertLocalDb();
  let account = await db.portalAccount.findUnique({ where: { email: fixture.email }, select: { id: true, contactId: true } });
  if (!account) {
    const contact = await db.contact.create({
      data: { fullName: fixture.name, comments: "Fixture for npm run test:devices. Safe to delete locally." },
      select: { id: true },
    });
    account = await db.portalAccount.create({
      data: {
        contactId: contact.id,
        email: fixture.email,
        // Nobody signs in with it; the session below is the way in.
        passwordHash: await hashPassword(generateStartingPassword()),
        mustChangePassword: fixture.mustChangePassword,
      },
      select: { id: true, contactId: true },
    });
  }

  const token = newToken();
  await db.$transaction([
    db.contact.update({ where: { id: account.contactId }, data: { active: true } }),
    db.portalAccount.update({
      where: { id: account.id },
      // One who has chosen a password has signed in, so HG's changes would email them; the newcomer never has, so
      // theirs wouldn't (docs/specs/contractor-email-switch.md).
      data: { status: "ACTIVE", mustChangePassword: fixture.mustChangePassword, ...(fixture.mustChangePassword ? { lastSignInAt: null } : { lastSignInAt: new Date() }) },
    }),
    // One live session per run; earlier runs' rows are cleared.
    db.portalSession.deleteMany({ where: { accountId: account.id } }),
    db.portalSession.create({
      data: {
        accountId: account.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + DAY_MS),
        userAgent: "tests/devices",
      },
    }),
  ]);
  return { token, contactId: account.contactId };
}

/** A live shared sign-up link, so /join/[token] has a token to open (routes.ts rebuilds it from the row). */
async function seedSignupLink(db: PrismaClient): Promise<void> {
  assertLocalDb();
  const live = await db.portalInvite.findFirst({ where: { shared: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true } });
  if (live) return;
  const id = crypto.randomUUID().replace(/-/g, "");
  const token = signupLinkToken(id, process.env.DEVICE_SESSION_SECRET!);
  await db.portalInvite.create({ data: { id, shared: true, tokenHash: hashToken(token) } });
}

/** The resident link the device check opens (docs/specs/maintenance-requests.md): a fixed row, its token rebuilt under the check's own secret. */
export const DEVICE_RESIDENT_LINK_ID = "devicecheckresidentlink";

/**
 * A live request link and one open request on it, so /r/[token], its form and
 * /r/[token]/[requestId] render with real parts: the first lease that isn't
 * past, its first tenant, and a request with a note and the let-us-in and pets
 * answers. The link's hash is set again every run, since each run has its own
 * SESSION_SECRET. Rows only, through core.createTask, so nothing is emailed.
 */
async function seedResidentFixture(db: PrismaClient): Promise<void> {
  assertLocalDb();
  const today = new Date();
  const lease = await db.lease.findFirst({
    where: { OR: [{ movesOut: null }, { movesOut: { gt: today } }], tenants: { some: {} } },
    orderBy: { createdAt: "asc" },
    select: { id: true, propertyId: true, unitLabel: true, tenants: { select: { tenant: { select: { id: true, fullName: true } } }, orderBy: { position: "asc" }, take: 1 } },
  });
  const tenant = lease?.tenants[0]?.tenant;
  if (!lease || !tenant) return;
  const tokenHash = hashToken(residentLinkToken(DEVICE_RESIDENT_LINK_ID, process.env.DEVICE_SESSION_SECRET!));
  await db.residentLink.upsert({
    where: { id: DEVICE_RESIDENT_LINK_ID },
    create: { id: DEVICE_RESIDENT_LINK_ID, tenantId: tenant.id, leaseId: lease.id, tokenHash },
    update: { tenantId: tenant.id, leaseId: lease.id, tokenHash, revokedAt: null },
  });
  if (await db.residentRequest.findFirst({ where: { leaseId: lease.id, task: { status: "OPEN" } }, select: { id: true } })) return;
  await db.$transaction(async (tx) => {
    const p: core.Principal = { kind: "system", label: `${tenant.fullName} (resident)` };
    const task = await core.createTask(tx, { title: "Kitchen sink leaks", description: "Water under the sink when the dishwasher runs.", propertyId: lease.propertyId, unitLabel: lease.unitLabel }, p);
    await tx.residentRequest.create({
      data: { taskId: task.id, leaseId: lease.id, tenantId: tenant.id, tenantName: tenant.fullName, whatsWrong: task.title, details: task.description, letUsIn: true, pets: true, petsNote: "A cat" },
    });
  });
}

/** The fixture job's actor: a system writer, so seeding it never queues an email. */
const FIXTURE_WRITER: core.Principal = { kind: "system", label: "Device check" };

/**
 * One job for the "portal" fixture contractor, so /p shows a card and
 * /p/jobs/[id] renders with real parts: a property and unit with a lockbox
 * code when the local DB has one, notes, a checklist and two Shared updates.
 * Written through src/lib/tasks/core.ts like any task (assignment brings the
 * ASSIGNEE access row). Found again by its assignee, and put back to In
 * progress with live access on every run.
 */
async function seedPortalJob(db: PrismaClient, contactId: string): Promise<void> {
  assertLocalDb();
  const existing = await db.task.findFirst({
    // Never the To do fixture (seedPortalTodoJob), whichever was made first.
    where: { assigneeContactId: contactId, OR: [{ description: null }, { description: { not: { endsWith: TODO_FIXTURE_MARK } } }] },
    select: { id: true, status: true },
    orderBy: { createdAt: "asc" },
  });
  if (existing) {
    await db.$transaction(async (tx) => {
      await core.grantAssigneeAccess(tx, existing.id, contactId, FIXTURE_WRITER, new Date());
      if (existing.status !== "IN_PROGRESS") await core.setStatus(tx, existing.id, "IN_PROGRESS", FIXTURE_WRITER);
    });
    return;
  }

  // A property with a unit that has a lockbox code, so the lockbox card shows.
  const properties = await db.property.findMany({ select: { id: true, units: true }, orderBy: { createdAt: "asc" }, take: 100 });
  let propertyId: string | null = null;
  let unitLabel: string | null = null;
  for (const p of properties) {
    const units = Array.isArray(p.units) ? (p.units as { label?: unknown; lockboxCode?: unknown }[]) : [];
    const unit = units.find((u) => typeof u?.label === "string" && u.label.trim() && typeof u.lockboxCode === "string" && u.lockboxCode.trim());
    if (unit) {
      propertyId = p.id;
      unitLabel = (unit.label as string).trim();
      break;
    }
  }

  await db.$transaction(async (tx) => {
    const task = await core.createTask(
      tx,
      {
        title: "Cabinet install",
        description: "Hang the uppers first and check they're level before the lowers go in. Fixture for npm run test:devices.",
        propertyId,
        unitLabel,
        dueDate: addDaysYmd(todayYmdEastern(), 3),
        assignee: { contactId },
      },
      FIXTURE_WRITER,
    );
    for (const title of ["Uppers", "Lowers", "Crown molding", "Hardware"]) await core.addChecklistItem(tx, task.id, title, FIXTURE_WRITER);
    await core.addComment(tx, task.id, { body: "Doors arrive Thursday.", visibility: "SHARED" }, FIXTURE_WRITER);
    await core.setStatus(tx, task.id, "IN_PROGRESS", FIXTURE_WRITER);
  });
}

/**
 * A second job for the "portal" fixture contractor, kept at To do with no scheduled day on every run, so the job
 * page's first state is swept too (docs/specs/contractor-scheduled-date.md sections 10 to 12): the Schedule step as
 * the current one, the card's "Not set" with its Schedule link, and the bar of camera, Start job and Schedule; and
 * My jobs shows a "Not scheduled" row. Found by the marker at the end of its notes, on the In progress job's
 * property and unit so Getting in has the same parts. Written through src/lib/tasks/core.ts by the fixture writer,
 * so nothing is emailed.
 */
async function seedPortalTodoJob(db: PrismaClient, contactId: string): Promise<void> {
  assertLocalDb();
  const existing = await db.task.findFirst({
    where: { description: { endsWith: TODO_FIXTURE_MARK } },
    select: { id: true, status: true, scheduledFor: true, assigneeContactId: true },
    orderBy: { createdAt: "asc" },
  });
  if (existing) {
    await db.$transaction(async (tx) => {
      if (existing.status !== "OPEN") await core.setStatus(tx, existing.id, "OPEN", FIXTURE_WRITER, { scheduledFor: null });
      // A day left on a To do row (a reopen keeps it) is cleared here, local only, since no status move clears it.
      await tx.task.update({ where: { id: existing.id }, data: { scheduledFor: null } });
      // A reopen from Done or Canceled starts a job unassigned: give it back.
      const now = await tx.task.findUniqueOrThrow({ where: { id: existing.id }, select: { assigneeContactId: true } });
      if (now.assigneeContactId !== contactId) await core.patchTask(tx, existing.id, { assignee: { contactId } }, FIXTURE_WRITER);
      await core.grantAssigneeAccess(tx, existing.id, contactId, FIXTURE_WRITER, new Date());
    });
    return;
  }
  const first = await db.task.findFirst({
    where: { assigneeContactId: contactId, description: { not: { endsWith: TODO_FIXTURE_MARK } } },
    select: { propertyId: true, unitLabel: true },
    orderBy: { createdAt: "asc" },
  });
  await db.$transaction(async (tx) => {
    const task = await core.createTask(
      tx,
      {
        title: "Paint the porch rail",
        description: `Scrape, prime and two coats on the front rail. ${TODO_FIXTURE_MARK}`,
        propertyId: first?.propertyId ?? null,
        unitLabel: first?.unitLabel ?? null,
        dueDate: addDaysYmd(todayYmdEastern(), 5),
        assignee: { contactId },
      },
      FIXTURE_WRITER,
    );
    for (const title of ["Scrape", "Prime", "Two coats"]) await core.addChecklistItem(tx, task.id, title, FIXTURE_WRITER);
  });
}

/**
 * Two link sessions on the To do job, as a job email and a crew text start them (src/app/j/[token]/route.ts):
 * one from the contractor's own email link, for /login's Welcome back, and one from a Share with crew link, for
 * the job page a crew member sees (no way back to My jobs). Each run's links replace the last run's, and
 * seedPortalFixture has already cleared the account's sessions. Rows only: no link is ever opened by URL here.
 */
async function seedLinkSessions(db: PrismaClient, contactId: string): Promise<{ email: string; crew: string } | null> {
  assertLocalDb();
  const job = await db.task.findFirst({ where: { description: { endsWith: TODO_FIXTURE_MARK } }, select: { id: true } });
  const account = await db.portalAccount.findUnique({ where: { contactId }, select: { id: true } });
  if (!job || !account) return null;
  await db.jobLink.deleteMany({ where: { taskId: job.id, contactId, kind: { in: ["EMAIL", "CREW"] } } });
  const tokens = { email: newToken(), crew: newToken() };
  for (const kind of ["EMAIL", "CREW"] as const) {
    const link = await db.jobLink.create({ data: { tokenHash: hashToken(newToken()), kind, taskId: job.id, contactId } });
    await db.portalSession.create({
      data: {
        accountId: account.id,
        tokenHash: hashToken(kind === "EMAIL" ? tokens.email : tokens.crew),
        expiresAt: new Date(Date.now() + DAY_MS),
        userAgent: "tests/devices",
        onlyTaskId: job.id,
        jobLinkId: link.id,
      },
    });
  }
  return tokens;
}

/**
 * The crew's verdict screens for a deleted job (docs/specs/emails-redesign.md, Q7): one note under a crew link's token,
 * for /j/[token]/gone, and one under a crew session's cookie, for /j/gone. Notes only, with the To do fixture job's
 * title and street, as deleteTask keeps them (src/lib/portal/gone-crew-jobs.ts), so no job is deleted to make them and
 * no job, link or session has to exist. Each run writes fresh tokens; an earlier run's notes run out a day later and
 * go with the other expired ones here, as a delete purges them.
 */
export async function seedGoneCrewJobs(db: PrismaClient): Promise<{ link: string; session: string } | null> {
  assertLocalDb();
  const job = await db.task.findFirst({
    where: { description: { endsWith: TODO_FIXTURE_MARK } },
    select: { title: true, unitLabel: true, property: { select: { address: true } } },
  });
  if (!job) return null;
  const now = new Date();
  const note = { title: job.title, street: goneJobStreet(job.property?.address ?? null, job.unitLabel), deletedAt: now, expiresAt: new Date(now.getTime() + DAY_MS) };
  const tokens = { link: newToken(), session: newToken() };
  await db.$transaction([
    db.goneCrewJob.deleteMany({ where: { expiresAt: { lte: now } } }),
    db.goneCrewJob.create({ data: { ...note, tokenHash: hashToken(tokens.link), kind: "LINK" } }),
    db.goneCrewJob.create({ data: { ...note, tokenHash: hashToken(tokens.session), kind: "SESSION" } }),
  ]);
  return tokens;
}

/**
 * One open rehab when the local DB has none (docs/specs/rehab-draws.md), so /draws and /draws/[id] render
 * with a budget, a draw at the lender and a draft. Written through src/lib/draws/core.ts like any rehab.
 * A DB that already has an open rehab is left alone.
 */
async function seedRehabFixture(db: PrismaClient): Promise<void> {
  if ((await db.rehab.count({ where: { doneAt: null } })) > 0) return;
  assertLocalDb();
  const property = await db.property.findFirst({ where: { archivedAt: null, rehabs: { none: {} } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!property) return;
  const { id } = await draws.createRehab(db, { propertyId: property.id, holdback: 40000, lender: "Vontive" }, null);
  await draws.patchRehab(db, id, { notes: "Fixture for npm run test:devices. Safe to delete locally." });
  const lines = [];
  for (const [name, original] of [["Demo", 12000], ["Electrical (Rough)", 16000], ["Kitchen Cabinets", 9500]] as const) {
    lines.push(await draws.addLine(db, id, { unit: null, name, original, changeOrder: 0 }));
  }
  await draws.setDraftAmount(db, lines[0].id, 12000);
  const sent = await draws.sendDraft(db, id, todayYmdEastern());
  await draws.updateDraw(db, sent.drawId, { stage: "INSPECTION" }, todayYmdEastern());
  await draws.setDraftAmount(db, lines[1].id, 6000);
}

/**
 * One spec when the local DB has none (docs/specs/deal-specs.md), on the first deal not yet Closed, so
 * /deals/[id]/spec renders with priced categories, an optional line, a timeline and an added row, and /s/[token]
 * with the scope. Written through src/lib/specs/core.ts like any spec. A DB with a spec is left alone.
 */
async function seedSpecFixture(db: PrismaClient): Promise<void> {
  if ((await db.spec.count()) > 0) return;
  assertLocalDb();
  const deal = await db.deal.findFirst({ where: { status: { not: "CLOSED!" } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  if (!deal) return;
  const { id } = await specs.ensureSpec(db, deal.id, null);
  const cat = async (key: string) => (await db.specCategory.findUniqueOrThrow({ where: { key }, select: { id: true } })).id;
  const add = (key: string, text: string, price: number | null, optional = false) => cat(key).then((c) => specs.addLine(db, id, c, { text, price, optional }, null));
  await add("framing & demolition", "Remove the back porch and haul away", 3000);
  await add("plumbing", "New water heater", 2400);
  await add("plumbing", "Replace the kitchen drain line", 1200);
  await add("electric", "Update the panel to 200 amps", 4800);
  await add("paint", "Whole interior, two coats", null);
  await specs.setSectionPrice(db, id, await cat("paint"), 6000, null);
  await add("flooring & tile", "Tile the upstairs bath floor", 1200, true);
  const rows = await db.specRow.findMany({ where: { specId: id }, select: { id: true } });
  for (const [i, r] of rows.entries()) await specs.patchRow(db, r.id, { days: [3, 5, 4, 6, 2][i % 5] }, null);
  const extra = await specs.addRow(db, id, "Tenant acquisition", null);
  await specs.patchRow(db, extra.id, { days: 14 }, null);
  await specs.setLink(db, id, true);
}

/** A made-up PDF record for a fixture invoice. No blob is behind it, so nothing here ever fetches it. */
function fixtureInvoiceFile(folder: string, name: string): InvoiceFileMeta {
  return {
    url: `https://fixture.private.blob.vercel-storage.com/${folder}${name}.pdf`,
    pathname: `${folder}${name}.pdf`,
    filename: `${name.replace(/-/g, " ")}.pdf`,
    size: 48_000,
    contentType: "application/pdf",
    sha256: crypto.createHash("sha256").update(`${folder}${name}`).digest("hex"),
  };
}

/**
 * Invoices when the local DB has none (docs/contractor-invoices-plan.md), so /invoices, /invoices/new,
 * /invoices/[id] and the portal's /p/invoices render with real rows: To review with a Possible duplicate, one
 * emailed with nobody matched ("Who's this from?"), one To pay, one Paid, and a portal invoice for the fixture
 * contractor on a Done job of theirs. Written through src/lib/invoices/core.ts like any invoice, by a staff actor
 * labeled "Device check" and the email's system actor; the partners' and the contractor's queued email lines are
 * then taken off, so running this sends nothing. A DB that already has an invoice is left alone.
 */
async function seedInvoiceFixtures(db: PrismaClient, portalContactId: string): Promise<void> {
  if ((await db.invoice.count()) > 0) return;
  assertLocalDb();
  const partner = await db.user.findFirst({ where: { passwordHash: { not: null } }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!partner) return;
  const staff: invoices.Staff = { kind: "staff", userId: partner.id, label: "Device check" };
  const today = todayYmdEastern();
  const other = await db.contact.findFirst({ where: { active: true, archivedAt: null, id: { not: portalContactId } }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const contactId = other?.id ?? portalContactId;

  const ids: string[] = [];
  const staffInvoice = async (input: invoices.StaffInvoiceInput) => {
    const { id } = await invoices.createStaffInvoice(db, input, staff, today);
    ids.push(id);
    return id;
  };

  // To review, with a Possible duplicate: the same contractor and number twice.
  await staffInvoice({ contactId, invoiceNumber: "1043", totalCents: 128_500, note: "Fixture for npm run test:devices." });
  await staffInvoice({ contactId, invoiceNumber: "#1043", totalCents: 128_500 });
  // To review, emailed, with nobody matched: "Who's this from?".
  const email = await db.inboundEmail.create({
    data: {
      resendId: `device-check-${crypto.randomUUID()}`,
      localPart: "invoices",
      from: "pat@outlawcarpentry.hg.localhost",
      fromLine: "Pat Outlaw <pat@outlawcarpentry.hg.localhost>",
      subject: "Invoice for the porch rail",
      receivedAt: new Date(),
      text: "Hi, the invoice for the porch rail is attached. Total is $640. Thanks, Pat",
    },
  });
  ids.push((await invoices.createEmailInvoice(db, { inboundEmailId: email.id, contactId: null, files: [] }, invoices.systemActor("pat@outlawcarpentry.hg.localhost"))).id);
  // To pay, and Paid.
  const toPay = await staffInvoice({ contactId, invoiceNumber: "2210", totalCents: 54_000 });
  await invoices.approveInvoice(db, toPay, staff);
  const paid = await staffInvoice({ contactId, invoiceNumber: "2188", totalCents: 91_250 });
  await invoices.approveInvoice(db, paid, staff);
  await invoices.markPaid(db, paid, { paidOn: today, method: "CHECK", note: "1042" }, staff);

  // A portal invoice on a Done job the fixture contractor has access to: a second job, so the first stays In progress.
  const job = await db.$transaction(async (tx) => {
    const task = await core.createTask(tx, { title: "Porch rail repair", dueDate: addDaysYmd(today, -2), assignee: { contactId: portalContactId } }, FIXTURE_WRITER);
    await core.setStatus(tx, task.id, "DONE", FIXTURE_WRITER);
    return task;
  });
  const contractor: invoices.Contractor = { kind: "contractor", contactId: portalContactId, label: PORTAL_FIXTURE.name };
  const sent = await invoices.createPortalInvoice(
    db,
    { stagedOn: job.id, taskIds: [job.id], invoiceNumber: "PR-7", totalCents: 64_000, files: [fixtureInvoiceFile(`invoice-sends/${job.id}/${portalContactId}/`, "porch-rail-invoice")] },
    contractor,
    today,
  );
  ids.push(sent.id);

  // The email lines the writes above queued for partners and the contractor: nothing about a fixture is ever sent.
  await forgetInvoiceEmails(db, ids);
}

/** The sign-ups on the dated fixture listing: hg.localhost addresses, one with a phone. */
const COMING_SOON_SIGN_UPS = [
  { firstName: "Dana", email: "device-check-dana@hg.localhost", phone: "716-555-0142" },
  { firstName: "Sam", email: "device-check-sam@hg.localhost", phone: "" },
];

/**
 * Two coming-soon listings on the property the property page samples (routes.ts SAMPLE_PARAMS), when the local DB
 * has none at a live property (docs/specs/coming-soon.md 6): one dated next month, with a rent and a Zillow link,
 * and one with no date, rent or photos. The first gets two sign-ups through src/lib/waitlist/core.ts like any
 * Notify me. A DB that already has a coming-soon listing is left alone, so it can run twice.
 */
async function seedComingSoonFixture(db: PrismaClient): Promise<void> {
  assertLocalDb();
  if ((await db.listing.count({ where: { status: "COMING_SOON", property: { archivedAt: null } } })) > 0) return;
  const sample = await SAMPLE_PARAMS["properties/[id]"](db);
  const property = sample && (await db.property.findFirst({ where: { id: sample.id, archivedAt: null }, select: { id: true, units: true } }));
  if (!property) return;
  const units = rentableUnitLabels(property.units);
  // The 1st of next month, so the pill reads "Coming in" that month.
  const [y, m] = todayYmdEastern().split("-").map(Number);
  const nextMonth = ymdToDate(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, "0")}-01`);
  const dated = await db.listing.create({
    data: {
      propertyId: property.id,
      unitLabel: units[0] ?? "Unit",
      status: "COMING_SOON",
      availableDate: nextMonth,
      rent: 1450,
      beds: "2",
      baths: "1",
      zillowUrl: "https://www.zillow.com/buffalo-ny/rentals/",
    },
    select: { id: true },
  });
  await db.listing.create({ data: { propertyId: property.id, unitLabel: units[1] ?? units[0] ?? "Unit", status: "COMING_SOON" } });
  for (const input of COMING_SOON_SIGN_UPS) {
    const read = readSignUp(input);
    if (!read.ok) throw new Error(`The coming-soon fixture's sign-up for ${input.firstName} doesn't read: ${Object.values(read.problems).join(" ")}`);
    await waitlist.join(db, dated.id, read.data);
  }
}

/**
 * Two drafts from Claude for the signed-in partner, so /tasks shows My drafts
 * with its heading buttons and row buttons at every size, and Home shows the
 * "Drafts from Claude" row (docs/specs/tasks-from-claude.md 6.3). Saved the
 * way the connector saves them; the same batch key again adds nothing, so
 * every run after the first reuses them unless they were added or discarded.
 * One goes to the fixture contractor, so its row and banner name who hears, and
 * its page is the second sample for /tasks/[id] (routes.ts EXTRA_PAGES). A draft
 * a person discarded doesn't count: it is gone from every screen.
 */
async function seedDraftFixture(db: PrismaClient, userEmail: string, contactId: string): Promise<void> {
  assertLocalDb();
  const user = await db.user.findUnique({ where: { email: userEmail }, select: { id: true, name: true } });
  if (!user) return;
  if ((await db.task.count({ where: { status: "DRAFT", discardedAt: null, createdByUserId: user.id } })) > 0) return;
  const property = await db.property.findFirst({ where: { archivedAt: null }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const writer: core.Principal = { kind: "staff", userId: user.id, label: user.name ?? "Device check" };
  const batchKey = `device-check-${Date.now()}`;
  await db.$transaction(async (tx) => {
    await core.createTask(
      tx,
      { title: "Fix gutters pulling off the back", description: "Gutters are pulling off the back. Get out there before the rain.", propertyId: property?.id ?? null, assignee: { contactId }, dueDate: addDaysYmd(todayYmdEastern(), 7), draft: { batchKey, index: 0 } },
      writer,
    );
    await core.createTask(tx, { title: "Call the city about the permit", draft: { batchKey, index: 1 } }, writer);
  });
}

export default async function setup() {
  // A renamed page would otherwise leave its override behind, and the page
  // would quietly load with the default session.
  const patterns = new Set(listRoutes().map((r) => r.pattern));
  const staleOverrides = Object.keys(ROUTE_SESSION_OVERRIDE).filter((p) => !patterns.has(p));
  if (staleOverrides.length) {
    throw new Error(`ROUTE_SESSION_OVERRIDE in tests/devices/routes.ts names pages that don't exist: ${staleOverrides.join(", ")}`);
  }

  const db = new PrismaClient();
  try {
    const user = await db.user.findFirst({
      where: { passwordHash: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { email: true },
    });
    if (!user) {
      throw new Error("No local user can sign in. Run `npm run db:dev-passwords` (README, Local development).");
    }
    process.env.DEVICE_SESSION_TOKEN = signSessionToken(user.email, {
      secret: process.env.DEVICE_SESSION_SECRET!,
      now: Date.now(),
      ttlMs: DAY_MS,
    });
    const portal = await seedPortalFixture(db, PORTAL_FIXTURE);
    await seedPortalJob(db, portal.contactId);
    await seedPortalTodoJob(db, portal.contactId);
    process.env.DEVICE_PORTAL_TOKEN = portal.token;
    const links = await seedLinkSessions(db, portal.contactId);
    process.env.DEVICE_PORTAL_EMAIL_LINK_TOKEN = links?.email ?? "";
    process.env.DEVICE_PORTAL_CREW_LINK_TOKEN = links?.crew ?? "";
    // Read by SAMPLE_PARAMS["j/[token]"] below and by the "portal-crew-gone" session.
    const gone = await seedGoneCrewJobs(db);
    process.env.DEVICE_GONE_LINK_TOKEN = gone?.link ?? "";
    process.env.DEVICE_PORTAL_CREW_GONE_TOKEN = gone?.session ?? "";
    process.env.DEVICE_PORTAL_WELCOME_TOKEN = (await seedPortalFixture(db, PORTAL_WELCOME_FIXTURE)).token;
    const setup = await seedPortalFixture(db, PORTAL_SETUP_FIXTURE);
    // Back to the start of setup every run: came in by an invite, details checked, nothing after.
    await db.contact.update({
      where: { id: setup.contactId },
      data: { signupSource: "INVITE", needsReview: false, setupStep: "details", setupDoneAt: null, mailingAddress: "100 Main St, Buffalo, NY 14202", phone: "716-555-0100" },
    });
    process.env.DEVICE_PORTAL_SETUP_TOKEN = setup.token;
    await seedSignupLink(db);
    await seedResidentFixture(db);
    await seedRehabFixture(db);
    await seedSpecFixture(db);
    await seedComingSoonFixture(db);
    await seedInvoiceFixtures(db, portal.contactId);
    await seedDraftFixture(db, user.email, portal.contactId);

    const samples: Record<string, string> = {};
    for (const [key, find] of Object.entries(SAMPLE_PARAMS)) {
      const row = await find(db);
      if (row) samples[key] = row.id;
    }
    process.env.DEVICE_SAMPLES = JSON.stringify(samples);
  } finally {
    await db.$disconnect();
  }
}
