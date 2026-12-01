import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { makeClient } from "@/lib/db-client";
import { scratchRows } from "@/lib/scratch-rows";
import { upsertAutoTaskWith } from "./auto-tasks";
import * as core from "./core";
import type { Principal } from "./core";

/**
 * A property's key-date reminder on a real Postgres (auto-tasks.ts): an open
 * reminder follows its date, a Done one is never retitled, and next year's
 * date makes a new reminder while the Done one keeps its history, or takes
 * over the open copy a repeat made.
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
const reminder: Principal = { kind: "system", label: "Property reminder" };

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

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

async function setup(name: string) {
  const property = await made.property({ address: `${run} ${name} St` });
  const autoKey = `${property.id}:propertyTax`;
  const sync = (due: string) => upsertAutoTaskWith(prisma, autoKey, property.id, `Property tax due ${due}`, day(due), reminder);
  const tasks = () =>
    prisma.task.findMany({ where: { propertyId: property.id }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, status: true, dueDate: true, autoKey: true } });
  return { autoKey, sync, tasks };
}

test("an open reminder follows its date and stays one task", { skip, timeout }, async () => {
  const { autoKey, sync, tasks } = await setup("Open");
  await sync("2027-01-10");
  await sync("2027-01-10");
  await sync("2027-01-12");
  const rows = await tasks();
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { id: rows[0].id, title: "Property tax due 2027-01-12", status: "OPEN", dueDate: day("2027-01-12"), autoKey });
});

test("a Done reminder is left alone for the same date, and next year's date makes a new one", { skip, timeout }, async () => {
  const { autoKey, sync, tasks } = await setup("Done");
  await sync("2027-01-10");
  const [first] = await tasks();
  await prisma.task.update({ where: { id: first.id }, data: { status: "DONE", completedAt: new Date() } });

  // Another key date on the property is saved: the sync runs again with this one unchanged.
  await sync("2027-01-10");
  assert.equal((await tasks()).length, 1, "no second reminder for a date already handled");
  // An earlier date (a typo fixed after the bill was paid) doesn't reopen it either.
  await sync("2027-01-08");
  assert.equal((await tasks()).length, 1);

  await sync("2028-01-10");
  const [done, next] = await tasks();
  assert.deepEqual(done, { id: first.id, title: "Property tax due 2027-01-10", status: "DONE", dueDate: day("2027-01-10"), autoKey: null }, "the Done one keeps its title and date");
  assert.deepEqual(next, { id: next.id, title: "Property tax due 2028-01-10", status: "OPEN", dueDate: day("2028-01-10"), autoKey });

  // The new one is the reminder now, so it follows the date.
  await sync("2028-01-11");
  const after = await tasks();
  assert.equal(after.length, 2);
  assert.equal(after[1].title, "Property tax due 2028-01-11");
});

test("a reminder a partner canceled gets a new one when the date moves on", { skip, timeout }, async () => {
  const { sync, tasks } = await setup("Canceled");
  await sync("2027-01-10");
  const [first] = await tasks();
  await prisma.task.update({ where: { id: first.id }, data: { status: "CANCELED", completedAt: new Date() } });
  await sync("2027-01-10");
  assert.equal((await tasks()).length, 1);
  await sync("2028-01-10");
  const rows = await tasks();
  assert.deepEqual(
    rows.map((t) => [t.status, t.title]),
    [
      ["CANCELED", "Property tax due 2027-01-10"],
      ["OPEN", "Property tax due 2028-01-10"],
    ],
  );
});

test("a reminder a partner made repeat: next year's date takes over its open copy instead of making a second one", { skip, timeout }, async () => {
  const { autoKey, sync, tasks } = await setup("Repeat");
  await sync("2027-01-10");
  const [first] = await tasks();
  await prisma.task.update({ where: { id: first.id }, data: { repeatRule: { freq: "yearly", interval: 1 } } });
  await prisma.$transaction((tx) => core.setStatus(tx, first.id, "DONE", reminder, {}, new Date("2027-01-12T15:00:00Z")));
  const [, copy] = await tasks();
  assert.ok(copy, "the repeat made its copy");
  assert.equal(copy.status, "OPEN");
  assert.equal(copy.autoKey, null);

  await sync("2028-01-10");
  const rows = await tasks();
  assert.equal(rows.length, 2, "no second open reminder for one bill");
  assert.deepEqual(rows[0], { id: first.id, title: "Property tax due 2027-01-10", status: "DONE", dueDate: day("2027-01-10"), autoKey: null });
  assert.deepEqual(rows[1], { id: copy.id, title: "Property tax due 2028-01-10", status: "OPEN", dueDate: day("2028-01-10"), autoKey });
});
