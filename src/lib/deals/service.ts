import "server-only";
import { revalidatePath } from "next/cache";
import type { Deal } from "@prisma/client";
import { prisma } from "@/lib/db";
import { FieldError } from "@/lib/action-result";
import { duplicateSentence, liveFirst, splitAddress } from "@/lib/address-suggestions";
import { sameStreetAddress, streetKey } from "@/lib/normalize";
import { amountToDecimal } from "@/lib/money";
import { containsText } from "@/lib/search";
import type { DealStatus } from "@/lib/config";
import { setDealArchived } from "@/lib/archive";
import { logError } from "@/lib/log";
import { recordDealChanges, recordDealCreated } from "./log";
import { CLOSED_STAGE, linkClosedDeal } from "./property-link";
import { NO_SPEC_YET, canClose, setFrozen } from "@/lib/specs/core";
import { dealConflict, dealPatchData, guardedDealFields, refreshOnConflict, staleDealFields, type DealPatch } from "./edits";

export type { DealPatch } from "./edits";

/**
 * Deal domain: every write to Deal / DealNote goes through here. The server
 * actions authenticate + parse and call in. Rules that live here:
 *   - an address with an existing deal's house number and street is a duplicate,
 *     when a deal is made and when one is renamed (the rename is refused on the
 *     address field, forms 2.6)
 *   - prices keep the raw text and a parsed Decimal (null when not one number)
 *   - status is validated against DEAL_STATUSES; unknown values are ignored
 *   - every change is diffed and appended to the deal's activity timeline
 *     (log.ts); a partner's own notes are notes.ts
 *   - every write records who made it (`updatedByUserId`), and a save from a
 *     page that has gone stale is refused with who changed it and when
 *     (edits.ts, forms 2.12)
 *   - archive and restore (lib/archive.ts) record who did it and add a line
 *     to the deal's log; an archived deal leaves every list, count and search
 *   - a deal that moves to Closed links to its property when exactly one
 *     matches (property-link.ts), with a line in its log
 */

export interface Actor {
  /** The signed-in user's id, recorded as the deal's last editor. The user object `requireUser()` returns has it. */
  id: string;
  name: string | null;
  email: string;
}

const stamp = (a: Actor) => ({ updatedByUserId: a.id });

function revalidateDeal(id: string): void {
  revalidatePath("/deals");
  revalidatePath(`/deals/${id}`);
  revalidatePath(`/deals/${id}/spec`);
  revalidatePath("/specs");
  revalidatePath("/");
}

/**
 * The existing deal this address would duplicate, or null: the same house
 * number and street however it was typed, with no street type, ZIP or town
 * that disagrees (see sameStreetAddress), a live deal before an archived
 * one, newest first within each. The house number
 * narrows the rows; the street match is done here. `excludeId` leaves out
 * the deal being renamed, so it isn't its own duplicate.
 */
export async function findDuplicateDeal(address: string, opts: { excludeId?: string } = {}): Promise<Deal | null> {
  const lead = streetKey(address).split(" ")[0];
  if (!lead) return null;
  const candidates = await prisma.deal.findMany({
    where: { address: containsText(lead), ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}) },
    orderBy: { updatedAt: "desc" },
  });
  return liveFirst(candidates.filter((d) => sameStreetAddress(d.address, address)));
}

export interface NewDeal {
  address: string;
  status: DealStatus;
  priority?: string | null;
  theirPriceRaw?: string | null;
  ourPriceRaw?: string | null;
  units?: number | null;
  sourceUrl?: string | null;
  nextAction?: string | null;
}

export async function createDeal(
  input: NewDeal,
  actor: Actor,
): Promise<{ deal: Deal; duplicateOf?: undefined } | { deal?: undefined; duplicateOf: Deal }> {
  const duplicateOf = await findDuplicateDeal(input.address);
  if (duplicateOf) return { duplicateOf };
  // A new deal has no spec yet, so it can't start Closed (docs/specs/deal-specs.md S1).
  if (input.status === CLOSED_STAGE) throw new FieldError({ status: NO_SPEC_YET });

  const deal = await prisma.deal.create({
    data: {
      address: input.address.trim(),
      status: input.status,
      priority: input.priority || null,
      theirPriceRaw: input.theirPriceRaw || null,
      theirPrice: amountToDecimal(input.theirPriceRaw),
      ourPriceRaw: input.ourPriceRaw || null,
      ourPrice: amountToDecimal(input.ourPriceRaw),
      units: input.units ?? null,
      sourceUrl: input.sourceUrl || null,
      nextAction: input.nextAction || null,
      ...stamp(actor),
    },
  });
  await recordDealCreated(deal, actor);
  revalidatePath("/deals");
  return { deal };
}

/**
 * Edit a deal. `expected` holds, for each field the editor changed, the text
 * it loaded for it (the deal rail sends it; the list's stage pick doesn't):
 * a field whose stored value has moved off that was saved by someone else
 * meanwhile, and nothing is written. Before this a stale deal page silently
 * wrote over a partner's newer edit. A refused save still refreshes the
 * deal's pages, so the page that sent it shows what is stored now.
 */
export async function patchDeal(id: string, patch: DealPatch, actor: Actor, expected: Record<string, string> = {}): Promise<void> {
  await refreshOnConflict(
    () => writeDealPatch(id, patch, actor, expected),
    () => revalidateDeal(id),
  );
}

async function writeDealPatch(id: string, patch: DealPatch, actor: Actor, expected: Record<string, string>): Promise<void> {
  const before = await prisma.deal.findUniqueOrThrow({ where: { id }, include: { updatedByUser: { select: { name: true, email: true } } } });
  const data = dealPatchData(patch);
  if (Object.keys(data).length === 0) return;

  // A rename onto an address another deal has is refused on the address field, like New deal's.
  if (typeof data.address === "string" && data.address !== before.address) {
    const duplicateOf = await findDuplicateDeal(data.address, { excludeId: id });
    if (duplicateOf) throw new FieldError({ address: duplicateSentence("deal", splitAddress(duplicateOf.address).street, duplicateOf.archivedAt !== null) });
  }

  // No deal is bought without a spec (docs/specs/deal-specs.md S1): Closed waits for one with an estimate.
  const closing = data.status === CLOSED_STAGE && before.status !== CLOSED_STAGE;
  const reopening = typeof data.status === "string" && data.status !== CLOSED_STAGE && before.status === CLOSED_STAGE;
  if (closing && !(await canClose(prisma, id))) throw new FieldError({ status: NO_SPEC_YET });

  const guarded = guardedDealFields(patch, expected);
  if (guarded.length > 0) {
    const stale = staleDealFields(before, patch, expected);
    if (stale.length > 0) throw dealConflict(before, stale, actor.id);
    // At the version just read, so a save that lands in between is refused too.
    const r = await prisma.deal.updateMany({ where: { id, updatedAt: before.updatedAt }, data: { ...data, ...stamp(actor) } });
    if (r.count === 0) {
      const now = await prisma.deal.findUniqueOrThrow({ where: { id }, include: { updatedByUser: { select: { name: true, email: true } } } });
      throw dealConflict(now, guarded, actor.id);
    }
  } else {
    await prisma.deal.update({ where: { id }, data: { ...data, ...stamp(actor) } });
  }
  await recordDealChanges(id, actor, before, data);
  if (data.status === CLOSED_STAGE && before.status !== CLOSED_STAGE) await linkToProperty(id, actor);
  // The spec is the buying record once the deal is Closed (S7); a mis-click back out of Closed opens it again.
  if (closing || reopening) await setFrozen(prisma, id, closing);
  revalidateDeal(id);
}

/**
 * Links a deal that just moved to Closed to its property, when exactly one
 * matches (property-link.ts), and writes "Linked to 118 Congress St." in its
 * log. The stage is saved by now, so a failure here is logged and never
 * fails that save; the deal stays unlinked, as before this existed.
 */
async function linkToProperty(id: string, actor: Actor): Promise<void> {
  try {
    const linked = await prisma.$transaction((tx) => linkClosedDeal(tx, id, actor));
    // The property's page gains its "From deal" line.
    if (linked) revalidatePath(`/properties/${linked.propertyId}`);
  } catch (err) {
    logError("deals:link-property", err, { dealId: id });
  }
}

/**
 * Archive the deal (`archived` true) or restore it, from its page's ⋯ menu,
 * its Archived line or the toast's Undo. A repeat of the state it's in
 * writes nothing.
 */
export async function setDealArchive(id: string, archived: boolean, actor: Actor): Promise<void> {
  await prisma.$transaction((tx) => setDealArchived(tx, id, archived, actor));
  revalidateDeal(id);
}
