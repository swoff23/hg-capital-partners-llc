/**
 * One-off: the insurance facts from each property's current declarations page
 * (Dec 10 2026), over what the "Insurance Overview" sheet put there earlier
 * that day. The sheet was copied from last year's package policy, which
 * ended Dec 9; the new policies win. The rows live in a gitignored JSON under
 * _private/, since they carry policy numbers and premiums.
 *
 *   NODE_PATH=<dir with a server-only stub> npx tsx --env-file=.env scripts/migrate/insurance-policies.ts <json>
 *   ... --apply --by <email>
 *
 * Sets carrier, policy number, renewal date, coverage, deductible, liability
 * and premium wherever they differ, listing each change. Writes a mortgagee
 * clause only where the app has none. A renewal date that changes sets its
 * reminder task, as a save in the app does (syncPropertyReminders). Each
 * property is written only if nobody saved it since the script read it.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../../src/lib/db";
import { ymdToDate } from "../../src/lib/dates";
import { streetKey } from "./insurance-sheet";

type Row = {
  property: string;
  carrier: string;
  policyNo: string;
  renewal: string;
  coverage: number;
  deductible: number;
  liability: string;
  premium: number;
  mortgagee?: string;
  note?: string;
  flag?: string;
};

const show = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null || v === "" ? "blank" : String(v).replace(/\n/g, " / "));
const same = (a: unknown, b: unknown) => show(typeof b === "number" && a != null ? Number(a) : a) === show(b);

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => a.endsWith(".json"));
  if (!file) throw new Error("Pass the policies' JSON file.");
  const apply = args.includes("--apply");
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true, name: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const rows = (JSON.parse(readFileSync(file, "utf8")) as { rows: Row[] }).rows;
  const props = await prisma.property.findMany({
    where: { archivedAt: null },
    select: {
      id: true, address: true, updatedAt: true,
      insuranceCarrier: true, insurancePolicyNo: true, insuranceRenewalDate: true, insuranceCoverage: true,
      insuranceDeductible: true, insuranceLiability: true, insurancePremium: true, insuranceMortgagee: true,
    },
  });

  const writes: { id: string; address: string; updatedAt: Date; data: Record<string, unknown>; renewal: boolean }[] = [];
  for (const r of rows) {
    const found = props.filter((p) => streetKey(p.address) === r.property);
    if (found.length !== 1) {
      console.log(`${r.property}: ${found.length} properties match, skipped\n`);
      continue;
    }
    const p = found[0];
    const data: Record<string, unknown> = {};
    const lines: string[] = [];
    const set = (field: keyof typeof p, label: string, value: unknown, stored: unknown = p[field]) => {
      if (same(stored, value)) return;
      data[field] = value;
      lines.push(`${label}: ${show(stored)} -> ${show(value)}`);
    };
    set("insuranceCarrier", "Carrier", r.carrier);
    set("insurancePolicyNo", "Policy #", r.policyNo);
    set("insuranceRenewalDate", "Renewal", ymdToDate(r.renewal));
    set("insuranceCoverage", "Coverage", r.coverage);
    set("insuranceDeductible", "Deductible", r.deductible);
    set("insuranceLiability", "Liability", r.liability);
    set("insurancePremium", "Premium", r.premium);
    if (r.mortgagee && !p.insuranceMortgagee?.trim()) set("insuranceMortgagee", "Mortgagee", r.mortgagee);

    console.log(p.address);
    for (const l of lines) console.log(`  ${l}`);
    if (r.note) console.log(`  (note: ${r.note})`);
    if (r.flag) console.log(`  ! ${r.flag}`);
    console.log("");
    if (lines.length) writes.push({ id: p.id, address: p.address, updatedAt: p.updatedAt, data, renewal: "insuranceRenewalDate" in data });
  }

  if (!apply) {
    console.log(`Dry run: nothing written. ${writes.length} properties would change.`);
    return;
  }
  // Loaded only to write: it sets the renewal reminder tasks the way a save in the app does.
  const { syncPropertyReminders } = await import("../../src/lib/properties/service");
  let written = 0;
  for (const w of writes) {
    const res = await prisma.property.updateMany({ where: { id: w.id, updatedAt: w.updatedAt }, data: { ...w.data, updatedByUserId: by!.id } });
    if (res.count !== 1) {
      console.log(`  Skipped ${w.address}: it was saved while this ran. Run the script again.`);
      continue;
    }
    written++;
    if (w.renewal) {
      // The tasks are written before the page refresh it ends with, which needs a running app; that part is skipped here.
      await syncPropertyReminders(w.id).catch((err: Error) => {
        if (!/static generation store|revalidate/i.test(err.message)) throw err;
      });
    }
  }
  console.log(`Wrote ${written} of ${writes.length} properties, stamped as ${by!.name}.`);
}

if (process.argv[1]?.endsWith("insurance-policies.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
