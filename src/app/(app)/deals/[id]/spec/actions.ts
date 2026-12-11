"use server";
import { z } from "zod";
import {
  FieldError,
  NUMBER_TOO_BIG,
  type ActionResult,
} from "@/lib/action-result";
import { requireUser } from "@/lib/auth";
import { readNumber } from "@/lib/money";
import { withResult } from "@/lib/server-action";
import * as specs from "@/lib/specs/service";

/**
 * Deal spec writes (docs/specs/deal-specs.md). Authenticate, check the shape, read the money, call the specs
 * service; the rules live in src/lib/specs/core.ts and come back as a FieldError, which withResult turns into the
 * result the field or toast shows. Partners only: requireUser admits staff logins, never a contractor's.
 */

const id = z.string().min(1).max(64);
const raw = z.string().max(40).nullable();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();
const MAX = 9_999_999_999.99;

/** A money field's text as whole-or-cents dollars; blank is null. */
function amount(
  field: string,
  value: string | null | undefined,
): number | null {
  const read = readNumber("money", (value ?? "").trim());
  if (!read.ok) throw new FieldError({ [field]: read.message });
  if (read.value == null) return null;
  if (read.value < 0)
    throw new FieldError({ [field]: "Enter an amount of zero or more." });
  if (read.value > MAX) throw new FieldError({ [field]: NUMBER_TOO_BIG });
  return Math.round(read.value * 100) / 100;
}

async function by() {
  const user = await requireUser();
  return { id: user.id };
}

/** Add spec, from the deal sheet: makes the spec if there isn't one, then the page opens it. */
export async function ensureSpecAction(
  dealId: string,
): Promise<ActionResult<{ id: string }>> {
  return withResult("ensureSpec", async () =>
    specs.ensureSpec(id.parse(dealId), await by()),
  );
}

/** Closed picked: does the deal have a spec that counts? The stage save checks again either way. */
export async function specReadyAction(
  dealId: string,
): Promise<ActionResult<{ ready: boolean }>> {
  return withResult("specReady", async () => {
    await requireUser();
    return { ready: await specs.specReady(id.parse(dealId)) };
  });
}

export async function setCloseOnAction(
  specId: string,
  closeOn: string | null,
): Promise<ActionResult> {
  return withResult("setSpecCloseOn", async () =>
    specs.setCloseOn(id.parse(specId), day.parse(closeOn), await by()),
  );
}

export async function setLinkAction(
  specId: string,
  on: boolean,
): Promise<ActionResult<{ token: string | null }>> {
  return withResult("setSpecLink", async () => {
    await requireUser();
    return specs.setLink(id.parse(specId), z.boolean().parse(on));
  });
}

export async function addCategoryAction(
  name: string,
): Promise<ActionResult<{ id: string; name: string }>> {
  return withResult("addSpecCategory", async () => {
    await requireUser();
    return specs.addCategory(z.string().max(80).parse(name));
  });
}

export async function setSectionPriceAction(
  specId: string,
  categoryId: string,
  price: string | null,
): Promise<ActionResult> {
  return withResult("setSpecSectionPrice", async () =>
    specs.setSectionPrice(
      id.parse(specId),
      id.parse(categoryId),
      amount("price", raw.parse(price)),
      await by(),
    ),
  );
}

const lineInput = z
  .object({ text: z.string().max(2000), price: raw, optional: z.boolean() })
  .strict();

export async function addLineAction(
  specId: string,
  categoryId: string,
  input: z.input<typeof lineInput>,
): Promise<ActionResult<{ id: string }>> {
  return withResult("addSpecLine", async () => {
    const p = lineInput.parse(input);
    return specs.addLine(
      id.parse(specId),
      id.parse(categoryId),
      { text: p.text, price: amount("price", p.price), optional: p.optional },
      await by(),
    );
  });
}

const linePatch = z
  .object({
    text: z.string().max(2000),
    price: raw,
    optional: z.boolean(),
    included: z.boolean(),
  })
  .partial()
  .strict();

export async function patchLineAction(
  lineId: string,
  patch: z.input<typeof linePatch>,
): Promise<ActionResult> {
  return withResult("patchSpecLine", async () => {
    const p = linePatch.parse(patch);
    await specs.patchLine(
      id.parse(lineId),
      {
        ...(p.text !== undefined ? { text: p.text } : {}),
        ...(p.price !== undefined ? { price: amount("price", p.price) } : {}),
        ...(p.optional !== undefined ? { optional: p.optional } : {}),
        ...(p.included !== undefined ? { included: p.included } : {}),
      },
      await by(),
    );
  });
}

export async function deleteLineAction(
  lineId: string,
): Promise<ActionResult<specs.LineSnapshot>> {
  return withResult("deleteSpecLine", async () =>
    specs.deleteLine(id.parse(lineId), await by()),
  );
}

const snapshot = z
  .object({
    specId: id,
    sectionId: id,
    position: z.number().int(),
    text: z.string().min(1).max(2000),
    price: z.number().finite().min(0).max(MAX).nullable(),
    optional: z.boolean(),
    included: z.boolean(),
  })
  .strict();

export async function restoreLineAction(
  s: specs.LineSnapshot,
): Promise<ActionResult> {
  return withResult("restoreSpecLine", async () =>
    specs.restoreLine(snapshot.parse(s), await by()),
  );
}

export async function addRowAction(
  specId: string,
  label: string,
): Promise<ActionResult<{ id: string }>> {
  return withResult("addSpecRow", async () =>
    specs.addRow(
      id.parse(specId),
      z.string().max(120).parse(label),
      await by(),
    ),
  );
}

const assignee = z.union([
  z.object({ userId: id }).strict(),
  z.object({ contactId: id }).strict(),
  z.null(),
]);
const rowPatch = z
  .object({
    label: z.string().max(120),
    days: z.number().int().min(1).max(999).nullable(),
    afterId: id.nullable(),
    lagDays: z.number().int().min(0).max(999),
    assignee,
  })
  .partial()
  .strict();

export async function patchRowAction(
  rowId: string,
  patch: z.input<typeof rowPatch>,
): Promise<ActionResult> {
  return withResult("patchSpecRow", async () =>
    specs.patchRow(id.parse(rowId), rowPatch.parse(patch), await by()),
  );
}

export async function deleteRowAction(rowId: string): Promise<ActionResult> {
  return withResult("deleteSpecRow", async () =>
    specs.deleteRow(id.parse(rowId), await by()),
  );
}
