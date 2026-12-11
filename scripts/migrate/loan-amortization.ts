/**
 * One-off: each loan's amortization, for the equity schedule
 * (docs/specs/loan-equity.md section 2). The 30-year DSCR refis amortize over
 * 360 months; the bridge loans are interest only and stay blank. Run after
 * the loan_equity migration.
 *
 *   npx tsx --env-file=.env scripts/migrate/loan-amortization.ts
 *   ... --apply --by <email>
 *
 * Writes only where the amortization is blank, and only if nobody saved the
 * property since the script read it.
 */
import { prisma } from "../../src/lib/db";

/** Loan types (as the statements script wrote them) and the months they amortize over. */
const MONTHS: Record<string, number> = { "DSCR 30yr": 360 };

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true, name: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const props = await prisma.property.findMany({
    where: { archivedAt: null, OR: [{ currentLoan: { gt: 0 } }, { loanType: { not: null } }] },
    select: { id: true, address: true, updatedAt: true, loanType: true, loanAmortMonths: true },
    orderBy: { address: "asc" },
  });

  const writes: { id: string; address: string; updatedAt: Date; months: number }[] = [];
  for (const p of props) {
    const months = p.loanType ? MONTHS[p.loanType.trim()] : undefined;
    const now = p.loanAmortMonths == null ? "blank" : `${p.loanAmortMonths}`;
    if (!p.loanType) console.log(`${p.address}: no loan type, left ${now}`);
    else if (!months) console.log(`${p.address}: ${p.loanType}, stays ${now} (interest only)`);
    else if (p.loanAmortMonths != null) console.log(`${p.address}: already ${now}, left alone`);
    else {
      console.log(`${p.address}: ${p.loanType}, blank -> ${months}`);
      writes.push({ id: p.id, address: p.address, updatedAt: p.updatedAt, months });
    }
  }

  if (!apply) {
    console.log(`\nDry run: ${writes.length} to write. Add --apply --by <email> to write them.`);
    return;
  }
  let written = 0;
  for (const w of writes) {
    const res = await prisma.property.updateMany({
      where: { id: w.id, updatedAt: w.updatedAt, loanAmortMonths: null },
      data: { loanAmortMonths: w.months, updatedByUserId: by!.id },
    });
    if (res.count === 1) written++;
    else console.log(`${w.address}: changed since it was read, skipped`);
  }
  console.log(`\nWrote ${written} of ${writes.length} properties, stamped as ${by!.name}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
