/**
 * One-off: fills blanks on each property from the "Insurance Overview" sheet
 * (Dec 10 2026). The sheet's rows live in a gitignored JSON under _private/,
 * since they carry loan numbers and premiums.
 *
 *   npx tsx --env-file=.env scripts/migrate/insurance-sheet.ts _private/insurance-overview-2026-12-10.json
 *   ... --apply --by <email>    writes it, stamped as that user
 *
 * Writes only what's blank in the app: insurance coverage, deductible,
 * liability, premium and mortgagee clause; the loan number; the servicer (Fay) or lender
 * (Vontive, Conventus); escrow turned on where the sheet says Escrow; and a
 * roof, plumbing or electrical year or type that's missing. Anything already
 * filled with a different value is listed as a conflict and left alone, as
 * are the owner LLC, the address, per-unit HVAC and the sheet's notes.
 *
 * Each property is written only if nobody saved it since the script read it
 * (Property.updatedAt). Safe to run again: a second run finds nothing blank.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../../src/lib/db";
import { parseBuildingCapex, parseUnits } from "../../src/lib/property-types";

type System = { year: number; type: string; note?: string };
type Row = {
  address: string;
  llc: string;
  units: number;
  coverage: number | null;
  deductible: number | null;
  liability: string | null;
  premium: number | null;
  servicer: string;
  loanNumber: string | null;
  /** The lender's mortgagee clause, lines joined by "\n". */
  mortgagee?: string;
  escrow: boolean;
  note?: string;
  roof: System;
  plumbing: System;
  electrical: System;
  hvac: { unit: string | null; year: number; type: string; note?: string }[];
};

/** Fay is a servicer; Vontive and Conventus are lenders that service their own loans. */
const SERVICER_NAMES: Record<string, string> = { Fay: "Fay Servicing" };

/** "118 Congress St. Buffalo" and "118 Congress St Buffalo" both read "118 congress". */
export function streetKey(address: string): string {
  const [num, name] = address.toLowerCase().replace(/[.,]/g, " ").trim().split(/\s+/);
  return `${num} ${name}`;
}

const SUFFIXES: Record<string, string> = { st: "street", ave: "avenue", dr: "drive" };
/** "St." and "Street" read the same; "St" and "Dr." don't. */
export function streetSuffix(address: string): string {
  const word = address.toLowerCase().replace(/[.,]/g, " ").trim().split(/\s+/)[2] ?? "";
  return SUFFIXES[word] ?? word;
}

const blank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");
const num = (v: unknown) => (v == null ? null : Number(v));
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => a.endsWith(".json"));
  if (!file) throw new Error("Pass the sheet's JSON file.");
  const apply = args.includes("--apply");
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true, name: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const sheet = JSON.parse(readFileSync(file, "utf8")) as { rows: Row[] };
  const props = await prisma.property.findMany({ orderBy: { address: "asc" } });
  const byKey = new Map<string, typeof props>();
  for (const p of props) byKey.set(streetKey(p.address), [...(byKey.get(streetKey(p.address)) ?? []), p]);

  const writes: { id: string; address: string; updatedAt: Date; data: Record<string, unknown>; lines: string[] }[] = [];
  const conflicts: string[] = [];
  const review: string[] = [];

  for (const r of sheet.rows) {
    const found = byKey.get(streetKey(r.address)) ?? [];
    if (found.length !== 1) {
      conflicts.push(`${r.address}: ${found.length === 0 ? "no property matches" : `${found.length} properties match`}, skipped`);
      continue;
    }
    const p = found[0];
    const where = p.address + (p.archivedAt ? " (archived)" : "");
    const data: Record<string, unknown> = {};
    const lines: string[] = [];
    const fill = (field: string, label: string, stored: unknown, value: unknown, show = (v: unknown) => String(v)) => {
      if (value == null) return;
      if (blank(stored)) {
        data[field] = value;
        lines.push(`${label}: ${show(value)}`);
      } else if (String(typeof value === "number" ? num(stored) : stored).trim().toLowerCase() !== String(value).toLowerCase()) {
        conflicts.push(`${where} · ${label}: app has "${show(typeof value === "number" ? num(stored) : stored)}", sheet says "${show(value)}"`);
      }
    };

    fill("insuranceCoverage", "Coverage", p.insuranceCoverage, r.coverage, (v) => money(Number(v)));
    fill("insuranceDeductible", "Deductible", p.insuranceDeductible, r.deductible, (v) => money(Number(v)));
    fill("insuranceLiability", "Liability", p.insuranceLiability, r.liability);
    fill("insurancePremium", "Premium", p.insurancePremium, r.premium, (v) => money(Number(v)));
    fill("loanNumber", "Loan number", p.loanNumber, r.loanNumber);
    fill("insuranceMortgagee", "Mortgagee", p.insuranceMortgagee, r.mortgagee ?? null, (v) => String(v).replace(/\n/g, " / "));
    if (SERVICER_NAMES[r.servicer]) fill("loanServicer", "Servicer", p.loanServicer, SERVICER_NAMES[r.servicer]);
    else fill("lender", "Lender", p.lender, r.servicer);
    if (r.escrow && !p.loanEscrow) {
      data.loanEscrow = true;
      lines.push("Escrow: on");
    }

    // Building systems: a missing year or type is filled; a different year is listed.
    const capex = { ...(parseBuildingCapex(p.buildingCapex) as Record<string, { year?: string | null; type?: string | null; costOverride?: number | null }>) };
    let capexChanged = false;
    for (const key of ["roof", "plumbing", "electrical"] as const) {
      const s = r[key];
      const cur = capex[key] ?? {};
      const next = { ...cur };
      if (blank(cur.year)) next.year = String(s.year);
      else if (Math.abs(Number(cur.year) - s.year) > 1) conflicts.push(`${where} · ${key}: app has ${cur.year}, sheet's age reads ${s.year}${s.note ? ` (${s.note})` : ""}`);
      if (blank(cur.type)) next.type = s.type;
      if (next.year !== cur.year || next.type !== cur.type) {
        capex[key] = { year: next.year ?? null, type: next.type ?? null, costOverride: cur.costOverride ?? null };
        capexChanged = true;
        lines.push(`${key}: ${[next.year !== cur.year && next.year, next.type !== cur.type && next.type].filter(Boolean).join(", ")}`);
      }
      if (s.note?.startsWith("half")) review.push(`${where} · ${key}: ${s.note}; the app holds one year`);
    }
    if (capexChanged) data.buildingCapex = capex;

    // Not written: owner LLC, address, unit count, HVAC by unit, notes.
    if (p.llcOwner?.trim() !== r.llc) conflicts.push(`${where} · Owner LLC: app has "${p.llcOwner ?? "blank"}", sheet says "${r.llc}"`);
    if (p.unitCount != null && p.unitCount !== r.units) conflicts.push(`${where} · Units: app has ${p.unitCount}, sheet says ${r.units}`);
    if (streetSuffix(p.address) !== streetSuffix(r.address)) conflicts.push(`${where} · Address: sheet says "${r.address}"`);
    const hvacApp = parseUnits(p.units).flatMap((u) => (u.equipment ?? []).filter((e) => e.type === "HVAC").map((e) => `${u.label ?? "?"} ${e.installYear ?? e.comment ?? "blank"}`));
    review.push(
      `${where} · HVAC: app has [${hvacApp.join("; ") || "none"}], sheet says [${r.hvac.map((h) => `${h.unit ?? "building"} ${h.year} ${h.type}`).join("; ")}]`,
    );
    if (r.note) review.push(`${where} · Sheet note: ${r.note}`);

    if (Object.keys(data).length > 0) writes.push({ id: p.id, address: where, updatedAt: p.updatedAt, data, lines });
  }

  console.log(`Fills (${writes.length} properties):`);
  for (const w of writes) console.log(`  ${w.address}\n    ${w.lines.join("\n    ")}`);
  console.log(`\nConflicts, left alone (${conflicts.length}):`);
  for (const c of conflicts) console.log(`  ${c}`);
  console.log(`\nFor review, not written (${review.length}):`);
  for (const c of review) console.log(`  ${c}`);

  if (!apply) {
    console.log(`\nDry run: nothing written. Run again with --apply --by <email> to write.`);
    return;
  }
  let written = 0;
  for (const w of writes) {
    const r = await prisma.property.updateMany({ where: { id: w.id, updatedAt: w.updatedAt }, data: { ...w.data, updatedByUserId: by!.id } });
    if (r.count === 1) written++;
    else console.log(`  Skipped ${w.address}: it was saved while this ran. Run the script again.`);
  }
  console.log(`\nWrote ${written} of ${writes.length} properties, stamped as ${by!.name}.`);
}

if (process.argv[1]?.endsWith("insurance-sheet.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
