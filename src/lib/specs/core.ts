import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { FieldError } from "@/lib/action-result";
import { ymdToDate, type Ymd } from "@/lib/dates";
import { canStartAfter, sectionFigures, specCounts } from "./figures";

/**
 * The rules every deal spec write keeps (docs/specs/deal-specs.md), on whatever client the caller hands in: the
 * app's, through service.ts, or a test's. Each write is one transaction, and a refusal is a FieldError keyed by
 * the field it's about. Money arrives as dollars with at most two decimals. A spec whose deal is Closed is the
 * buying record (S7): every write to it is refused.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export type By = { id: string } | null;

export const FROZEN = "This deal is closed, so its spec is read only.";
export const NOT_FOUND = "That spec is gone. Reload the page.";
export const DEAL_GONE = "That deal is gone. Reload the page.";
export const LINE_TEXT_NEEDED = "Say what gets done.";
export const CATEGORY_NAME_NEEDED = "Name the category.";
export const ROW_NAME_NEEDED = "Name the row.";
export const AFTER_LOOP = "That row already starts after this one. Pick another.";
export const ROW_NOT_EXTRA = "This row belongs to its category. Empty the category to remove it.";
export const NO_SPEC_YET = "Add a spec before moving this deal to Closed.";
export const REHAB_HAS_LINES = "This rehab already has its budget. Edit the lines here instead.";
export const NOTHING_PRICED = "The spec has no category with an estimate yet.";

/** "Category Name" as the shared list's key: lowercased, single spaces. */
export function specCategoryKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function categoryExistsMessage(name: string): string {
  return `${name} is already on the list.`;
}

const money = (n: number | null): string | null => (n == null ? null : n.toFixed(2));

async function editable(tx: Tx, specId: string, by: By): Promise<void> {
  const s = await tx.spec.findUnique({ where: { id: specId }, select: { frozenAt: true } });
  if (!s) throw new FieldError({ spec: NOT_FOUND });
  if (s.frozenAt) throw new FieldError({ spec: FROZEN });
  await tx.spec.update({ where: { id: specId }, data: { updatedByUserId: by?.id ?? null } });
}

// ---------------------------------------------------------------------------
// The spec
// ---------------------------------------------------------------------------

/** Add spec (S1): the deal's spec, made on the first visit to its page. A Closed deal gets one already frozen. */
export async function ensureSpec(db: Db, dealId: string, by: By): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    const deal = await tx.deal.findUnique({ where: { id: dealId }, select: { status: true, spec: { select: { id: true } } } });
    if (!deal) throw new FieldError({ spec: DEAL_GONE });
    if (deal.spec) return deal.spec;
    return tx.spec.create({
      data: { dealId, updatedByUserId: by?.id ?? null, frozenAt: deal.status === "CLOSED!" ? new Date() : null },
      select: { id: true },
    });
  });
}

export async function setCloseOn(db: Db, specId: string, closeOn: Ymd | null, by: By): Promise<void> {
  await db.$transaction(async (tx) => {
    await editable(tx, specId, by);
    await tx.spec.update({ where: { id: specId }, data: { closeOn: ymdToDate(closeOn) } });
  });
}

/** The contractor link (S5): on makes a token the first time and reuses it after; off keeps it, dead. */
export async function setLink(db: Db, specId: string, on: boolean): Promise<{ token: string | null }> {
  return db.$transaction(async (tx) => {
    const s = await tx.spec.findUnique({ where: { id: specId }, select: { linkToken: true } });
    if (!s) throw new FieldError({ spec: NOT_FOUND });
    if (!on) {
      await tx.spec.update({ where: { id: specId }, data: { linkOffAt: new Date() } });
      return { token: s.linkToken };
    }
    const token = s.linkToken ?? randomBytes(18).toString("base64url");
    await tx.spec.update({ where: { id: specId }, data: { linkToken: token, linkOffAt: null } });
    return { token };
  });
}

/**
 * The Closed gate and the freeze (deal-specs.md S1, S7). `canClose` answers before the stage is written;
 * `setFrozen` follows it, on the same transaction as the stage when the caller has one.
 */
export async function canClose(tx: Tx | Db, dealId: string): Promise<boolean> {
  const spec = await tx.spec.findUnique({
    where: { dealId },
    select: { sections: { select: { price: true, lines: { select: { price: true, optional: true, included: true } } } } },
  });
  return !!spec && specCounts(spec.sections.map(sectionIn));
}

export async function setFrozen(tx: Tx | Db, dealId: string, frozen: boolean): Promise<void> {
  await tx.spec.updateMany({ where: { dealId, frozenAt: frozen ? null : { not: null } }, data: { frozenAt: frozen ? new Date() : null } });
}

function sectionIn(s: { price: Prisma.Decimal | null; lines: { price: Prisma.Decimal | null; optional: boolean; included: boolean }[] }) {
  return {
    price: s.price == null ? null : Number(s.price),
    lines: s.lines.map((l) => ({ price: l.price == null ? null : Number(l.price), optional: l.optional, included: l.included })),
  };
}

// ---------------------------------------------------------------------------
// Categories and their lines
// ---------------------------------------------------------------------------

/** A category on the shared list (S3), added from any spec, at the end of the list. */
export async function addCategory(db: Db, name: string): Promise<{ id: string; name: string }> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new FieldError({ name: CATEGORY_NAME_NEEDED });
  return db.$transaction(async (tx) => {
    const key = specCategoryKey(clean);
    const dup = await tx.specCategory.findUnique({ where: { key }, select: { name: true } });
    if (dup) throw new FieldError({ name: categoryExistsMessage(dup.name) });
    const last = await tx.specCategory.aggregate({ _max: { position: true } });
    return tx.specCategory.create({ data: { name: clean, key, position: (last._max.position ?? 0) + 1 }, select: { id: true, name: true } });
  });
}

/**
 * The category's section on this spec, made the first time Pieter types into it, with its timeline row. The
 * row starts after the row above it (S6): the nearest earlier category's row, or close.
 */
async function sectionFor(tx: Tx, specId: string, categoryId: string): Promise<{ id: string }> {
  const found = await tx.specSection.findUnique({ where: { specId_categoryId: { specId, categoryId } }, select: { id: true } });
  if (found) return found;
  const category = await tx.specCategory.findUnique({ where: { id: categoryId }, select: { position: true } });
  if (!category) throw new FieldError({ spec: "That category is gone. Reload the page." });
  const above = await tx.specRow.findFirst({
    where: { specId, section: { category: { position: { lt: category.position } } } },
    orderBy: { section: { category: { position: "desc" } } },
    select: { id: true },
  });
  const section = await tx.specSection.create({ data: { specId, categoryId }, select: { id: true } });
  await tx.specRow.create({ data: { specId, sectionId: section.id, afterId: above?.id ?? null } });
  return section;
}

/** The category's own price (S4). Null clears it. Ignored by the figures once a line carries a price. */
export async function setSectionPrice(db: Db, specId: string, categoryId: string, price: number | null, by: By): Promise<void> {
  await db.$transaction(async (tx) => {
    await editable(tx, specId, by);
    const s = await sectionFor(tx, specId, categoryId);
    await tx.specSection.update({ where: { id: s.id }, data: { price: money(price) } });
  });
}

export interface LineInput {
  text: string;
  price: number | null;
  optional: boolean;
}

export async function addLine(db: Db, specId: string, categoryId: string, input: LineInput, by: By): Promise<{ id: string }> {
  const text = input.text.trim();
  if (!text) throw new FieldError({ text: LINE_TEXT_NEEDED });
  return db.$transaction(async (tx) => {
    await editable(tx, specId, by);
    const s = await sectionFor(tx, specId, categoryId);
    const last = await tx.specLine.aggregate({ where: { sectionId: s.id }, _max: { position: true } });
    return tx.specLine.create({
      data: { sectionId: s.id, position: (last._max.position ?? 0) + 1, text, price: money(input.price), optional: input.optional },
      select: { id: true },
    });
  });
}

export type LinePatch = Partial<LineInput & { included: boolean }>;

async function lineSpec(tx: Tx, lineId: string): Promise<{ specId: string }> {
  const l = await tx.specLine.findUnique({ where: { id: lineId }, select: { section: { select: { specId: true } } } });
  if (!l) throw new FieldError({ spec: "That line is gone. Reload the page." });
  return { specId: l.section.specId };
}

export async function patchLine(db: Db, lineId: string, patch: LinePatch, by: By): Promise<{ specId: string }> {
  if (patch.text !== undefined && !patch.text.trim()) throw new FieldError({ text: LINE_TEXT_NEEDED });
  return db.$transaction(async (tx) => {
    const { specId } = await lineSpec(tx, lineId);
    await editable(tx, specId, by);
    await tx.specLine.update({
      where: { id: lineId },
      data: {
        ...(patch.text !== undefined ? { text: patch.text.trim() } : {}),
        ...(patch.price !== undefined ? { price: money(patch.price) } : {}),
        ...(patch.optional !== undefined ? { optional: patch.optional, ...(patch.optional ? {} : { included: false }) } : {}),
        ...(patch.included !== undefined ? { included: patch.included } : {}),
      },
    });
    return { specId };
  });
}

/** What Undo needs to put a deleted line back where it was. */
export interface LineSnapshot {
  specId: string;
  sectionId: string;
  position: number;
  text: string;
  price: number | null;
  optional: boolean;
  included: boolean;
}

export async function deleteLine(db: Db, lineId: string, by: By): Promise<LineSnapshot> {
  return db.$transaction(async (tx) => {
    const l = await tx.specLine.findUnique({ where: { id: lineId }, include: { section: { select: { specId: true } } } });
    if (!l) throw new FieldError({ spec: "That line is gone. Reload the page." });
    await editable(tx, l.section.specId, by);
    await tx.specLine.delete({ where: { id: lineId } });
    return {
      specId: l.section.specId,
      sectionId: l.sectionId,
      position: l.position,
      text: l.text,
      price: l.price == null ? null : Number(l.price),
      optional: l.optional,
      included: l.included,
    };
  });
}

export async function restoreLine(db: Db, s: LineSnapshot, by: By): Promise<void> {
  await db.$transaction(async (tx) => {
    await editable(tx, s.specId, by);
    const section = await tx.specSection.findUnique({ where: { id: s.sectionId }, select: { specId: true } });
    if (!section || section.specId !== s.specId) throw new FieldError({ spec: NOT_FOUND });
    await tx.specLine.create({ data: { sectionId: s.sectionId, position: s.position, text: s.text, price: money(s.price), optional: s.optional, included: s.included } });
  });
}

// ---------------------------------------------------------------------------
// Timeline rows
// ---------------------------------------------------------------------------

/** An extra row (S9), at the end, starting after the last row. */
export async function addRow(db: Db, specId: string, label: string, by: By): Promise<{ id: string }> {
  const clean = label.trim();
  if (!clean) throw new FieldError({ label: ROW_NAME_NEEDED });
  return db.$transaction(async (tx) => {
    await editable(tx, specId, by);
    const rows = await tx.specRow.findMany({
      where: { specId },
      select: { id: true, sectionId: true, position: true, createdAt: true, section: { select: { category: { select: { position: true } } } } },
    });
    // The last row in the page's order: category rows by category, then extras by position.
    const ordered = [...rows].sort(rowOrder);
    const lastExtra = rows.filter((r) => !r.sectionId).reduce((m, r) => Math.max(m, r.position), 0);
    return tx.specRow.create({
      data: { specId, label: clean, position: lastExtra + 1, afterId: ordered.at(-1)?.id ?? null },
      select: { id: true },
    });
  });
}

type Orderable = { sectionId: string | null; position: number; createdAt: Date; section: { category: { position: number } } | null };

/** The timeline's order: category rows in the list's order, then the extra rows as added. */
export function rowOrder(a: Orderable, b: Orderable): number {
  const ka = a.section ? [0, a.section.category.position] : [1, a.position];
  const kb = b.section ? [0, b.section.category.position] : [1, b.position];
  return ka[0] - kb[0] || ka[1] - kb[1] || a.createdAt.getTime() - b.createdAt.getTime();
}

/** Who works a row, as the assignee picker gives it. */
export type Assignee = { userId: string } | { contactId: string } | null;

export interface RowPatch {
  label?: string;
  days?: number | null;
  afterId?: string | null;
  lagDays?: number;
  assignee?: Assignee;
}

export async function patchRow(db: Db, rowId: string, patch: RowPatch, by: By): Promise<{ specId: string }> {
  return db.$transaction(async (tx) => {
    const row = await tx.specRow.findUnique({ where: { id: rowId }, select: { specId: true, sectionId: true } });
    if (!row) throw new FieldError({ spec: "That row is gone. Reload the page." });
    await editable(tx, row.specId, by);
    const data: Prisma.SpecRowUncheckedUpdateInput = {};
    if (patch.label !== undefined) {
      if (row.sectionId) throw new FieldError({ label: ROW_NOT_EXTRA });
      if (!patch.label.trim()) throw new FieldError({ label: ROW_NAME_NEEDED });
      data.label = patch.label.trim();
    }
    if (patch.days !== undefined) data.days = patch.days == null ? null : Math.max(1, Math.round(patch.days));
    if (patch.lagDays !== undefined) data.lagDays = Math.max(0, Math.round(patch.lagDays));
    if (patch.afterId !== undefined) {
      const rows = await tx.specRow.findMany({ where: { specId: row.specId }, select: { id: true, afterId: true, days: true, lagDays: true } });
      if (patch.afterId !== null && !rows.some((r) => r.id === patch.afterId)) throw new FieldError({ afterId: "That row is gone. Pick another." });
      if (!canStartAfter(rows.map((r) => ({ ...r, shown: true })), rowId, patch.afterId)) throw new FieldError({ afterId: AFTER_LOOP });
      data.afterId = patch.afterId;
      // A new "after" puts the bar right after it; an old drag doesn't carry over.
      if (patch.lagDays === undefined) data.lagDays = 0;
    }
    if (patch.assignee !== undefined) {
      const a = patch.assignee;
      data.assigneeUserId = a && "userId" in a ? a.userId : null;
      data.assigneeContactId = a && "contactId" in a ? a.contactId : null;
    }
    await tx.specRow.update({ where: { id: rowId }, data });
    return { specId: row.specId };
  });
}

/** An extra row goes; the rows that started after it start after what it did, so nothing jumps to close. */
export async function deleteRow(db: Db, rowId: string, by: By): Promise<{ specId: string }> {
  return db.$transaction(async (tx) => {
    const row = await tx.specRow.findUnique({ where: { id: rowId }, select: { specId: true, sectionId: true, afterId: true } });
    if (!row) throw new FieldError({ spec: "That row is gone. Reload the page." });
    if (row.sectionId) throw new FieldError({ spec: ROW_NOT_EXTRA });
    await editable(tx, row.specId, by);
    await tx.specRow.updateMany({ where: { afterId: rowId }, data: { afterId: row.afterId } });
    await tx.specRow.delete({ where: { id: rowId } });
    return { specId: row.specId };
  });
}

// ---------------------------------------------------------------------------
// Start from the spec (S2)
// ---------------------------------------------------------------------------

/**
 * The rehab's budget from a spec: one line per category with an estimate above zero, named for the category,
 * original = its estimate, linked back so its sheet shows the work lines. Refused once the rehab has lines.
 */
export async function startRehabFromSpec(db: Db, rehabId: string, specId: string): Promise<{ lines: number }> {
  return db.$transaction(async (tx) => {
    const rehab = await tx.rehab.findUnique({ where: { id: rehabId }, select: { doneAt: true, _count: { select: { lines: true } } } });
    if (!rehab) throw new FieldError({ rehab: "That rehab is gone. Reload the page." });
    if (rehab.doneAt) throw new FieldError({ rehab: "This rehab is marked done. Reopen it to change it." });
    if (rehab._count.lines > 0) throw new FieldError({ rehab: REHAB_HAS_LINES });
    const spec = await tx.spec.findUnique({
      where: { id: specId },
      select: {
        sections: {
          select: { id: true, price: true, category: { select: { name: true, position: true } }, lines: { select: { price: true, optional: true, included: true } } },
        },
      },
    });
    if (!spec) throw new FieldError({ rehab: NOT_FOUND });
    const lines = spec.sections
      .map((s) => ({ s, f: sectionFigures(sectionIn(s)) }))
      .filter(({ f }) => f.estimate > 0)
      .sort((a, b) => a.s.category.position - b.s.category.position);
    if (lines.length === 0) throw new FieldError({ rehab: NOTHING_PRICED });
    await tx.rehabLine.createMany({
      data: lines.map(({ s, f }, i) => ({ rehabId, position: i + 1, name: s.category.name, original: f.estimate.toFixed(2), specSectionId: s.id })),
    });
    return { lines: lines.length };
  });
}
