import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskStatus } from "@prisma/client";
import {
  applyPatch,
  assigneeValueOf,
  byDateThenStatus,
  canReceiveSendBack,
  compareByDue,
  doneMessage,
  groupContractors,
  groupMine,
  isApproval,
  isContractorJob,
  isOverdue,
  scheduledAfterDue,
  scheduledOf,
  movedAllMessage,
  movedMessage,
  ownerKeyOf,
  tickPlan,
  toListTask,
  withLegacyPeople,
  type ListAssignee,
  type ListTask,
} from "./list";
import { Prisma } from "@prisma/client";
import {
  DRAFTS_ORDER_BY,
  NONE,
  allTasksOrderBy,
  allTasksWhere,
  legacyNameWhere,
  myDraftsWhere,
  othersDraftsWhere,
  ownerCounts,
  ownerWhere,
  paletteTaskWhere,
  parseAllFilters,
  personOfLegacyName,
  personRefs,
  propertyCounts,
  propertyWhere,
  todayWhere,
  searchWhere,
  toQuery,
  viewScopeWhere,
  withKnownFilters,
  withMergedOwners,
  withoutAssigneeShortcut,
  type AllFilters,
  type LegacyNames,
} from "./list-query";

const TODAY = "2026-10-22"; // a Thursday
const ME = "u-connor";
const PIETER = "u-pieter";

let seq = 0;
function task(over: Partial<ListTask> & { who?: ListAssignee | null } = {}): ListTask {
  seq += 1;
  const { who, ...rest } = over;
  return {
    id: `t${String(seq).padStart(3, "0")}`,
    title: `Task ${seq}`,
    status: "OPEN",
    checked: false,
    due: null,
    scheduledFor: null,
    waitingOn: null,
    unitLabel: null,
    propertyId: null,
    place: null,
    assignee: who === undefined ? { kind: "user", id: ME, name: "Connor", email: "c@x.com" } : who,
    repeat: null,
    createdAt: `2026-10-01T00:00:${String(seq % 60).padStart(2, "0")}.000Z`,
    ...rest,
  };
}
const zack: ListAssignee = { kind: "contact", id: "c-zack", name: "Zack Reading" };
const jacob: ListAssignee = { kind: "contact", id: "c-jacob", name: "Jacob Hoak" };
const ids = (ts: ListTask[]) => ts.map((t) => t.title);

test("toListTask: names the assignee, shortens the address, keeps calendar dates", () => {
  const base = {
    id: "a",
    title: "Call plumber",
    status: "SCHEDULED" as TaskStatus,
    dueDate: new Date(Date.UTC(2026, 9, 30)),
    scheduledFor: new Date(Date.UTC(2026, 9, 27)),
    waitingOn: null,
    unitLabel: "Upper",
    assigneeName: null,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    property: { id: "p1", address: "767 Prospect Ave, Buffalo, NY 14213" },
    deal: null,
    assignee: null,
    assigneeContact: { id: "c-zack", fullName: "Zack Reading" },
  };
  const t = toListTask(base);
  assert.equal(t.due, "2026-10-30");
  assert.equal(t.scheduledFor, "2026-10-27");
  assert.equal(t.place, "767 Prospect Ave");
  assert.equal(t.propertyId, "p1");
  assert.deepEqual(t.assignee, { kind: "contact", id: "c-zack", name: "Zack Reading", hasLogin: false });
  assert.equal(t.checked, false);
  assert.equal(scheduledOf(t), "2026-10-27", "a Scheduled job shows its day");

  const legacy = toListTask({ ...base, status: "DONE", assigneeContact: null, assigneeName: "Bob", property: null, deal: { address: "12 Elm St, Buffalo" } });
  assert.deepEqual(legacy.assignee, { kind: "name", name: "Bob" });
  assert.equal(legacy.place, "12 Elm St");
  assert.equal(legacy.checked, true);
  assert.equal(scheduledOf(legacy), null, "anything not Scheduled has no day");
});

test("overdue: before today, and never Waiting or Review", () => {
  assert.equal(isOverdue(task({ due: "2026-10-21" }), TODAY), true);
  assert.equal(isOverdue(task({ due: TODAY }), TODAY), false);
  assert.equal(isOverdue(task({ due: null }), TODAY), false);
  assert.equal(isOverdue(task({ due: "2026-10-01", status: "IN_PROGRESS" }), TODAY), true);
  assert.equal(isOverdue(task({ due: "2026-10-01", status: "WAITING" }), TODAY), false);
  assert.equal(isOverdue(task({ due: "2026-10-01", status: "REVIEW" }), TODAY), false);
  assert.equal(isOverdue(task({ due: "2026-10-01", status: "DONE" }), TODAY), false);
  // A Scheduled job is late by its due date only, never by its scheduled day (contractor-scheduled-date.md).
  const job = task({ who: zack, status: "SCHEDULED", scheduledFor: "2026-10-20", due: "2026-10-30" });
  assert.equal(isOverdue(job, TODAY), false);
  assert.equal(isOverdue({ ...job, due: "2026-10-21" }, TODAY), true);
  // Its day after Due is flagged.
  assert.equal(scheduledAfterDue({ ...job, scheduledFor: "2026-10-31" }), true);
  assert.equal(scheduledAfterDue(job), false);
});

test("groupMine: Unassigned, Overdue, Today, Waiting and No date, each in its own place", () => {
  const all = [
    task({ title: "later", due: "2026-10-25" }),
    task({ title: "overdue old", due: "2026-10-01" }),
    task({ title: "overdue new", due: "2026-10-21" }),
    task({ title: "today", due: TODAY }),
    task({ title: "today scheduled", due: TODAY, status: "SCHEDULED", scheduledFor: TODAY }),
    task({ title: "waiting late", due: "2026-10-01", status: "WAITING", waitingOn: "gas co." }),
    task({ title: "review late", due: "2026-10-01", status: "REVIEW" }),
    task({ title: "no date", due: null }),
    task({ title: "done", due: "2026-10-01", status: "DONE", checked: true }),
    task({ title: "canceled", due: null, status: "CANCELED" }),
    task({ title: "nobody", due: "2026-10-20", who: null }),
    task({ title: "nobody next spring", due: "2027-04-01", who: null }),
    task({ title: "legacy name", due: null, who: { kind: "name", name: "Bob" } }),
    task({ title: "pieter's", due: "2026-10-01", who: { kind: "user", id: PIETER, name: "Pieter", email: "p@x.com" } }),
    task({ title: "zack's", due: "2026-10-01", who: zack }),
  ];
  const g = groupMine(all, ME, TODAY);
  assert.deepEqual(ids(g.unassigned), ["nobody", "legacy name"]);
  assert.deepEqual(ids(g.overdue), ["overdue old", "overdue new"]);
  assert.deepEqual(ids(g.today), ["review late", "today", "today scheduled"]);
  assert.deepEqual(ids(g.waiting), ["waiting late"]);
  assert.deepEqual(ids(g.noDate), ["no date"]);
});

test("groupMine: the other partner's view of the same rows", () => {
  const all = [task({ title: "mine", due: TODAY }), task({ title: "nobody", who: null })];
  const g = groupMine(all, PIETER, TODAY);
  assert.deepEqual(ids(g.unassigned), ["nobody"], "both partners see Unassigned");
  assert.deepEqual(ids(g.today), []);
});

test("groupContractors: Needs review on top, then a group per contractor by soonest Target", () => {
  const all = [
    task({ title: "bathroom tile", who: zack, status: "SCHEDULED", scheduledFor: "2026-10-23", due: "2026-11-05" }),
    task({ title: "cabinet install", who: zack, status: "IN_PROGRESS", due: "2026-10-22" }),
    task({ title: "zack undated", who: zack }),
    task({ title: "mini splits", who: jacob, status: "SCHEDULED", scheduledFor: "2026-10-23" }),
    task({ title: "front steps", who: jacob, status: "REVIEW", due: "2026-10-20" }),
    task({ title: "zack done", who: zack, status: "DONE", checked: true }),
    task({ title: "staff task", due: "2026-10-01" }),
  ];
  const c = groupContractors(all);
  assert.deepEqual(ids(c.review), ["front steps"]);
  assert.deepEqual(
    c.groups.map((g) => [g.name, ids(g.jobs)]),
    [
      ["Zack Reading", ["cabinet install", "bathroom tile", "zack undated"]],
      ["Jacob Hoak", ["mini splits"]],
    ],
  );
});

test("Today files an imported name that stands for a person with that person, as /tasks counts it, never under Unassigned", () => {
  const people = personRefs(
    [
      { id: ME, name: "Connor Swofford", email: "connor@x.com" },
      { id: PIETER, name: "Pieter Louw", email: "pieter@x.com" },
    ],
    [
      { id: "c-kenneth", name: "Kenneth Gonzalez", email: "ken@x.com" },
      { id: "c-zack", name: "Zack Reading", email: "zack@outlawcarpentry.com" },
    ],
  );
  const rows = withLegacyPeople(
    [
      task({ title: "prime paint", who: { kind: "name", name: "Kenneth Gonzalez" } }),
      // Asana's email-only assignee, matched by email.
      task({ title: "porch rail", who: { kind: "name", name: "zack@outlawcarpentry.com" }, due: "2026-10-21" }),
      task({ title: "zack's real job", who: zack, due: "2026-10-23" }),
      task({ title: "mine from asana", who: { kind: "name", name: "Connor Swofford" }, due: TODAY }),
      task({ title: "pieter's from asana", who: { kind: "name", name: "Pieter Louw" }, due: TODAY }),
      task({ title: "nobody we know", who: { kind: "name", name: "Rae Realtor" } }),
      task({ title: "kenneth in review", who: { kind: "name", name: "Kenneth Gonzalez" }, status: "REVIEW" }),
    ],
    people,
  );
  const mine = groupMine(rows, ME, TODAY);
  assert.deepEqual(ids(mine.unassigned), ["nobody we know"], "only a name that is nobody is Unassigned");
  assert.deepEqual(ids(mine.today), ["mine from asana"]);
  assert.deepEqual(ids(groupMine(rows, PIETER, TODAY).today), ["pieter's from asana"]);
  const crew = groupContractors(rows);
  assert.deepEqual(
    crew.groups.map((g) => [g.name, ids(g.jobs)]),
    [
      ["Zack Reading", ["porch rail", "zack's real job"]],
      ["Kenneth Gonzalez", ["prime paint", "kenneth in review"]],
    ],
  );
  // Needs review is a contractor's Mark done; an imported name has no portal to mark it from.
  assert.deepEqual(ids(crew.review), []);
  // The row keeps its imported name, with the person beside it.
  assert.deepEqual(rows[1].assignee, { kind: "name", name: "zack@outlawcarpentry.com", person: { key: "c:c-zack", name: "Zack Reading" } });
  assert.equal(ownerKeyOf(rows[0].assignee), "c:c-kenneth");
  assert.equal(ownerKeyOf(rows[5].assignee), null);
  // In the group it reads like his other jobs (status and Target); one that stands for a partner stays a task.
  assert.equal(isContractorJob(rows[0]), true);
  assert.equal(isContractorJob(rows[3]), false);
});

test("Today's Send back promises the note only to a contractor who can sign in, as the task page does", () => {
  const record = (contact: { active: boolean; portalAccount: { status: string } | null }) =>
    toListTask({
      id: "a",
      title: "Fix the porch light",
      status: "REVIEW",
      dueDate: null,
      scheduledFor: null,
      waitingOn: null,
      unitLabel: null,
      assigneeName: null,
      createdAt: new Date("2026-10-01T12:00:00Z"),
      property: null,
      deal: null,
      assignee: null,
      assigneeContact: { id: "c-test", fullName: "Connor Test Contractor", ...contact },
    }).assignee;
  assert.equal(canReceiveSendBack(record({ active: true, portalAccount: { status: "ACTIVE" } })), true);
  assert.equal(canReceiveSendBack(record({ active: true, portalAccount: null })), false, "no login yet");
  assert.equal(canReceiveSendBack(record({ active: true, portalAccount: { status: "INVITED" } })), false);
  assert.equal(canReceiveSendBack(record({ active: false, portalAccount: { status: "ACTIVE" } })), false, "an inactive contact can't sign in");
  assert.equal(canReceiveSendBack(null), false);
  // Today's row hands the sheet that answer instead of promising every contractor the note.
  const src = readFileSync(join(import.meta.dirname, "..", "..", "app", "(app)", "tasks", "review-actions.tsx"), "utf8");
  assert.match(src, /hasLogin=\{canReceiveSendBack\(task\.assignee\)\}/);
});

test("groupContractors: undated groups go last, by name", () => {
  const amy: ListAssignee = { kind: "contact", id: "c-amy", name: "Amy" };
  const c = groupContractors([task({ title: "z", who: zack }), task({ title: "a", who: amy }), task({ title: "j", who: jacob, due: "2026-12-01" })]);
  assert.deepEqual(
    c.groups.map((g) => g.name),
    ["Jacob Hoak", "Amy", "Zack Reading"],
  );
});

test("sorting: date first (none last), then status order, then newest first", () => {
  const a = task({ title: "in progress", due: TODAY, status: "IN_PROGRESS", createdAt: "2026-10-01T00:00:00.000Z" });
  const b = task({ title: "to do old", due: TODAY, status: "OPEN", createdAt: "2026-10-01T00:00:00.000Z" });
  const c = task({ title: "to do new", due: TODAY, status: "OPEN", createdAt: "2026-10-02T00:00:00.000Z" });
  const d = task({ title: "undated", due: null });
  const e = task({ title: "earlier", due: "2026-10-20", status: "WAITING" });
  assert.deepEqual(ids([d, a, b, c, e].sort(compareByDue)), ["earlier", "to do new", "to do old", "in progress", "undated"]);

  // Jobs sort on Due too, not their scheduled day.
  const visit = task({ title: "visit Fri", who: zack, status: "SCHEDULED", scheduledFor: "2026-10-23", due: "2026-12-01" });
  const due = task({ title: "due Mon", who: zack, due: "2026-10-26" });
  assert.deepEqual(ids([due, visit].sort(compareByDue)), ["due Mon", "visit Fri"]);
});

test("byDateThenStatus: the same order for Prisma rows, whose createdAt is a Date", () => {
  const row = (title: string, target: string | null, status: TaskStatus, createdAt: string) => ({
    id: title,
    title,
    status,
    target,
    createdAt: new Date(createdAt),
  });
  const rows = [
    row("undated", null, "OPEN", "2026-10-05T00:00:00Z"),
    row("fri old", "2026-10-23", "OPEN", "2026-10-01T00:00:00Z"),
    row("fri scheduled", "2026-10-23", "SCHEDULED", "2026-09-01T00:00:00Z"),
    row("fri new", "2026-10-23", "OPEN", "2026-10-02T00:00:00Z"),
    row("thu", "2026-10-22", "WAITING", "2026-10-03T00:00:00Z"),
  ];
  assert.deepEqual(
    rows.sort(byDateThenStatus((r) => r.target)).map((r) => r.title),
    ["thu", "fri new", "fri old", "fri scheduled", "undated"],
  );
});

test("applyPatch: date moves, checks and status changes touch only their rows", () => {
  const a = task({ due: "2026-10-01" });
  const b = task({ status: "SCHEDULED", scheduledFor: "2026-10-23", who: zack });
  const list = [a, b];

  const moved = applyPatch(list, {
    kind: "dates",
    changes: [
      { id: a.id, field: "dueDate", value: TODAY },
      { id: b.id, field: "scheduledFor", value: "2026-10-30" },
    ],
  });
  assert.equal(moved[0].due, TODAY);
  assert.equal(moved[1].scheduledFor, "2026-10-30");
  assert.equal(moved[1].due, null);
  assert.equal(list[0].due, "2026-10-01", "the input is left alone");

  const checked = applyPatch(list, { kind: "check", id: a.id, checked: true });
  assert.equal(checked[0].checked, true);
  assert.equal(checked[0].status, "OPEN", "a tick doesn't move the row until the server answers");
  assert.equal(checked[1], b);

  const approved = applyPatch(list, { kind: "status", id: b.id, status: "DONE" });
  assert.equal(approved[1].status, "DONE");
  assert.equal(approved[1].checked, true);
  assert.equal(groupContractors(approved).groups.length, 0, "an approved job leaves the column");

  const reassigned = applyPatch(list, { kind: "assignee", id: a.id, assignee: zack });
  assert.deepEqual(reassigned[0].assignee, zack);
  assert.equal(reassigned[1], b);
  assert.equal(list[0].assignee?.kind, "user", "the input is left alone");
  assert.equal(applyPatch([b], { kind: "assignee", id: b.id, assignee: null })[0].assignee, null);
});

test("assigneeValueOf: what the task service compares a row's assignee as", () => {
  assert.deepEqual(assigneeValueOf({ kind: "user", id: "u-1", name: "Connor", email: "c@x.com" }), { userId: "u-1" });
  assert.deepEqual(assigneeValueOf(zack), { contactId: "c-zack" });
  assert.equal(assigneeValueOf(null), null);
  // An imported name is nobody to the service, even when the list files it with a person.
  assert.equal(assigneeValueOf({ kind: "name", name: "Zack", person: { key: "c:c-zack", name: "Zack Reading" } }), null);
});

test("toast copy", () => {
  assert.equal(movedMessage("2026-10-27"), "Moved to Tue Oct 27");
  assert.equal(movedMessage("2026-11-02"), "Moved to Mon Nov 2");
  assert.equal(movedMessage(null), "Date removed");
  assert.equal(movedAllMessage(1), "Moved 1 task to today");
  assert.equal(movedAllMessage(3), "Moved 3 tasks to today");
});

test("a tick on a Needs review row is an approval; any other tick is a plain status move", () => {
  const row = (status: TaskStatus, checked = status === "DONE") => ({ status, checked });
  // All's Review row ticked: Approve and Approve's Undo, never Done then back to Review.
  assert.deepEqual(tickPlan(row("REVIEW"), true), { shown: "REVIEW", approves: true, holds: false });
  for (const status of ["OPEN", "SCHEDULED", "IN_PROGRESS", "WAITING", "CANCELED"] as const) {
    assert.deepEqual(tickPlan(row(status), true), { shown: status, approves: false, holds: false }, status);
  }
  assert.deepEqual(tickPlan(row("DONE"), false), { shown: "DONE", approves: false, holds: false });
  // While the approving tap is still saving, the row shows Done and a second tap is held: a plain move to To do
  // would leave the approval live (the contractor emailed "approved" for a job that is back in To do).
  assert.deepEqual(tickPlan(row("REVIEW", true), false), { shown: "DONE", approves: false, holds: true });
  // Unticked again before the server answered: the row shows To do, so a new tick isn't an approval.
  assert.deepEqual(tickPlan(row("DONE", false), true), { shown: "OPEN", approves: false, holds: false });
  // Only a Review row waiting on its approval holds; any other untick is a plain move.
  for (const status of ["OPEN", "IN_PROGRESS", "DONE", "CANCELED"] as const) {
    assert.equal(tickPlan(row(status, true), false).holds, false, status);
  }
});

test("Needs review to Done is Approve from any control; every other move is a plain status change", () => {
  assert.equal(isApproval("REVIEW", "DONE"), true);
  for (const from of ["OPEN", "SCHEDULED", "IN_PROGRESS", "WAITING", "DONE", "CANCELED"] as const) {
    assert.equal(isApproval(from, "DONE"), false, `${from} to Done`);
  }
  // Send back, Cancel and the rest from Review are not approvals.
  for (const to of ["OPEN", "SCHEDULED", "IN_PROGRESS", "WAITING", "REVIEW", "CANCELED"] as const) {
    assert.equal(isApproval("REVIEW", to), false, `Review to ${to}`);
  }
});

test("Done toast: names the task, or for a repeat when the next one is due", () => {
  assert.equal(doneMessage("Call plumber", null, TODAY), "Done: Call plumber");
  assert.equal(doneMessage("Check if any taxes are due", "2026-11-05", TODAY), "Done. Next due Nov 5");
  assert.equal(doneMessage("Walk the vacant units", TODAY, TODAY), "Done. Next due today");
  assert.equal(doneMessage("Pay the water bill", "2027-01-05", "2026-12-20"), "Done. Next due Jan 5", "next year, but close: no year");
  assert.equal(doneMessage("Check the sump pump", "2027-08-20", TODAY), "Done. Next due Aug 20", "10 months out");
  assert.equal(doneMessage("Renew insurance", "2027-10-22", TODAY), "Done. Next due Oct 22, 2027", "a year out");
  assert.equal(doneMessage("Service the boiler", "2027-09-30", TODAY), "Done. Next due Sep 30, 2027", "over 11 months out");
});

test("Done toast's Undo: the row comes back with the status it had, unticked", () => {
  const waiting = task({ status: "WAITING", waitingOn: "City inspection" });
  const other = task();
  // Today and All > Open: the refresh after the tick has already dropped the row.
  const undone = applyPatch([other], { kind: "restore", task: { ...waiting, status: "WAITING", checked: false } });
  assert.deepEqual(undone.map((t) => t.id), [other.id, waiting.id]);
  assert.equal(undone[1].status, "WAITING");
  assert.equal(undone[1].checked, false);
  assert.equal(undone[1].waitingOn, "City inspection");
  // A list that still shows the ticked row: it's replaced, not added twice.
  const ticked = applyPatch([waiting, other], { kind: "check", id: waiting.id, checked: true });
  const again = applyPatch(ticked, { kind: "restore", task: { ...waiting, status: "WAITING", checked: false } });
  assert.deepEqual(again.map((t) => t.id), [waiting.id, other.id]);
  assert.equal(again[0].checked, false);
});

test("toListTask: carries the repeat rule, and a missing or malformed one is no repeat", () => {
  const base = {
    id: "a",
    title: "Check the sump pump",
    status: "OPEN" as TaskStatus,
    dueDate: null,
    scheduledFor: null,
    waitingOn: null,
    unitLabel: null,
    assigneeName: null,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    property: null,
    deal: null,
    assignee: null,
    assigneeContact: null,
  };
  assert.deepEqual(toListTask({ ...base, repeatRule: { freq: "weeks", interval: 2, weekday: 5 } }).repeat, {
    freq: "weeks",
    interval: 2,
    weekday: 5,
  });
  assert.equal(toListTask({ ...base, repeatRule: null }).repeat, null);
  assert.equal(toListTask({ ...base }).repeat, null);
  assert.equal(toListTask({ ...base, repeatRule: { freq: "fortnightly" } }).repeat, null);
});

// ---------------------------------------------------------------------------
// The Tasks page's where-builder (list-query.ts)
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/**
 * A stand-in for Postgres over the where clauses list-query builds: AND, OR,
 * NOT, equality, `in`, `not`, `contains` (ILIKE) and a relation's own filter.
 */
function matches(row: Row, cond: Record<string, unknown>): boolean {
  return Object.entries(cond).every(([field, filter]) => {
    if (field === "AND") return (filter as Row[]).every((c) => matches(row, c));
    if (field === "OR") return (filter as Row[]).some((c) => matches(row, c));
    if (field === "NOT") return !matches(row, filter as Row);
    const value = row[field];
    if (filter === null) return value === null || value === undefined;
    if (typeof filter !== "object") return value === filter;
    const f = filter as Row;
    if ("in" in f) return (f.in as unknown[]).includes(value);
    // NOT IN, as Postgres has it: never true of a null.
    if ("notIn" in f) return value !== null && value !== undefined && !(f.notIn as unknown[]).includes(value);
    if ("contains" in f) return typeof value === "string" && value.toLowerCase().includes(String(f.contains).toLowerCase());
    if ("not" in f) return f.not === Prisma.DbNull ? value !== null && value !== undefined : value !== f.not;
    // A to-many relation: one of its rows has to match.
    if ("some" in f) return Array.isArray(value) && value.some((r) => matches(r as Row, f.some as Row));
    return value != null && typeof value === "object" && matches(value as Row, f);
  });
}

function dbTask(over: Row & { id: string; title: string }): Row {
  return {
    status: "OPEN",
    bucket: "Property",
    propertyId: null,
    property: null,
    deal: null,
    assignee: null,
    assigneeContact: null,
    assigneeName: null,
    assigneeUserId: null,
    assigneeContactId: null,
    createdByUserId: null,
    repeatRule: null,
    checklist: [],
    ...over,
  };
}
const TAMARACK = { address: "56 Tamarack St, Buffalo, NY 14209" };
const CONGRESS = { address: "118 Congress St. Buffalo, NY 14213" };
const TASKS: Row[] = [
  dbTask({ id: "roof", title: "Fix the roof", propertyId: "p-tam", property: TAMARACK, assigneeContactId: "c-zack", assigneeContact: { fullName: "Zack Reading" } }),
  dbTask({
    id: "gutters",
    title: "Clean gutters",
    propertyId: "p-con",
    property: CONGRESS,
    assigneeUserId: "u-pieter",
    assignee: { name: "Pieter" },
    checklist: [{ title: "Clear the downspout screens" }],
  }),
  dbTask({ id: "taxes", title: "Check if any taxes are due", repeatRule: { freq: "monthly", interval: 1, dayOfMonth: 5 }, assigneeUserId: "u-connor", assignee: { name: "Connor" } }),
  dbTask({ id: "legacy-zack", title: "Old plumbing quote", propertyId: "p-con", property: CONGRESS, assigneeName: "Zack Reading" }),
  dbTask({ id: "legacy-bob", title: "Old paint quote", assigneeName: "Bob Smith, Jr." }),
  dbTask({ id: "deal-task", title: "Walk through", deal: { address: "767 Prospect Avenue, Buffalo" } }),
  dbTask({ id: "playbook", title: "Move-in checklist", bucket: "Template" }),
  dbTask({ id: "done", title: "Fix the fence", status: "DONE", property: TAMARACK, propertyId: "p-tam" }),
  // Drafts from Claude (docs/specs/tasks-from-claude.md): Pieter's for Zack at Tamarack, repeating and with an imported
  // name on one, so every filter above would find them if the listed-task filter ever let a draft through.
  dbTask({ id: "draft-pieter", title: "Fix the roof gutters", status: "DRAFT", createdByUserId: "u-pieter", propertyId: "p-tam", property: TAMARACK, assigneeContactId: "c-zack", assigneeContact: { fullName: "Zack Reading" }, repeatRule: { freq: "monthly", interval: 1 } }),
  dbTask({ id: "draft-connor", title: "Call the city about the fence permit", status: "DRAFT", createdByUserId: "u-connor", assigneeUserId: "u-connor", assignee: { name: "Connor" } }),
  dbTask({ id: "draft-orphan", title: "Old plumbing estimate", status: "DRAFT", assigneeName: "Zack Reading" }),
];
const found = (f: Partial<AllFilters>, legacy: LegacyNames = new Map()) =>
  TASKS.filter((t) => matches(t, allTasksWhere({ status: "open", owner: [], property: [], repeats: false, q: "", ...f }, legacy) as Row)).map(
    (t) => t.id,
  );

test("parseAllFilters: open by default, picks comma-joined", () => {
  assert.deepEqual(parseAllFilters({}), { status: "open", owner: [], property: [], repeats: false, q: "" });
  assert.equal(parseAllFilters({ status: "done" }).status, "done");
  assert.equal(parseAllFilters({ status: "nonsense" }).status, "open");
  assert.deepEqual(parseAllFilters({ owner: "u:a,c:b,none" }).owner, ["u:a", "c:b", "none"]);
  assert.deepEqual(parseAllFilters({ property: "p1,none" }).property, ["p1", "none"]);
  assert.equal(parseAllFilters({ repeats: "1" }).repeats, true);
  assert.equal(parseAllFilters({ repeats: "0" }).repeats, false);
  assert.equal(parseAllFilters({ q: "  roof " }).q, "roof");
});

test("parseAllFilters: ?assignee=me is not read here, so a pick can only be the bar's own", () => {
  // The page redirects it to owner=u:<id> first (withoutAssigneeShortcut); an unread param can't filter unseen.
  assert.deepEqual(parseAllFilters({ assignee: "me" }).owner, []);
});

test("?assignee=me becomes the owner pick, every other param kept", () => {
  const qs = (sp: Parameters<typeof withoutAssigneeShortcut>[0]) => {
    const out = withoutAssigneeShortcut(sp, "u-me");
    return out === null ? null : Object.fromEntries(new URLSearchParams(out));
  };
  assert.deepEqual(qs({ assignee: "me" }), { owner: "u:u-me" });
  assert.deepEqual(qs({ assignee: "me", status: "done", property: "p1,none", q: "roof", repeats: "1" }), {
    status: "done",
    property: "p1,none",
    q: "roof",
    repeats: "1",
    owner: "u:u-me",
  });
  // The redirect lands on a pick the bar reads and can clear: no assignee param left, and a second pass has nothing to do.
  const landed = withoutAssigneeShortcut({ assignee: "me", status: "all" }, "u-me")!;
  assert.equal(new URLSearchParams(landed).has("assignee"), false);
  assert.deepEqual(parseAllFilters(Object.fromEntries(new URLSearchParams(landed))).owner, ["u:u-me"]);
  assert.equal(withoutAssigneeShortcut(Object.fromEntries(new URLSearchParams(landed)), "u-me"), null);
});

test("?assignee=me: an owner already in the link wins; anything else is left alone", () => {
  assert.deepEqual(Object.fromEntries(new URLSearchParams(withoutAssigneeShortcut({ assignee: "me", owner: "c:z" }, "u-me")!)), {
    owner: "c:z",
  });
  // An empty owner is no pick, so it gives way to "mine".
  assert.deepEqual(Object.fromEntries(new URLSearchParams(withoutAssigneeShortcut({ assignee: "me", owner: "" }, "u-me")!)), {
    owner: "u:u-me",
  });
  assert.equal(withoutAssigneeShortcut({}, "u-me"), null);
  assert.equal(withoutAssigneeShortcut({ status: "done" }, "u-me"), null);
  assert.equal(withoutAssigneeShortcut({ assignee: "someone" }, "u-me"), null, "only 'me' was ever served");
  assert.equal(withoutAssigneeShortcut({ assignee: ["me", "x"], status: "done" }, "u-me")!.includes("owner=u%3Au-me"), true);
});

test("toQuery keeps every value of a repeated param and skips an undefined one", () => {
  const qs = toQuery({ status: "done", property: ["p1", "p2"], q: undefined, owner: "u:a" });
  assert.deepEqual(qs.getAll("property"), ["p1", "p2"]);
  assert.equal(qs.get("status"), "done");
  assert.equal(qs.get("owner"), "u:a");
  assert.equal(qs.has("q"), false);
  assert.equal(toQuery({}).toString(), "");
});

test("?owner=n:<name> becomes the person's key once that name stands for a person", () => {
  const legacy: LegacyNames = new Map([
    ["c:c-brandon", ["Brandon Zarbo"]],
    ["c:c-zack", ["Zack Reading", "Zack R. "]],
  ]);
  const qs = (sp: Parameters<typeof withMergedOwners>[0]) => {
    const out = withMergedOwners(sp, legacy);
    return out === null ? null : Object.fromEntries(new URLSearchParams(out));
  };
  assert.deepEqual(qs({ owner: "n:Brandon Zarbo" }), { owner: "c:c-brandon" });
  assert.deepEqual(qs({ owner: "n:Brandon Zarbo", status: "all", property: "p1", q: "roof", repeats: "1" }), {
    owner: "c:c-brandon",
    status: "all",
    property: "p1",
    q: "roof",
    repeats: "1",
  });
  // Several picks: only the merged name changes; a name that stands for nobody stays; a repeat of the person folds in.
  assert.deepEqual(qs({ owner: "u:u-me,n:Brandon Zarbo,n:Bob Smith" }), { owner: "u:u-me,c:c-brandon,n:Bob Smith" });
  assert.deepEqual(qs({ owner: "c:c-brandon,n:Brandon Zarbo" }), { owner: "c:c-brandon" });
  // The key is made from the trimmed name; the stored one may have kept a space.
  assert.deepEqual(qs({ owner: "n:Zack R." }), { owner: "c:c-zack" });
  // A name that holds a comma rides escaped, and stays escaped when it isn't merged.
  const comma = withMergedOwners({ owner: "n:Brandon Zarbo,n:Smith%2C Bob" }, legacy)!;
  assert.equal(new URLSearchParams(comma).get("owner"), "c:c-brandon,n:Smith%2C Bob");
  // Nothing to rewrite: no owner, no n: pick, or an n: pick that is still its own row.
  assert.equal(qs({}), null);
  assert.equal(qs({ status: "done" }), null);
  assert.equal(qs({ owner: "u:u-me,c:c-zack,none" }), null);
  assert.equal(qs({ owner: "n:Bob Smith" }), null);
  assert.equal(withMergedOwners({ owner: "n:Brandon Zarbo" }, new Map()), null);
});

test("?owner=n:<name>: after the rewrite the bar's pick is a person and a second pass has nothing to do", () => {
  const legacy: LegacyNames = new Map([["c:c-brandon", ["Brandon Zarbo"]]]);
  const landed = Object.fromEntries(new URLSearchParams(withMergedOwners({ owner: "n:Brandon Zarbo", status: "done" }, legacy)!));
  assert.deepEqual(parseAllFilters(landed).owner, ["c:c-brandon"]);
  assert.equal(parseAllFilters(landed).status, "done");
  assert.equal(withMergedOwners(landed, legacy), null);
  // The rows are the same ones: the person's key finds the imported rows under their name.
  assert.deepEqual(found({ owner: ["n:Zack Reading"] }), ["legacy-zack"]);
  const zack: LegacyNames = new Map([["c:c-zack", ["Zack Reading"]]]);
  assert.deepEqual(found({ owner: ["c:c-zack"] }, zack), ["roof", "legacy-zack"], "his own jobs too, which the old bookmark didn't show");
  assert.deepEqual([...personOfLegacyName(zack)], [["Zack Reading", "c:c-zack"]]);
});

test("/tasks leaves out Template rows and finished work in the Open view", () => {
  assert.deepEqual(found({}), ["roof", "gutters", "taxes", "legacy-zack", "legacy-bob", "deal-task"]);
  assert.deepEqual(found({ status: "done" }), ["done"]);
  assert.equal(found({ status: "all" }).includes("playbook"), false, "a playbook row is never a task");
  assert.equal(found({ status: "all" }).length, 7);
});

test("/tasks search matches the title, the property, the deal, the assignee and the checklist", () => {
  assert.deepEqual(found({ q: "roof" }), ["roof"], "the title");
  assert.deepEqual(found({ q: "downspout" }), ["gutters"], "a checklist item");
  assert.deepEqual(found({ q: "congress screens" }), ["gutters"], "a checklist word beside an address word");
  assert.deepEqual(found({ q: "tamarack" }), ["roof"], "the property's address");
  assert.deepEqual(found({ q: "prospect avenue" }), ["deal-task"], "a deal's address, Avenue or Ave");
  assert.deepEqual(found({ q: "pieter" }), ["gutters"], "a teammate");
  assert.deepEqual(found({ q: "zack" }), ["roof", "legacy-zack"], "a contractor, and a legacy name");
  assert.deepEqual(found({ q: "congress gutters" }), ["gutters"], "words in any order, across fields");
  assert.deepEqual(found({ q: "zzzz" }), []);
  assert.deepEqual(searchWhere("  "), {}, "no words, no filter");
});

test("/tasks search runs on the words the palette's does: abbreviations and accents", () => {
  assert.deepEqual(found({ q: "118 congress street" }), ["gutters", "legacy-zack"]);
  assert.deepEqual(found({ q: "Tamarack St" }), ["roof"]);
});

test("the palette's task search finds what the Tasks page does, and never a Template row", () => {
  const palette = (q: string) => TASKS.filter((t) => matches(t, paletteTaskWhere(q) as Row)).map((t) => t.id);
  // Same words, same fields, same rows as /tasks in the All view.
  for (const q of ["roof", "tamarack", "prospect avenue", "pieter", "zack", "congress gutters", "downspout", "zzzz"]) {
    assert.deepEqual(palette(q), found({ status: "all", q }), q);
  }
  // A playbook is not work: its title finds nothing, here or on the page.
  assert.deepEqual(palette("move-in checklist"), []);
  assert.deepEqual(found({ status: "all", q: "move-in checklist" }), []);
  // Finished work still comes up, as it does on the page.
  assert.deepEqual(palette("fence"), ["done"]);
});

// ---------------------------------------------------------------------------
// Drafts from Claude: in their own groups, and nowhere else (docs/specs/tasks-from-claude.md 6.2, 6.3)
// ---------------------------------------------------------------------------

const idsWhere = (where: unknown) => TASKS.filter((t) => matches(t, where as Row)).map((t) => t.id);
const isDraftId = (id: unknown) => typeof id === "string" && id.startsWith("draft-");

test("a draft is in no view, no search, no filter and no count of the Tasks page", () => {
  for (const status of ["open", "done", "all"] as const) {
    assert.deepEqual(found({ status }).filter(isDraftId), [], `the ${status} view`);
    assert.deepEqual(idsWhere(viewScopeWhere(status)).filter(isDraftId), [], `${status}: what "hidden by filters" counts`);
    for (const omit of ["owner", "property"] as const) {
      assert.deepEqual(idsWhere(allTasksWhere({ status, owner: [], property: [], repeats: false, q: "" }, new Map(), omit)).filter(isDraftId), [], `${status}: the ${omit} counts`);
    }
  }
  // The words, people, place and repeat that would each find one.
  const legacy: LegacyNames = new Map([["c:c-zack", ["Zack Reading"]]]);
  for (const f of [{ q: "gutters" }, { q: "permit" }, { q: "zack" }, { q: "tamarack" }, { owner: ["c:c-zack"] }, { owner: ["u:u-connor"] }, { owner: [NONE] }, { property: ["p-tam"] }, { repeats: true }]) {
    assert.deepEqual(found({ status: "all", ...f }, legacy).filter(isDraftId), [], JSON.stringify(f));
  }
  assert.deepEqual(idsWhere(paletteTaskWhere("gutters")).filter(isDraftId), [], "the palette's search");
  assert.deepEqual(idsWhere(paletteTaskWhere("permit")), []);
});

test("Today and the filter's imported names never read a draft", () => {
  // Today: your own active tasks, every contractor job, and what nobody owns.
  assert.deepEqual(idsWhere(todayWhere("u-pieter")), ["roof", "gutters", "legacy-zack", "legacy-bob", "deal-task"]);
  assert.deepEqual(idsWhere(todayWhere("u-connor")), ["roof", "taxes", "legacy-zack", "legacy-bob", "deal-task"]);
  // The names the filter lists come from listed tasks: a draft's name is never one.
  assert.deepEqual(idsWhere(legacyNameWhere), ["legacy-zack", "legacy-bob"]);
});

test("My drafts holds your own, the other group the other partner's, and a draft with no partner is everyone's", () => {
  assert.deepEqual(idsWhere(myDraftsWhere("u-pieter")), ["draft-pieter", "draft-orphan"]);
  assert.deepEqual(idsWhere(othersDraftsWhere("u-pieter")), ["draft-connor"]);
  assert.deepEqual(idsWhere(myDraftsWhere("u-connor")), ["draft-connor", "draft-orphan"]);
  assert.deepEqual(idsWhere(othersDraftsWhere("u-connor")), ["draft-pieter"]);
  // Each draft is in exactly one of a partner's two groups, and nothing but a draft is in either.
  for (const me of ["u-pieter", "u-connor", "u-someone-new"]) {
    const both = [...idsWhere(myDraftsWhere(me)), ...idsWhere(othersDraftsWhere(me))].sort();
    assert.deepEqual(both, ["draft-connor", "draft-orphan", "draft-pieter"], me);
  }
  // Newest first, with a unique last key so the order holds between loads.
  assert.deepEqual(DRAFTS_ORDER_BY, [{ createdAt: "desc" }, { id: "desc" }]);
});

test("queries.ts reads tasks only through the builders above, and drafts only for their own groups and Home's count", () => {
  // queries.ts loads the database and Next, which node:test can't, so this pins its source; drafts.pg.test.ts runs the builders on Postgres.
  const source = readFileSync(join(import.meta.dirname, "queries.ts"), "utf8");
  // What each task read filters by: a builder's name, allTasks' own `where`, or the ids that `where` returned.
  const reads = [...source.matchAll(/prisma\.task\.(?:findMany|count|groupBy)\(/g)].map((m) => {
    const after = source.slice(m.index, m.index + 220);
    const by = /where(?:: (\{ id: \{ in: ids \} \}|[A-Za-z]+))?/.exec(after);
    return by ? (by[1] ?? "where") : "none";
  });
  assert.deepEqual([...reads].sort(), [
    "allTasksWhere",
    "allTasksWhere",
    "allTasksWhere",
    "allTasksWhere",
    "legacyNameWhere",
    "myDraftsWhere",
    "myDraftsWhere",
    "othersDraftsWhere",
    "todayWhere",
    "viewScopeWhere",
    "where",
    "where",
    "where",
    "{ id: { in: ids } }",
  ]);
  assert.equal((source.match(/prisma\.task\./g) ?? []).length, reads.length, "no task read this test didn't see");
  // The three bare `where`s are allTasks' own, built once at its top; the read by id is of rows that where returned.
  assert.match(source, /const where = allTasksWhere\(f, legacy\);/);
  assert.match(source, /const ids = sorted\.slice\(0, take\)\.map\(\(r\) => r\.id\);/);
});

test("owner: several picks are any of them; Unassigned is no real person", () => {
  assert.deepEqual(found({ owner: ["u:u-pieter", "c:c-zack"] }), ["roof", "gutters"]);
  assert.deepEqual(found({ owner: [NONE] }), ["legacy-zack", "legacy-bob", "deal-task"], "a legacy name has no real person behind it");
  assert.deepEqual(found({ owner: [NONE, "u:u-connor"] }), ["taxes", "legacy-zack", "legacy-bob", "deal-task"]);
  assert.deepEqual(found({ owner: ["n:Bob Smith, Jr."] }), ["legacy-bob"], "a name that holds a comma");
  assert.deepEqual(ownerWhere([]), {});
});

test("owner: a picked person also finds the imported rows that carry their name", () => {
  const legacy: LegacyNames = new Map([["c:c-zack", ["Zack Reading"]]]);
  assert.deepEqual(found({ owner: ["c:c-zack"] }), ["roof"]);
  assert.deepEqual(found({ owner: ["c:c-zack"] }, legacy), ["roof", "legacy-zack"]);
});

test("owner: a row whose imported name stands for a person is theirs alone, not Unassigned too, as on Today", () => {
  const legacy: LegacyNames = new Map([["c:c-zack", ["Zack Reading"]]]);
  assert.deepEqual(found({ owner: [NONE] }, legacy), ["legacy-bob", "deal-task"], "Zack's imported row is Zack's");
  assert.deepEqual(found({ owner: [NONE, "c:c-zack"] }, legacy), ["roof", "legacy-zack", "legacy-bob", "deal-task"]);
});

test("withKnownFilters: a status, person or property the page doesn't have goes, and everything else stays", () => {
  const known = { owner: new Set(["u:u-connor", "c:c-zack", "n:Bob Smith"]), property: new Set(["p-tam"]) };
  const q = (sp: Record<string, string>) => withKnownFilters(sp, known);
  // The tester's link: Open picked, no raw ids in the chips.
  assert.equal(q({ status: "bogus", owner: "u:nonexistent,c:zzz", property: "notreal" }), "");
  assert.equal(q({ status: "bogus", q: "porch" }), "q=porch");
  assert.equal(q({ owner: "u:u-connor,c:zzz,none", property: "p-tam,notreal" }), `owner=${encodeURIComponent("u:u-connor,none")}&property=p-tam`);
  // Nothing to change: no redirect.
  assert.equal(q({ status: "done", owner: "c:c-zack,n:Bob Smith,none", property: "p-tam,none", repeats: "1" }), null);
  assert.equal(q({}), null);
});

test("property: several picks, and 'none' for a task with no property", () => {
  assert.deepEqual(found({ property: ["p-tam"] }), ["roof"]);
  assert.deepEqual(found({ property: ["p-tam", "p-con"] }), ["roof", "gutters", "legacy-zack"]);
  assert.deepEqual(found({ property: [NONE] }), ["taxes", "legacy-bob", "deal-task"], "a deal's task has no property");
  assert.deepEqual(found({ property: ["p-con", NONE] }), ["gutters", "taxes", "legacy-zack", "legacy-bob", "deal-task"]);
  assert.deepEqual(propertyWhere([]), {});
});

test("the Repeats filter keeps only tasks that repeat", () => {
  assert.deepEqual(found({ repeats: true }), ["taxes"]);
  assert.deepEqual(found({ repeats: true, owner: ["u:u-pieter"] }), [], "it narrows with every other filter");
  assert.deepEqual(found({ repeats: true, q: "taxes", owner: ["u:u-connor"] }), ["taxes"]);
});

test("a facet's own picks are left out of its counts, the others stay on", () => {
  const f: AllFilters = { status: "open", owner: ["u:u-pieter"], property: ["p-con"], repeats: false, q: "" };
  const ids = (omit?: "owner" | "property") => TASKS.filter((t) => matches(t, allTasksWhere(f, new Map(), omit) as Row)).map((t) => t.id);
  assert.deepEqual(ids(), ["gutters"]);
  assert.deepEqual(ids("owner"), ["gutters", "legacy-zack"], "every task at that property, whoever has it");
  assert.deepEqual(ids("property"), ["gutters"], "every task Pieter has, wherever");
});

test("hidden by filters is measured against the whole view", () => {
  const scope = (s: "open" | "done" | "all") => TASKS.filter((t) => matches(t, viewScopeWhere(s) as Row)).map((t) => t.id);
  assert.equal(scope("open").length, 6);
  assert.deepEqual(scope("done"), ["done"]);
  assert.equal(scope("all").length, 7);
});

test("Done sorts the newest finished first; Open and All keep the soonest due first", () => {
  assert.deepEqual(allTasksOrderBy("done"), [{ completedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }]);
  assert.deepEqual(allTasksOrderBy("open"), [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }]);
  assert.deepEqual(allTasksOrderBy("all"), allTasksOrderBy("open"));
  // What that order does to three finished tasks, one with no finish time.
  const rows = [
    { id: "old", completedAt: new Date("2026-09-01"), createdAt: new Date("2026-01-01") },
    { id: "none", completedAt: null, createdAt: new Date("2026-08-01") },
    { id: "new", completedAt: new Date("2026-10-20"), createdAt: new Date("2026-02-01") },
  ];
  const sorted = [...rows].sort((a, b) => {
    if (a.completedAt && b.completedAt) return b.completedAt.getTime() - a.completedAt.getTime();
    if (a.completedAt) return -1;
    if (b.completedAt) return 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
  assert.deepEqual(sorted.map((r) => r.id), ["new", "old", "none"]);
});

test("every view's order ends on the id, so Show more adds rows below the ones on screen and never reshuffles them", () => {
  for (const view of ["open", "done", "all"] as const) {
    const order = allTasksOrderBy(view);
    // Imported tasks share a due date and a created time (dates only, at midnight): without a unique last key
    // Postgres may order those ties differently for LIMIT 200 than for LIMIT 100.
    assert.deepEqual(order[order.length - 1], { id: "asc" }, `${view} ends on a unique key`);
  }
});

test("counts beside the assignee rows: a person, Unassigned, and a legacy name folded into its person", () => {
  const legacy: LegacyNames = new Map([["c:c-zack", ["Zack Reading"]]]);
  const rows = [
    { assigneeUserId: "u-pieter", assigneeContactId: null, assigneeName: null, count: 4 },
    { assigneeUserId: null, assigneeContactId: "c-zack", assigneeName: null, count: 3 },
    { assigneeUserId: null, assigneeContactId: null, assigneeName: "Zack Reading", count: 2 },
    { assigneeUserId: null, assigneeContactId: null, assigneeName: "Bob Smith", count: 1 },
    { assigneeUserId: null, assigneeContactId: null, assigneeName: null, count: 6 },
  ];
  const counts = ownerCounts(rows, legacy);
  assert.equal(counts.get("u:u-pieter"), 4);
  assert.equal(counts.get("c:c-zack"), 5, "his own jobs and his imported ones");
  assert.equal(counts.get("n:Bob Smith"), 1, "a name that is nobody the list can name");
  assert.equal(counts.get(NONE), 7, "nobody behind it: Bob's imported row, not Zack's, which is his");
  assert.equal(counts.get("n:Zack Reading"), undefined, "a folded name isn't listed twice");
});

test("counts beside the property rows: 'none' is the tasks with no property", () => {
  const counts = propertyCounts([
    { propertyId: "p-tam", count: 5 },
    { propertyId: null, count: 7 },
  ]);
  assert.equal(counts.get("p-tam"), 5);
  assert.equal(counts.get(NONE), 7);
  assert.equal(counts.get("p-con"), undefined);
});

test("personRefs: the team and the contractors by their picker keys", () => {
  assert.deepEqual(
    personRefs([{ id: "1", name: null, email: "p@x.com" }], [{ id: "2", name: "Zack Reading", email: "z@x.com" }]),
    [
      { key: "u:1", name: "p@x.com", email: "p@x.com" },
      { key: "c:2", name: "Zack Reading", email: "z@x.com" },
    ],
  );
});

test("applyPatch: a bulk edit applies every one of its patches at once, a move keeping its unit", () => {
  const a = task({ id: "a", place: "415 Crescent Ave.", propertyId: "p1", unitLabel: "Rear" });
  const b = task({ id: "b" });
  const c = task({ id: "c" });
  const out = applyPatch([a, b, c], {
    kind: "many",
    patches: [
      { kind: "place", id: "a", propertyId: "p2", place: "118 Congress St.", unitLabel: "Rear" },
      { kind: "status", id: "b", status: "WAITING" },
      { kind: "dates", changes: [{ id: "a", field: "dueDate", value: "2026-11-20" }] },
    ],
  });
  assert.deepEqual([out[0].propertyId, out[0].place, out[0].unitLabel, out[0].due], ["p2", "118 Congress St.", "Rear", "2026-11-20"]);
  assert.equal(out[1].status, "WAITING");
  assert.equal(out[2], c, "an untouched row is the same object");
});
