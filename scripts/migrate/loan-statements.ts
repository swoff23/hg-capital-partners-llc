/**
 * One-off: each property's loan facts from its latest mortgage statement
 * (Dec 10 2026). The rows live in a gitignored JSON under _private/, since
 * they carry balances and loan terms.
 *
 *   NODE_PATH=<dir with a server-only stub> npx tsx --env-file=.env scripts/migrate/loan-statements.ts <json>
 *   ... --apply --by <email>
 *
 * Sets loan type, original amount, balance, rate, monthly payment and maturity
 * wherever they differ, listing each change. Fills lender and servicer only
 * where the app has none. A maturity that changes sets its reminder task, as a
 * save in the app does (syncPropertyReminders). Each property is written only
 * if nobody saved it since the script read it.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../../src/lib/db";
import { ymdToDate } from "../../src/lib/dates";
import { streetKey } from "./insurance-sheet";

type Row = {
  property: string;
  statement: string;
  lender?: string;
  servicer?: string;
  type: string;
  original: number;
  balance: number;
  rate: number;
  payment: number;
  maturity: string;
  note?: string;
  flag?: string;
};

const show = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null || v === "" ? "blank" : String(v));
const same = (a: unknown, b: unknown) => show(typeof b === "number" && a != null ? Number(a) : a) === show(b);

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => a.endsWith(".json"));
  if (!file) throw new Error("Pass the statements' JSON file.");
  const apply = args.includes("--apply");
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true, name: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const rows = (JSON.parse(readFileSync(file, "utf8")) as { rows: Row[] }).rows;
  const props = await prisma.property.findMany({
    where: { archivedAt: null },
    select: {
      id: true, address: true, updatedAt: true, lender: true, loanServicer: true, loanType: true, loanOriginalAmount: true,
      currentLoan: true, loanRate: true, loanPaymentMonthly: true, loanMaturityDate: true,
    },
  });

  const writes: { id: string; address: string; updatedAt: Date; data: Record<string, unknown>; maturity: boolean }[] = [];
  for (const r of rows) {
    const found = props.filter((p) => streetKey(p.address) === r.property);
    if (found.length !== 1) {
      console.log(`${r.property}: ${found.length} properties match, skipped\n`);
      continue;
    }
    const p = found[0];
    const data: Record<string, unknown> = {};
    const lines: string[] = [];
    const set = (field: keyof typeof p, label: string, value: unknown) => {
      if (value === undefined || same(p[field], value)) return;
      data[field] = value;
      lines.push(`${label}: ${show(p[field])} -> ${show(value)}`);
    };
    if (!p.lender?.trim()) set("lender", "Lender", r.lender);
    if (!p.loanServicer?.trim()) set("loanServicer", "Servicer", r.servicer);
    set("loanType", "Loan type", r.type);
    set("loanOriginalAmount", "Original loan", r.original);
    set("currentLoan", "Balance", r.balance);
    set("loanRate", "Rate", r.rate);
    set("loanPaymentMonthly", "Payment / mo", r.payment);
    set("loanMaturityDate", "Maturity", ymdToDate(r.maturity));

    console.log(`${p.address}  (${r.statement})`);
    for (const l of lines) console.log(`  ${l}`);
    if (r.note) console.log(`  (note: ${r.note})`);
    if (r.flag) console.log(`  ! ${r.flag}`);
    console.log("");
    if (lines.length) writes.push({ id: p.id, address: p.address, updatedAt: p.updatedAt, data, maturity: "loanMaturityDate" in data });
  }

  if (!apply) {
    console.log(`Dry run: nothing written. ${writes.length} properties would change.`);
    return;
  }
  // Loaded only to write: it sets the maturity reminder tasks the way a save in the app does.
  const { syncPropertyReminders } = await import("../../src/lib/properties/service");
  let written = 0;
  for (const w of writes) {
    const res = await prisma.property.updateMany({ where: { id: w.id, updatedAt: w.updatedAt }, data: { ...w.data, updatedByUserId: by!.id } });
    if (res.count !== 1) {
      console.log(`  Skipped ${w.address}: it was saved while this ran. Run the script again.`);
      continue;
    }
    written++;
    if (w.maturity) {
      // The tasks are written before the page refresh it ends with, which needs a running app; that part is skipped here.
      await syncPropertyReminders(w.id).catch((err: Error) => {
        if (!/static generation store|revalidate/i.test(err.message)) throw err;
      });
    }
  }
  console.log(`Wrote ${written} of ${writes.length} properties, stamped as ${by!.name}.`);
}

if (process.argv[1]?.endsWith("loan-statements.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
