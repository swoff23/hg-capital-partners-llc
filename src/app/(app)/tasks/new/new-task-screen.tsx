import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { todayYmdEastern } from "@/lib/dates";
import { propertyOptions } from "@/lib/picker-options";
import { shortAddress } from "@/lib/normalize";
import { assigneeOptions } from "@/lib/tasks/assignee-options";
import { taskFillOf } from "@/lib/missing/checks";
import { loadMissingInfo } from "@/lib/missing/queries";
import { NewTaskForm, type NewTaskContext } from "./new-task-fields";

/**
 * Everything New task needs from the server, then the form. Two routes render
 * it: `/tasks/new` as a page, and the intercepting route in the `@modal` slot
 * as a sheet over wherever the link was clicked (`variant`). `?propertyId=` and
 * `?dealId=` say what the task is about. `?missing=` is Missing info's Make
 * task (docs/specs/missing-info.md, D9): the rows, comma-joined, which fill
 * the title and the checklist, and the property when they share one.
 */
export async function NewTaskScreen({
  variant,
  searchParams,
}: {
  variant: "sheet" | "page";
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);
  const dealId = one(sp.dealId);
  const missingKeys = one(sp.missing)?.split(",").filter(Boolean) ?? [];
  const today = todayYmdEastern();
  const fill = missingKeys.length > 0 ? taskFillOf((await loadMissingInfo(today)).gaps, missingKeys) : null;
  const propertyId = one(sp.propertyId) ?? fill?.propertyId ?? undefined;

  const [{ users, contractors, recent }, properties, deal, templates] = await Promise.all([
    assigneeOptions([], user.id),
    // The property a New task was opened from stays on offer, archived or not.
    propertyOptions([propertyId]),
    dealId ? prisma.deal.findUnique({ where: { id: dealId }, select: { id: true, address: true } }) : null,
    // The header's Template menu (docs/specs/new-task-template.md), as the Templates page lists them.
    prisma.taskTemplate.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  // A deal wins over a property when both are asked for: the task is about the deal.
  const property = !deal && propertyId ? properties.find((p) => p.id === propertyId) : undefined;
  const context: NewTaskContext | null = deal
    ? { kind: "deal", id: deal.id, label: shortAddress(deal.address) }
    : property
      ? { kind: "property", id: property.id, label: property.label }
      : null;

  return (
    <NewTaskForm
      variant={variant}
      users={users}
      contractors={contractors}
      recent={recent}
      properties={properties}
      templates={templates}
      context={context}
      meId={user.id}
      today={today}
      fill={fill}
    />
  );
}
