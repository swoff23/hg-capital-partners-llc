import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient, TaskStatus } from "@prisma/client";
import { FieldError } from "@/lib/action-result";
import { NO_JOB_FOLDER } from "@/lib/attachments/limits";
import { todayYmdEastern } from "@/lib/dates";
import { makeClient } from "@/lib/db-client";
import { scratchRows } from "@/lib/scratch-rows";
import {
  JOB_NOT_FINISHED,
  NO_JOB_ACCESS,
  SIGN_IN_TO_SEND,
  createPortalInvoice,
  createStaffInvoice,
  markNotInvoice,
  staffActor,
  type Contractor,
  type InvoiceFileMeta,
  type Staff,
} from "./core";
import { INVOICE_RECEIVED_KIND, invoiceEmailFor, receivedKey } from "./notify";
import { invoiceSheetJobs, markNoInvoice, readyCount, readyToInvoice, undoNoInvoice } from "./ready";

/**
 * Easier invoice sending on a real Postgres (docs/specs/contractor-invoices/easier-sending.md): what Ready to invoice
 * lists, No invoice and its Undo, a send that covers several jobs or none, what a job link may send, and the Invoice
 * received email a contractor's send queues. Opt-in by the same guard as core.pg.test.ts:
 *
 *   HG_SCRATCH_DATABASE_URL=postgresql://<you>@localhost:5432/hg_<worktree>_scratch npx tsx --test src/lib/invoices/ready.pg.test.ts
 */

const URL_ENV = process.env.HG_SCRATCH_DATABASE_URL ?? "";

function isLocalScratch(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "postgresql:" &&
    url.username !== "" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    (url.port === "" || url.port === "5432") &&
    /^\/[a-z0-9_]*scratch[a-z0-9_]*$/.test(url.pathname) &&
    url.search === "" &&
    url.hash === ""
  );
}
const skip = isLocalScratch(URL_ENV) ? false : "set HG_SCRATCH_DATABASE_URL to a local scratch database to run this";

let prisma: PrismaClient;
const made = scratchRows(() => prisma);
const run = randomUUID().slice(0, 8);
const today = todayYmdEastern();
const DAY = 24 * 60 * 60 * 1000;

let connor: Staff;
let zackId: string;
let mikeId: string;
let propertyId: string;
let zack: Contractor;

before(async () => {
  if (skip) return;
  prisma = makeClient({ DATABASE_URL: URL_ENV, NODE_ENV: "test" } as never);
  await made.takeTurn(URL_ENV);
  connor = staffActor(await made.user({ email: `connor-${run}@ready.test`, name: `Connor Ready${run}` }));
  const z = await made.contact({ fullName: `Zack Ready${run}`, email: `zack-${run}@ready.test` });
  const m = await made.contact({ fullName: `Mike Ready${run}`, email: `mike-${run}@ready.test` });
  zackId = z.id;
  mikeId = m.id;
  zack = { kind: "contractor", contactId: z.id, label: z.fullName };
  // Signed in once, emails on: Invoice received goes.
  await prisma.portalAccount.create({ data: { contactId: zackId, email: `zack-login-${run}@ready.test`, passwordHash: "x", lastSignInAt: new Date() } });
  await prisma.portalAccount.create({ data: { contactId: mikeId, email: `mike-login-${run}@ready.test`, passwordHash: "x" } });
  propertyId = (await made.property({ address: `22 Ready St, Buffalo, NY 14209 ${run}` })).id;
});

after(async () => {
  if (skip) return;
  await made.remove();
  await prisma.$disconnect();
});

async function refusal(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (err) {
    if (err instanceof FieldError) return err.fieldErrors as Record<string, string>;
    throw err;
  }
  assert.fail("expected a refusal");
}

/** A job given to `contactId` (with their access row), finished `daysAgo` when Done. */
async function job(title: string, status: TaskStatus, over: { contactId?: string; daysAgo?: number; access?: boolean } = {}): Promise<string> {
  const contactId = over.contactId ?? zackId;
  const t = await prisma.task.create({
    data: {
      title: `${title} ${run}`,
      status,
      propertyId,
      assigneeContactId: contactId,
      completedAt: status === "DONE" ? new Date(Date.now() - (over.daysAgo ?? 1) * DAY) : null,
    },
  });
  if (over.access !== false) await prisma.taskAccess.create({ data: { taskId: t.id, contactId } });
  return t.id;
}

let fileCount = 0;
function file(folder: string): InvoiceFileMeta {
  fileCount++;
  return {
    url: `https://store.private.blob.vercel-storage.com/${folder}${fileCount}.pdf`,
    pathname: `${folder}${fileCount}.pdf`,
    filename: `Invoice ${fileCount}.pdf`,
    size: 1200,
    contentType: "application/pdf",
    sha256: createHash("sha256").update(`ready ${run} ${fileCount}`).digest("hex"),
  };
}
const staged = (on: string | null, contactId = zackId) => file(`invoice-sends/${on ?? NO_JOB_FOLDER}/${contactId}/`);

const readyIds = async (contactId = zackId) => (await readyToInvoice(prisma, contactId)).map((r) => r.taskId);

// ---------------------------------------------------------------------------

test("Ready to invoice: their In review and recently Done jobs with no invoice from them, In review first", { skip }, async () => {
  const review = await job("Paint trim", "REVIEW");
  const doneNew = await job("Gutters", "DONE", { daysAgo: 2 });
  const doneOld = await job("Porch rail", "DONE", { daysAgo: 10 });
  const stale = await job("Roof patch", "DONE", { daysAgo: 61 });
  const working = await job("Drywall", "IN_PROGRESS");
  const mikes = await job("Fence", "DONE", { contactId: mikeId });
  const revoked = await job("Window", "DONE");
  await prisma.taskAccess.update({ where: { taskId_contactId: { taskId: revoked, contactId: zackId } }, data: { revokedAt: new Date() } });
  const invoiced = await job("Faucet", "DONE");
  await createPortalInvoice(prisma, { stagedOn: invoiced, taskIds: [invoiced], files: [staged(invoiced)] }, zack, today);

  const ids = await readyIds();
  const mine = ids.filter((id) => [review, doneNew, doneOld, stale, working, mikes, revoked, invoiced].includes(id));
  assert.deepEqual(mine, [review, doneNew, doneOld], "In review first, then Done newest first; nothing older than 60 days, open, theirs to lose, or invoiced");
  assert.equal(await readyCount(prisma, zackId), ids.length);
  assert.ok((await readyIds(mikeId)).includes(mikes), "Mike's own job is on Mike's list");

  // A staff entry for Zack on the job counts as invoiced too; marked Not an invoice, the job comes back.
  const { id } = await createStaffInvoice(prisma, { contactId: zackId, taskIds: [doneOld] }, connor, today);
  assert.ok(!(await readyIds()).includes(doneOld));
  await markNotInvoice(prisma, id, "REVIEW", connor);
  assert.ok((await readyIds()).includes(doneOld));
});

test("No invoice takes a job off Ready to invoice, once, where they could send one; Undo puts it back", { skip }, async () => {
  const done = await job("Smoke detectors", "DONE");
  const working = await job("Tile", "IN_PROGRESS");
  await markNoInvoice(prisma, done, zack);
  await markNoInvoice(prisma, done, zack);
  assert.equal(await prisma.invoiceSkip.count({ where: { taskId: done, contactId: zackId } }), 1, "twice is one mark");
  assert.ok(!(await readyIds()).includes(done));
  assert.ok(!(await invoiceSheetJobs(prisma, zackId)).ready.some((r) => r.taskId === done), "the sheet's ticks leave it out");
  assert.ok((await invoiceSheetJobs(prisma, zackId)).more.some((r) => r.taskId === done), "Add another job still finds it");

  assert.deepEqual(await refusal(markNoInvoice(prisma, working, zack)), { invoice: JOB_NOT_FINISHED });
  assert.deepEqual(await refusal(markNoInvoice(prisma, done, { ...zack, onlyTaskId: done })), { invoice: SIGN_IN_TO_SEND }, "a crew link can't");

  await undoNoInvoice(prisma, done, { ...zack, onlyTaskId: working });
  assert.ok(!(await readyIds()).includes(done), "a link to another job can't undo it");
  await undoNoInvoice(prisma, done, zack);
  assert.ok((await readyIds()).includes(done));
});

test("one send covers every job ticked, each checked, with the files from the job it was opened on", { skip }, async () => {
  const a = await job("Upper punch list", "DONE");
  const b = await job("Lower punch list", "REVIEW");
  const notTheirs = await job("Shed", "DONE", { contactId: mikeId });
  const working = await job("Deck", "IN_PROGRESS");

  for (const other of [notTheirs, working]) {
    const before = await prisma.invoice.count({ where: { contactId: zackId } });
    const r = await refusal(createPortalInvoice(prisma, { stagedOn: a, taskIds: [a, other], files: [staged(a)] }, zack, today));
    assert.ok(r.invoice === NO_JOB_ACCESS || r.invoice === JOB_NOT_FINISHED);
    assert.equal(await prisma.invoice.count({ where: { contactId: zackId } }), before, "a refused job makes nothing");
  }
  assert.ok("files" in (await refusal(createPortalInvoice(prisma, { stagedOn: a, taskIds: [a, b], files: [staged(b)] }, zack, today))), "files from another job's folder");

  const { id } = await createPortalInvoice(prisma, { stagedOn: a, taskIds: [a, b, a], files: [staged(a)] }, zack, today);
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { tasks: true } });
  assert.deepEqual(inv.tasks.map((t) => t.taskId).sort(), [a, b].sort(), "each job once");
  const ids = await readyIds();
  assert.ok(!ids.includes(a) && !ids.includes(b), "both leave Ready to invoice");
});

test("an invoice for no job: signed in only, its files in their no-job folder", { skip }, async () => {
  const { id } = await createPortalInvoice(prisma, { stagedOn: null, taskIds: [], files: [staged(null)] }, zack, today);
  const inv = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { tasks: true } });
  assert.equal(inv.tasks.length, 0);
  assert.equal(inv.contactId, zackId);
  const done = await job("Mailbox", "DONE");
  assert.deepEqual(
    await refusal(createPortalInvoice(prisma, { stagedOn: null, taskIds: [], files: [staged(null)] }, { ...zack, onlyTaskId: done, ownLink: true }, today)),
    { invoice: SIGN_IN_TO_SEND },
  );
  assert.ok("files" in (await refusal(createPortalInvoice(prisma, { stagedOn: null, taskIds: [], files: [staged(null, mikeId)] }, zack, today))), "another contractor's folder");
});

test("their own job email's link sends for that job only; a crew link asks them to sign in", { skip }, async () => {
  const a = await job("Vanity swap", "REVIEW");
  const b = await job("Light fixture", "DONE");
  const emailLink: Contractor = { ...zack, onlyTaskId: a, ownLink: true };
  const crewLink: Contractor = { ...zack, onlyTaskId: a, ownLink: false };
  assert.deepEqual(await refusal(createPortalInvoice(prisma, { stagedOn: a, taskIds: [a], files: [staged(a)] }, crewLink, today)), { invoice: SIGN_IN_TO_SEND });
  assert.deepEqual(await refusal(createPortalInvoice(prisma, { stagedOn: a, taskIds: [a, b], files: [staged(a)] }, emailLink, today)), { invoice: NO_JOB_ACCESS });
  assert.deepEqual(await refusal(createPortalInvoice(prisma, { stagedOn: b, taskIds: [b], files: [staged(b)] }, emailLink, today)), { invoice: NO_JOB_ACCESS });
  const { id } = await createPortalInvoice(prisma, { stagedOn: a, taskIds: [a], files: [staged(a)] }, emailLink, today);
  assert.equal((await prisma.invoice.findUniqueOrThrow({ where: { id } })).source, "PORTAL");
});

test("a contractor's send queues Invoice received; a partner's entry doesn't, and Not an invoice stops it", { skip }, async () => {
  const a = await job("Upper unit punch list", "DONE");
  const { id } = await createPortalInvoice(prisma, { stagedOn: a, taskIds: [a], invoiceNumber: "1043", files: [staged(a)] }, zack, today);
  const row = await prisma.notificationOutbox.findFirstOrThrow({ where: { openKey: receivedKey(zackId, id) } });
  assert.equal(row.invoiceId, id);
  assert.equal(row.recipientContactId, zackId);
  assert.equal((row.items as { kind: string }[])[0].kind, INVOICE_RECEIVED_KIND);
  const ctx = { now: new Date(), appUrl: "https://hg.test" };
  const plan = await invoiceEmailFor(prisma, row, ctx);
  assert.equal(plan.kind, "send");
  if (plan.kind === "send") {
    assert.equal(plan.to, `zack-login-${run}@ready.test`);
    assert.equal(plan.subject, `Invoice received: Upper unit punch list ${run}`);
    assert.match(plan.text, new RegExp(`Thanks, Zack\\. We got your invoice #1043 for Upper unit punch list ${run}\\.`));
    assert.match(plan.text, /We'll email you when it's paid\./);
  }
  await markNotInvoice(prisma, id, "REVIEW", connor);
  assert.deepEqual(await invoiceEmailFor(prisma, row, ctx), { kind: "skip", reason: "not an invoice" });

  const { id: staffId } = await createStaffInvoice(prisma, { contactId: zackId, taskIds: [a] }, connor, today);
  assert.equal(await prisma.notificationOutbox.count({ where: { openKey: receivedKey(zackId, staffId) } }), 0);

  // Mike has never signed in: nothing is queued for him.
  const m = await job("Sidewalk", "DONE", { contactId: mikeId });
  await prisma.portalAccount.update({ where: { contactId: mikeId }, data: { status: "ACTIVE" } });
  const mike: Contractor = { kind: "contractor", contactId: mikeId, label: "Mike" };
  const { id: mikesId } = await createPortalInvoice(prisma, { stagedOn: m, taskIds: [m], files: [staged(m, mikeId)] }, mike, today);
  assert.equal(await prisma.notificationOutbox.count({ where: { openKey: receivedKey(mikeId, mikesId) } }), 0);
});
