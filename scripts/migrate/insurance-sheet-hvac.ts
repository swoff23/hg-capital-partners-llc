/**
 * One-off, after insurance-sheet.ts: the HVAC install year for each unit from
 * the "Insurance Overview" sheet (Dec 10 2026), as Connor approved it that day.
 * Ages are turned into years from 2026. 415 Crescent and 23 Sherwood are left
 * out: the sheet doesn't say which unit has which system.
 *
 *   npx tsx --env-file=.env scripts/migrate/insurance-sheet-hvac.ts                    # dry run
 *   npx tsx --env-file=.env scripts/migrate/insurance-sheet-hvac.ts --apply --by <email>
 *
 * A unit's one HVAC entry takes the year; "Newer" or "Old" in its year or
 * comment goes, since the year replaces it. A unit with no HVAC entry gets
 * one. A unit with two or more is listed and left alone. Each property is
 * written only if nobody saved it since the script read it.
 */
import { prisma } from "../../src/lib/db";
import type { PropertyUnit, UnitEquipment } from "../../src/lib/property-types";
import { streetKey } from "./insurance-sheet";

type Fill = { property: string; unit: string; year: number; comment?: string };

const FILLS: Fill[] = [
  { property: "118 congress", unit: "Rear", year: 2021 },
  { property: "118 congress", unit: "2nd Floor", year: 2021 },
  { property: "118 congress", unit: "Front", year: 2021 },
  { property: "647 prospect", unit: "Front", year: 2024 },
  { property: "647 prospect", unit: "Rear", year: 2025, comment: "Direct vent, natural gas" },
  { property: "15 oxford", unit: "Lower", year: 2021 },
  { property: "15 oxford", unit: "Upper", year: 2025 },
  { property: "15 oxford", unit: "Attic", year: 2025, comment: "Mini splits" },
  { property: "933 lafayette", unit: "Floor 1", year: 2021 },
  { property: "933 lafayette", unit: "Floor 2", year: 2021 },
  { property: "725 linwood", unit: "1st Floor / Lower", year: 2019 },
  { property: "725 linwood", unit: "2nd Floor / Upper", year: 2019 },
  { property: "428 normal", unit: "Floor 1 / Lower", year: 2021 },
  { property: "428 normal", unit: "Floor 2 / Upper", year: 2025 },
  { property: "765 prospect", unit: "Floor 2 / Upper", year: 2014 },
  { property: "767 prospect", unit: "Upper", year: 2014 },
  { property: "767 prospect", unit: "Lower", year: 2014 },
  { property: "58 mariner", unit: "Unit 3", year: 2025, comment: "Mini splits" },
];

/** Words that only stood in for a year. */
const AGE_WORD = /^(newer|new|older|old)$/i;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true, name: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const props = await prisma.property.findMany({ where: { archivedAt: null }, select: { id: true, address: true, units: true, updatedAt: true } });
  const lines: string[] = [];
  const skipped: string[] = [];
  const writes: { id: string; address: string; updatedAt: Date; units: PropertyUnit[] }[] = [];

  for (const key of [...new Set(FILLS.map((f) => f.property))]) {
    const found = props.filter((p) => streetKey(p.address) === key);
    if (found.length !== 1) {
      skipped.push(`${key}: ${found.length} properties match`);
      continue;
    }
    const p = found[0];
    // Raw JSON, so every other field and equipment row is written back as it was.
    const units = structuredClone(Array.isArray(p.units) ? (p.units as PropertyUnit[]) : []);
    let changed = false;
    for (const f of FILLS.filter((f) => f.property === key)) {
      const unit = units.filter((u) => u.label?.trim() === f.unit);
      if (unit.length !== 1) {
        skipped.push(`${p.address} · ${f.unit}: ${unit.length} units have that name`);
        continue;
      }
      const u = unit[0];
      const hvac = (u.equipment ?? []).filter((e) => e.type === "HVAC");
      const year = String(f.year);
      if (hvac.length > 1) {
        skipped.push(`${p.address} · ${f.unit}: ${hvac.length} HVAC entries`);
        continue;
      }
      if (hvac.length === 0) {
        const added: UnitEquipment = { type: "HVAC", model: null, installYear: year, comment: f.comment ?? null };
        u.equipment = [...(u.equipment ?? []), added];
        lines.push(`${p.address} · ${f.unit}: added HVAC ${year}${f.comment ? `, ${f.comment}` : ""}`);
        changed = true;
        continue;
      }
      const e = hvac[0];
      const before = `${e.installYear || "-"}${e.comment ? ` (${e.comment})` : ""}`;
      const comment = e.comment && AGE_WORD.test(e.comment.trim()) ? null : (e.comment ?? null);
      if (e.installYear === year && comment === (e.comment ?? null)) continue;
      e.installYear = year;
      e.comment = comment;
      lines.push(`${p.address} · ${f.unit}: ${before} -> ${year}${comment ? ` (${comment})` : ""}`);
      changed = true;
    }
    if (changed) writes.push({ id: p.id, address: p.address, updatedAt: p.updatedAt, units });
  }

  console.log(`HVAC years (${lines.length}):`);
  for (const l of lines) console.log(`  ${l}`);
  if (skipped.length) {
    console.log(`\nLeft alone (${skipped.length}):`);
    for (const s of skipped) console.log(`  ${s}`);
  }
  if (!apply) {
    console.log(`\nDry run: nothing written. ${writes.length} properties would change.`);
    return;
  }
  let written = 0;
  for (const w of writes) {
    const r = await prisma.property.updateMany({ where: { id: w.id, updatedAt: w.updatedAt }, data: { units: w.units as unknown as object, updatedByUserId: by!.id } });
    if (r.count === 1) written++;
    else console.log(`  Skipped ${w.address}: it was saved while this ran. Run the script again.`);
  }
  console.log(`\nWrote ${written} of ${writes.length} properties, stamped as ${by!.name}.`);
}

if (process.argv[1]?.endsWith("insurance-sheet-hvac.ts")) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
