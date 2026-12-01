import { Prisma, type PrismaClient } from "@prisma/client";
import { isActiveStatus } from "@/lib/task-scope";
import * as core from "./core";
import { repeatCreatedCopy } from "./repeat";

type Db = PrismaClient | core.Tx;

/**
 * The reminder Task a property's key date keeps, by `Task.autoKey`
 * (`<propertyId>:<slug>`). The key-date sync (properties/service.ts
 * syncPropertyReminders) runs on every key-date save, so this is idempotent.
 *
 * An open reminder follows the date: only its title and due date are
 * rewritten, never its status or assignee. A closed one (Done or Canceled) is
 * the record of a date already handled, so it's never retitled. A later date
 * is the next one due (next year's tax bill): the closed reminder lets go of
 * the key, and the reminder for the new date is the open copy its repeat made,
 * when a partner gave it one, or else a new task. The same date, or an
 * earlier one, leaves it be. Takes the client so a database test can run it
 * (auto-tasks.pg.test.ts); the app calls it through tasks/service.ts
 * upsertAutoTask.
 */
export async function upsertAutoTaskWith(db: PrismaClient, autoKey: string, propertyId: string, title: string, dueDate: Date, by: core.Principal): Promise<void> {
  const due = dueDate.toISOString().slice(0, 10);
  const existing = await db.task.findUnique({ where: { autoKey }, select: { id: true, status: true, dueDate: true } });
  if (existing && isActiveStatus(existing.status)) {
    await db.task.update({ where: { id: existing.id }, data: { title, dueDate } });
    return;
  }
  if (existing?.dueDate && due <= existing.dueDate.toISOString().slice(0, 10)) return;
  try {
    await db.$transaction(async (tx) => {
      if (existing) {
        const released = await tx.task.updateMany({ where: { id: existing.id, autoKey }, data: { autoKey: null } });
        // Another save of the property's dates moved the key first, which is all this one would do.
        if (released.count === 0) return;
        const copy = await openRepeatCopy(tx, existing.id);
        if (copy) {
          await tx.task.update({ where: { id: copy }, data: { autoKey, title, dueDate } });
          return;
        }
      }
      await core.createTask(tx, { title, dueDate: due, propertyId, autoKey }, by);
    });
  } catch (err) {
    // Two saves of the property's dates at once: the other one made this reminder, which is all this one would do.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
}

/** How many finished copies deep a repeating reminder is followed: years of it, far past any real series. */
const MAX_COPIES = 50;

/**
 * The open task a repeating reminder's series is on now: the copy its finish
 * made (its latest REPEAT_CREATED line), or that copy's own, while each copy
 * is finished in turn. Null when it has no repeat, or the series has ended.
 */
async function openRepeatCopy(db: Db, taskId: string): Promise<string | null> {
  let at = taskId;
  for (let i = 0; i < MAX_COPIES; i++) {
    const ev = await db.taskEvent.findFirst({
      where: { taskId: at, kind: "REPEAT_CREATED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { data: true },
    });
    const made = repeatCreatedCopy(ev?.data);
    if (!made) return null;
    const next = await db.task.findUnique({ where: { id: made.next }, select: { id: true, status: true, autoKey: true } });
    if (!next || next.autoKey) return null;
    if (isActiveStatus(next.status)) return next.id;
    at = next.id;
  }
  return null;
}
