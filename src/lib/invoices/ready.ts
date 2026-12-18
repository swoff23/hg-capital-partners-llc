import type { Prisma, PrismaClient } from "@prisma/client";
import { FieldError } from "@/lib/action-result";
import { addressLine } from "@/lib/portal/job-view";
import { contractorCanOpen } from "@/lib/task-scope";
import { sendRefusal, type Contractor } from "./core";
import type { InvoiceSheetJobs, ReadyJob } from "./ready-shared";

export { READY_SHOWN, type InvoiceSheetJobs, type ReadyJob } from "./ready-shared";

/**
 * Ready to invoice (docs/specs/contractor-invoices/easier-sending.md, small call 1): the finished jobs a contractor
 * may still want to send an invoice for. Your invoices lists them with No invoice and Send invoice (E2), My jobs
 * counts them in one row (E4), and the Send invoice sheet offers them as "Jobs on this invoice" (drawing 30).
 *
 * A job counts when they're its assignee with live access, it's In review (just finished) or Done within the last
 * READY_DAYS, no invoice of theirs is linked to it (another contractor's bill on the same job doesn't count, nor one
 * staff marked Not an invoice), and they haven't marked it No invoice. Nothing here treats a job without an invoice
 * as late: not every job needs one (Connor, Dec 18).
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const READY_DAYS = 60;


/** The jobs Ready to invoice lists for a contractor, as a Prisma filter. */
export function readyWhere(contactId: string, now: Date): Prisma.TaskWhereInput {
  const since = new Date(now.getTime() - READY_DAYS * 24 * 60 * 60 * 1000);
  return {
    AND: [
      contractorCanOpen(contactId),
      { assigneeContactId: contactId },
      { OR: [{ status: "REVIEW" }, { status: "DONE", completedAt: { gte: since } }] },
      { invoiceLinks: { none: { invoice: { contactId, stage: { not: "NOT_INVOICE" } } } } },
      { invoiceSkips: { none: { contactId } } },
    ],
  };
}

/** Newest first: In review jobs (no completedAt yet) lead, then Done by when they were approved. */
export async function readyToInvoice(db: Db, contactId: string, now: Date = new Date()): Promise<ReadyJob[]> {
  const rows = await db.task.findMany({
    where: readyWhere(contactId, now),
    select: { id: true, title: true, unitLabel: true, property: { select: { address: true, photoUrl: true } } },
    orderBy: [{ completedAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }, { id: "asc" }],
  });
  return rows.map(toReadyJob);
}

/** How many other finished jobs "Add another job" can offer. */
export const MORE_JOBS = 30;

export async function invoiceSheetJobs(db: Db, contactId: string, now: Date = new Date()): Promise<InvoiceSheetJobs> {
  const ready = await readyToInvoice(db, contactId, now);
  const more = await db.task.findMany({
    where: { AND: [contractorCanOpen(contactId), { status: { in: ["REVIEW", "DONE"] } }, { id: { notIn: ready.map((r) => r.taskId) } }] },
    select: { id: true, title: true, unitLabel: true, property: { select: { address: true, photoUrl: true } } },
    orderBy: [{ completedAt: { sort: "desc", nulls: "first" } }, { updatedAt: "desc" }, { id: "asc" }],
    take: MORE_JOBS,
  });
  return { ready, more: more.map(toReadyJob) };
}

/** How many jobs Ready to invoice lists, for My jobs' row (E4). */
export async function readyCount(db: Db, contactId: string, now: Date = new Date()): Promise<number> {
  return db.task.count({ where: readyWhere(contactId, now) });
}

/** One job as the sheet lists it, ready or not: the job the sheet opened from may already have an invoice. */
export async function readyJobRow(db: Db, taskId: string): Promise<ReadyJob | null> {
  const row = await db.task.findUnique({
    where: { id: taskId },
    select: { id: true, title: true, unitLabel: true, property: { select: { address: true, photoUrl: true } } },
  });
  return row ? toReadyJob(row) : null;
}

function toReadyJob(r: { id: string; title: string; unitLabel: string | null; property: { address: string | null; photoUrl: string | null } | null }): ReadyJob {
  const place = addressLine(r.property?.address ?? null, r.unitLabel, { short: true });
  return { taskId: r.id, title: r.title, place: place || null, unitLabel: r.unitLabel?.trim() || null, photoUrl: r.property?.photoUrl ?? null };
}

/**
 * No invoice for this job: it leaves their Ready to invoice. Allowed wherever they could send one (sendRefusal),
 * so a crew link can't and a job that isn't finished can't. Marking it twice is one mark.
 */
export async function markNoInvoice(db: Db, taskId: string, by: Contractor): Promise<void> {
  const refusal = await sendRefusal(db, taskId, by);
  if (refusal) throw new FieldError({ invoice: refusal });
  await db.invoiceSkip.upsert({
    where: { taskId_contactId: { taskId, contactId: by.contactId } },
    create: { taskId, contactId: by.contactId },
    update: {},
  });
}

/** Undo on the toast: the job is back on Ready to invoice. Nothing to undo is fine. */
export async function undoNoInvoice(db: Db, taskId: string, by: Pick<Contractor, "contactId" | "onlyTaskId">): Promise<void> {
  if (by.onlyTaskId && by.onlyTaskId !== taskId) return;
  await db.invoiceSkip.deleteMany({ where: { taskId, contactId: by.contactId } });
}
