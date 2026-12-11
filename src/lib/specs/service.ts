import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import type { Ymd } from "@/lib/dates";
import * as core from "./core";

/**
 * Deal specs (docs/specs/deal-specs.md): the app's one way to write them. Server actions authenticate and parse,
 * then call in; the rules live in core.ts. Each write refreshes the pages that show a spec: its own page, the
 * deal's sheet, the property page's Spec section and the contractor link.
 */

async function revalidateSpec(specId: string): Promise<void> {
  const s = await prisma.spec.findUnique({ where: { id: specId }, select: { dealId: true } });
  if (s) {
    revalidatePath(`/deals/${s.dealId}/spec`);
    revalidatePath(`/deals/${s.dealId}`);
  }
  revalidatePath("/properties/[id]", "page");
  revalidatePath("/specs");
}

export type { Assignee, By, LineInput, LinePatch, LineSnapshot, RowPatch } from "./core";

/** The Closed gate's question (S1), asked before a stage pick saves so the page can offer Add spec. */
export async function specReady(dealId: string): Promise<boolean> {
  return core.canClose(prisma, dealId);
}

export async function ensureSpec(dealId: string, by: core.By): Promise<{ id: string }> {
  const spec = await core.ensureSpec(prisma, dealId, by);
  revalidatePath("/specs");
  return spec;
}

export async function setCloseOn(specId: string, closeOn: Ymd | null, by: core.By): Promise<void> {
  await core.setCloseOn(prisma, specId, closeOn, by);
  await revalidateSpec(specId);
}

export async function setLink(specId: string, on: boolean): Promise<{ token: string | null }> {
  const r = await core.setLink(prisma, specId, on);
  await revalidateSpec(specId);
  return r;
}

export async function addCategory(name: string): Promise<{ id: string; name: string }> {
  const r = await core.addCategory(prisma, name);
  revalidatePath("/deals/[id]/spec", "page");
  return r;
}

export async function setSectionPrice(specId: string, categoryId: string, price: number | null, by: core.By): Promise<void> {
  await core.setSectionPrice(prisma, specId, categoryId, price, by);
  await revalidateSpec(specId);
}

export async function addLine(specId: string, categoryId: string, input: core.LineInput, by: core.By): Promise<{ id: string }> {
  const r = await core.addLine(prisma, specId, categoryId, input, by);
  await revalidateSpec(specId);
  return r;
}

export async function patchLine(lineId: string, patch: core.LinePatch, by: core.By): Promise<void> {
  const { specId } = await core.patchLine(prisma, lineId, patch, by);
  await revalidateSpec(specId);
}

export async function deleteLine(lineId: string, by: core.By): Promise<core.LineSnapshot> {
  const s = await core.deleteLine(prisma, lineId, by);
  await revalidateSpec(s.specId);
  return s;
}

export async function restoreLine(s: core.LineSnapshot, by: core.By): Promise<void> {
  await core.restoreLine(prisma, s, by);
  await revalidateSpec(s.specId);
}

export async function addRow(specId: string, label: string, by: core.By): Promise<{ id: string }> {
  const r = await core.addRow(prisma, specId, label, by);
  await revalidateSpec(specId);
  return r;
}

export async function patchRow(rowId: string, patch: core.RowPatch, by: core.By): Promise<void> {
  const { specId } = await core.patchRow(prisma, rowId, patch, by);
  await revalidateSpec(specId);
}

export async function deleteRow(rowId: string, by: core.By): Promise<void> {
  const { specId } = await core.deleteRow(prisma, rowId, by);
  await revalidateSpec(specId);
}

export async function startRehabFromSpec(rehabId: string, specId: string): Promise<{ lines: number }> {
  const r = await core.startRehabFromSpec(prisma, rehabId, specId);
  revalidatePath("/draws", "layout");
  revalidatePath(`/draws/${rehabId}`);
  revalidatePath("/properties/[id]", "page");
  return r;
}
