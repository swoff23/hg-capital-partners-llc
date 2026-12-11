import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { FieldError } from "@/lib/action-result";
import { createRehab, deleteRehab } from "@/lib/draws/core";
import { makeClient } from "@/lib/db-client";
import { scratchRows } from "@/lib/scratch-rows";
import {
  AFTER_LOOP,
  FROZEN,
  REHAB_HAS_LINES,
  addLine,
  addRow,
  canClose,
  deleteLine,
  deleteRow,
  ensureSpec,
  patchLine,
  patchRow,
  restoreLine,
  setFrozen,
  setLink,
  setSectionPrice,
  startRehabFromSpec,
} from "./core";

/**
 * The spec rules on a real Postgres (docs/specs/deal-specs.md): the Closed gate's test, the freeze, rows and their
 * "after" chain, the contractor link and Start from the spec. Opt-in like src/lib/draws/core.pg.test.ts: `npm test`
 * skips it unless HG_SCRATCH_DATABASE_URL names a local scratch database with the migrations applied (the standard
 * categories come from the migration). It removes what it adds. Figures are made up.
 *
 *   HG_SCRATCH_DATABASE_URL=postgresql://<you>@localhost:5432/hg_specs_scratch npx tsx --test src/lib/specs/core.pg.test.ts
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
const skip = isLocalScratch(URL_ENV)
  ? false
  : "set HG_SCRATCH_DATABASE_URL to a local scratch database to run this";

let prisma: PrismaClient;
const made = scratchRows(() => prisma);
const run = randomUUID().slice(0, 8);
const rehabIds: string[] = [];

async function deal(street: string, status = "TBD"): Promise<string> {
  return (
    await made.deal({ address: `${street}, Buffalo, NY 14213 ${run}`, status })
  ).id;
}

const category = async (key: string) =>
  (
    await prisma.specCategory.findUniqueOrThrow({
      where: { key },
      select: { id: true },
    })
  ).id;

async function refusal(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (err) {
    if (err instanceof FieldError)
      return err.fieldErrors as Record<string, string>;
    throw err;
  }
  assert.fail("expected a refusal");
}

before(async () => {
  if (skip) return;
  prisma = makeClient({ DATABASE_URL: URL_ENV, NODE_ENV: "test" } as never);
  await made.takeTurn(URL_ENV);
});

after(async () => {
  if (skip) return;
  for (const id of rehabIds) await deleteRehab(prisma, id).catch(() => {});
  await made.remove();
  await prisma.$disconnect();
});

test(
  "a deal can close once one category has an estimate above zero",
  { skip },
  async () => {
    const d = await deal("1 Gate Street");
    assert.equal(await canClose(prisma, d), false, "no spec");
    const { id } = await ensureSpec(prisma, d, null);
    assert.equal(await canClose(prisma, d), false, "an empty spec");
    const line = await addLine(
      prisma,
      id,
      await category("plumbing"),
      { text: "Optional tub", price: 900, optional: true },
      null,
    );
    assert.equal(
      await canClose(prisma, d),
      false,
      "only an optional line left out",
    );
    await patchLine(prisma, line.id, { included: true }, null);
    assert.equal(
      await canClose(prisma, d),
      true,
      "the optional line counted in",
    );
  },
);

test(
  "a closed deal's spec is read only, and opens again when the deal leaves Closed",
  { skip },
  async () => {
    const d = await deal("2 Freeze Street");
    const { id } = await ensureSpec(prisma, d, null);
    const paint = await category("paint");
    await setSectionPrice(prisma, id, paint, 4000, null);
    await setFrozen(prisma, d, true);
    assert.deepEqual(
      await refusal(setSectionPrice(prisma, id, paint, 5000, null)),
      { spec: FROZEN },
    );
    assert.deepEqual(
      await refusal(addRow(prisma, id, "Tenant acquisition", null)),
      { spec: FROZEN },
    );
    await setFrozen(prisma, d, false);
    await setSectionPrice(prisma, id, paint, 5000, null);
    const section = await prisma.specSection.findUniqueOrThrow({
      where: { specId_categoryId: { specId: id, categoryId: paint } },
    });
    assert.equal(Number(section.price), 5000);
  },
);

test("a spec made on a Closed deal starts frozen", { skip }, async () => {
  const d = await deal("3 Closed Street", "CLOSED!");
  const { id } = await ensureSpec(prisma, d, null);
  const spec = await prisma.spec.findUniqueOrThrow({ where: { id } });
  assert.ok(spec.frozenAt);
});

test(
  "a category's row starts after the nearest earlier category, and a loop is refused",
  { skip },
  async () => {
    const d = await deal("4 Rows Street");
    const { id } = await ensureSpec(prisma, d, null);
    await addLine(
      prisma,
      id,
      await category("framing & demolition"),
      { text: "Demo", price: 1000, optional: false },
      null,
    );
    await addLine(
      prisma,
      id,
      await category("electric"),
      { text: "Panel", price: 2000, optional: false },
      null,
    );
    // Plumbing sits between them in job order, so it follows Framing even though it was filled last.
    await addLine(
      prisma,
      id,
      await category("plumbing"),
      { text: "Heater", price: 1500, optional: false },
      null,
    );
    const rows = await prisma.specRow.findMany({
      where: { specId: id },
      include: { section: { include: { category: true } } },
    });
    const by = (name: string) =>
      rows.find((r) => r.section?.category.name === name)!;
    assert.equal(by("Framing & Demolition").afterId, null);
    assert.equal(by("Plumbing").afterId, by("Framing & Demolition").id);
    assert.equal(by("Electric").afterId, by("Framing & Demolition").id);

    assert.deepEqual(
      await refusal(
        patchRow(
          prisma,
          by("Framing & Demolition").id,
          { afterId: by("Plumbing").id },
          null,
        ),
      ),
      { afterId: AFTER_LOOP },
    );
    await patchRow(
      prisma,
      by("Electric").id,
      { afterId: by("Plumbing").id, days: 4, lagDays: 2 },
      null,
    );
    const electric = await prisma.specRow.findUniqueOrThrow({
      where: { id: by("Electric").id },
    });
    assert.deepEqual(
      [electric.afterId, electric.days, electric.lagDays],
      [by("Plumbing").id, 4, 2],
    );
    // A new "after" alone starts it right after, with no wait carried over.
    await patchRow(
      prisma,
      by("Electric").id,
      { afterId: by("Framing & Demolition").id },
      null,
    );
    assert.equal(
      (
        await prisma.specRow.findUniqueOrThrow({
          where: { id: by("Electric").id },
        })
      ).lagDays,
      0,
    );
  },
);

test(
  "deleting an added row moves the rows after it up to where it started",
  { skip },
  async () => {
    const d = await deal("5 Extra Street");
    const { id } = await ensureSpec(prisma, d, null);
    await addLine(
      prisma,
      id,
      await category("paint"),
      { text: "Walls", price: 3000, optional: false },
      null,
    );
    const a = await addRow(prisma, id, "Permits office", null);
    const b = await addRow(prisma, id, "Tenant acquisition", null);
    const paintRow = await prisma.specRow.findFirstOrThrow({
      where: { specId: id, sectionId: { not: null } },
    });
    assert.equal(
      (await prisma.specRow.findUniqueOrThrow({ where: { id: a.id } })).afterId,
      paintRow.id,
    );
    assert.equal(
      (await prisma.specRow.findUniqueOrThrow({ where: { id: b.id } })).afterId,
      a.id,
    );
    await deleteRow(prisma, a.id, null);
    assert.equal(
      (await prisma.specRow.findUniqueOrThrow({ where: { id: b.id } })).afterId,
      paintRow.id,
    );
  },
);

test("a deleted line comes back where it was with Undo", { skip }, async () => {
  const d = await deal("6 Undo Street");
  const { id } = await ensureSpec(prisma, d, null);
  const cat = await category("trim");
  await addLine(
    prisma,
    id,
    cat,
    { text: "Baseboards", price: 800, optional: false },
    null,
  );
  const doors = await addLine(
    prisma,
    id,
    cat,
    { text: "Door casing", price: 600, optional: false },
    null,
  );
  await addLine(
    prisma,
    id,
    cat,
    { text: "Crown", price: 400, optional: false },
    null,
  );
  const snap = await deleteLine(prisma, doors.id, null);
  await restoreLine(prisma, snap, null);
  const lines = await prisma.specLine.findMany({
    where: { sectionId: snap.sectionId },
    orderBy: { position: "asc" },
  });
  assert.deepEqual(
    lines.map((l) => l.text),
    ["Baseboards", "Door casing", "Crown"],
  );
});

test(
  "the contractor link keeps its token when turned off and on again",
  { skip },
  async () => {
    const d = await deal("7 Link Street");
    const { id } = await ensureSpec(prisma, d, null);
    const first = await setLink(prisma, id, true);
    await setLink(prisma, id, false);
    assert.ok(
      (await prisma.spec.findUniqueOrThrow({ where: { id } })).linkOffAt,
    );
    const again = await setLink(prisma, id, true);
    assert.equal(again.token, first.token);
    assert.equal(
      (await prisma.spec.findUniqueOrThrow({ where: { id } })).linkOffAt,
      null,
    );
  },
);

test(
  "Start from the spec makes a budget line per priced category, linked to it, once",
  { skip },
  async () => {
    const d = await deal("8 Budget Street");
    const { id } = await ensureSpec(prisma, d, null);
    await addLine(
      prisma,
      id,
      await category("electric"),
      { text: "Panel", price: 2000, optional: false },
      null,
    );
    await addLine(
      prisma,
      id,
      await category("framing & demolition"),
      { text: "Demo", price: 1000, optional: false },
      null,
    );
    await addLine(
      prisma,
      id,
      await category("flooring & tile"),
      { text: "Optional tile", price: 700, optional: true },
      null,
    );
    const property = await made.property({
      address: `8 Budget Street, Buffalo, NY 14213 ${run}`,
    });
    const r = await createRehab(
      prisma,
      { propertyId: property.id, holdback: 10000, lender: null },
      null,
    );
    rehabIds.push(r.id);

    assert.deepEqual(await startRehabFromSpec(prisma, r.id, id), { lines: 2 });
    const lines = await prisma.rehabLine.findMany({
      where: { rehabId: r.id },
      orderBy: { position: "asc" },
      include: { specSection: { include: { category: true } } },
    });
    assert.deepEqual(
      lines.map((l) => [
        l.name,
        Number(l.original),
        l.specSection?.category.name,
      ]),
      [
        ["Framing & Demolition", 1000, "Framing & Demolition"],
        ["Electric", 2000, "Electric"],
      ],
    );
    assert.deepEqual(await refusal(startRehabFromSpec(prisma, r.id, id)), {
      rehab: REHAB_HAS_LINES,
    });
  },
);
