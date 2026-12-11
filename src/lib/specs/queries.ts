import "server-only";
import type { Prisma } from "@prisma/client";
import type { AssigneeValue } from "@/components/assignee-picker";
import { prisma } from "@/lib/db";
import { toYmd, type Ymd } from "@/lib/dates";
import { rowOrder } from "./core";
import type { SpecListView } from "./views";
import { placeRows, sectionFigures, specCounts, specTotals, totalDays, type SectionIn } from "./figures";

/**
 * Reads for deal specs (docs/specs/deal-specs.md). The figures are worked out from the stored lines and rows on
 * each read (figures.ts); nothing computed is stored.
 */

const num = (d: Prisma.Decimal | null): number | null => (d == null ? null : Number(d));

export interface SpecLineView {
  id: string;
  text: string;
  price: number | null;
  optional: boolean;
  included: boolean;
}

export interface SpecCategoryView {
  id: string;
  name: string;
  /** Null until Pieter first types into the category. */
  section: { id: string; price: number | null; lines: SpecLineView[] } | null;
}

export interface SpecRowView {
  id: string;
  /** The category's name, or the extra row's label. */
  name: string;
  extra: boolean;
  /** False for an emptied category's row: hidden, and a zero-length step for the rows after it. */
  shown: boolean;
  days: number | null;
  afterId: string | null;
  lagDays: number;
  assignee: AssigneeValue;
  /** "Zach Miller", or null with nobody on it. */
  who: string | null;
}

export interface SpecView {
  id: string;
  frozen: boolean;
  closeOn: Ymd | null;
  /** The contractor link's token while it's on. */
  linkToken: string | null;
  categories: SpecCategoryView[];
  rows: SpecRowView[];
}

const sectionSelect = {
  id: true,
  price: true,
  categoryId: true,
  lines: { orderBy: { position: "asc" }, select: { id: true, text: true, price: true, optional: true, included: true } },
} satisfies Prisma.SpecSectionSelect;

const rowSelect = {
  id: true,
  sectionId: true,
  label: true,
  days: true,
  afterId: true,
  lagDays: true,
  position: true,
  createdAt: true,
  assigneeUserId: true,
  assigneeContactId: true,
  assigneeUser: { select: { name: true, email: true } },
  assigneeContact: { select: { fullName: true } },
  section: { select: { category: { select: { name: true, position: true } } } },
} satisfies Prisma.SpecRowSelect;

function lineIn(l: { price: Prisma.Decimal | null; optional: boolean; included: boolean }) {
  return { price: num(l.price), optional: l.optional, included: l.included };
}

/** The spec page (S8): the deal, and its spec with every category on the shared list, filled or not. */
export async function getSpecPage(dealId: string): Promise<{
  deal: { id: string; address: string; status: string; convertedPropertyId: string | null };
  spec: SpecView | null;
} | null> {
  const [deal, categories] = await Promise.all([
    prisma.deal.findUnique({
      where: { id: dealId },
      select: {
        id: true,
        address: true,
        status: true,
        convertedPropertyId: true,
        spec: {
          select: { id: true, frozenAt: true, closeOn: true, linkToken: true, linkOffAt: true, sections: { select: sectionSelect }, rows: { select: rowSelect } },
        },
      },
    }),
    prisma.specCategory.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!deal) return null;
  const { spec, ...rest } = deal;
  if (!spec) return { deal: rest, spec: null };

  const sections = new Map(spec.sections.map((s) => [s.categoryId, s]));
  const filled = new Set(spec.sections.filter((s) => sectionFigures({ price: num(s.price), lines: s.lines.map(lineIn) }).filled).map((s) => s.id));

  return {
    deal: rest,
    spec: {
      id: spec.id,
      frozen: spec.frozenAt !== null,
      closeOn: toYmd(spec.closeOn),
      linkToken: spec.linkOffAt ? null : spec.linkToken,
      categories: categories.map((c) => {
        const s = sections.get(c.id);
        return {
          id: c.id,
          name: c.name,
          section: s ? { id: s.id, price: num(s.price), lines: s.lines.map((l) => ({ id: l.id, text: l.text, price: num(l.price), optional: l.optional, included: l.included })) } : null,
        };
      }),
      rows: [...spec.rows].sort(rowOrder).map((r) => ({
        id: r.id,
        name: r.section?.category.name ?? r.label ?? "",
        extra: r.sectionId === null,
        shown: r.sectionId === null || filled.has(r.sectionId),
        days: r.days,
        afterId: r.afterId,
        lagDays: r.lagDays,
        assignee: r.assigneeUserId ? { userId: r.assigneeUserId } : r.assigneeContactId ? { contactId: r.assigneeContactId } : null,
        who: r.assigneeUser ? r.assigneeUser.name || r.assigneeUser.email : (r.assigneeContact?.fullName ?? null),
      })),
    },
  };
}

/** The one line a deal sheet or property page shows for a spec. */
export interface SpecSummary {
  dealId: string;
  specId: string;
  estimate: number;
  optional: number;
  days: number;
  /** It has a category with an estimate: enough for Closed. */
  counts: boolean;
  frozen: boolean;
}

const summarySelect = {
  id: true,
  dealId: true,
  frozenAt: true,
  sections: { select: { id: true, price: true, lines: { select: { price: true, optional: true, included: true } } } },
  rows: { select: { id: true, sectionId: true, days: true, afterId: true, lagDays: true } },
} satisfies Prisma.SpecSelect;

function summarize(s: Prisma.SpecGetPayload<{ select: typeof summarySelect }>): SpecSummary {
  const sections: (SectionIn & { id: string })[] = s.sections.map((x) => ({ id: x.id, price: num(x.price), lines: x.lines.map(lineIn) }));
  const filled = new Set(sections.filter((x) => sectionFigures(x).filled).map((x) => x.id));
  const rows = s.rows.map((r) => ({ id: r.id, days: r.days, afterId: r.afterId, lagDays: r.lagDays, shown: r.sectionId === null || filled.has(r.sectionId) }));
  const totals = specTotals(sections);
  return {
    dealId: s.dealId,
    specId: s.id,
    estimate: totals.estimate,
    optional: totals.optional,
    days: totalDays(rows, placeRows(rows)),
    counts: specCounts(sections),
    frozen: s.frozenAt !== null,
  };
}

export async function specSummaryForDeal(dealId: string): Promise<SpecSummary | null> {
  const s = await prisma.spec.findUnique({ where: { dealId }, select: summarySelect });
  return s ? summarize(s) : null;
}

/** The property page's Spec section (S2): the spec of the deal it came from. */
export async function specSummaryForProperty(propertyId: string): Promise<SpecSummary | null> {
  const s = await prisma.spec.findFirst({ where: { deal: { convertedPropertyId: propertyId } }, select: summarySelect });
  return s ? summarize(s) : null;
}

/**
 * Start from the spec (S2): the specs of the deals a rehab's properties came from that have an estimate, one per
 * property ("152 Mang Street"), for the Budget's empty state.
 */
export async function specsForRehab(rehabId: string): Promise<{ specId: string; address: string; estimate: number }[]> {
  const specs = await prisma.spec.findMany({
    where: { deal: { convertedProperty: { rehabs: { some: { rehabId } } } } },
    select: { ...summarySelect, deal: { select: { address: true } } },
  });
  return specs
    .map((s) => ({ specId: s.id, address: s.deal.address, summary: summarize(s) }))
    .filter((s) => s.summary.counts)
    .map((s) => ({ specId: s.specId, address: s.address, estimate: s.summary.estimate }));
}

/** A rehab line's work list, for its sheet, when it started from a spec. */
export async function specLinesForSection(sectionId: string): Promise<SpecLineView[]> {
  const lines = await prisma.specLine.findMany({ where: { sectionId }, orderBy: { position: "asc" }, select: { id: true, text: true, price: true, optional: true, included: true } });
  return lines.map((l) => ({ ...l, price: num(l.price) }));
}

/**
 * The contractor link (S5, /s/<token>): the address and each filled category's lines, with no prices. Null when
 * the token is unknown or the link is off.
 */
export async function specForLink(token: string): Promise<{
  address: string;
  categories: { name: string; lines: { text: string; optional: boolean }[] }[];
} | null> {
  if (!token || token.length > 64) return null;
  const s = await prisma.spec.findUnique({
    where: { linkToken: token },
    select: {
      linkOffAt: true,
      deal: { select: { address: true } },
      sections: {
        orderBy: { category: { position: "asc" } },
        select: { category: { select: { name: true } }, lines: { orderBy: { position: "asc" }, select: { text: true, optional: true } } },
      },
    },
  });
  if (!s || s.linkOffAt) return null;
  return {
    address: s.deal.address,
    categories: s.sections.filter((x) => x.lines.length > 0).map((x) => ({ name: x.category.name, lines: x.lines })),
  };
}

// ---------------------------------------------------------------------------
// The Specs list
// ---------------------------------------------------------------------------


const CLOSED = "CLOSED!";
const PASS = "Pass";

/** The deals a view holds. An archived deal's spec is in none of them, as the deal is in no Deals view but Archived. */
function viewWhere(view: SpecListView): Prisma.SpecWhereInput {
  const deal: Prisma.DealWhereInput =
    view === "bought" ? { status: CLOSED } : view === "passed" ? { status: PASS } : view === "specced" ? { status: { notIn: [CLOSED, PASS] } } : {};
  return { deal: { archivedAt: null, ...deal } };
}

export interface SpecListRow extends SpecSummary {
  address: string;
  status: string;
  updatedAt: Date;
}

/** One view's specs, the newest change first, with each one's estimate and days. */
export async function listSpecs(view: SpecListView): Promise<SpecListRow[]> {
  const specs = await prisma.spec.findMany({
    where: viewWhere(view),
    orderBy: { updatedAt: "desc" },
    select: { ...summarySelect, updatedAt: true, deal: { select: { address: true, status: true } } },
  });
  return specs.map((s) => ({ ...summarize(s), address: s.deal.address, status: s.deal.status, updatedAt: s.updatedAt }));
}

/** How many deals are being specced, for the switch's one count. */
export async function speccedCount(): Promise<number> {
  return prisma.spec.count({ where: viewWhere("specced") });
}
