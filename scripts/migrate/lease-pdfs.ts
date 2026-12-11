/**
 * One-off: the signed lease PDFs from the HG Properties drive export (Dec 11 2026), each put on the lease term it
 * covers. The list lives in a gitignored JSON under _private/, since it names tenants.
 *
 *   npx tsx --env-file=<env with DATABASE_URL and BLOB_READ_WRITE_TOKEN> scripts/migrate/lease-pdfs.ts <json>
 *   ... --apply --by <email>
 *   ... --apply --by <email> --urls <json>   (a local copy: no upload, the links production already has)
 *
 * A row names the property (the start of its address), the unit's label and the term's start. The term must exist
 * and have no file yet; a term that has one is skipped, never replaced. A row with `create` is a lease the app
 * doesn't have: it's made through createLease, the same rules as New lease, then gets its PDF. Each PDF goes to the
 * private Blob store under leases/<leaseId>/, as the lease page's upload puts it, and is recorded as a LeaseFile
 * uploaded by --by, linked to its term, as storeLeaseFile does.
 */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { put, del } from "@vercel/blob";
import { makeClient } from "../../src/lib/db-client";
import { toYmd } from "../../src/lib/dates";
import { createLease } from "../../src/lib/tenants/core";

type Row = {
  property: string;
  unit: string;
  starts: string;
  file: string;
  name: string;
  create?: { tenants: { fullName: string; email?: string; phone?: string }[]; endsOn: string | null; rent: string };
};

const MAX_BYTES = 50 * 1024 * 1024; // UPLOAD_RULES.file

function safePath(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").slice(0, 120);
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => a.endsWith(".json"));
  if (!file) throw new Error("Pass the list's JSON file.");
  const apply = args.includes("--apply");
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const urlsAt = args.indexOf("--urls");
  const urls = urlsAt >= 0 ? (JSON.parse(readFileSync(args[urlsAt + 1], "utf8")) as Record<string, { url: string; pathname: string }>) : null;
  if (apply && !urls && !token) throw new Error("--apply needs BLOB_READ_WRITE_TOKEN (the private store).");
  const prisma = makeClient({ DATABASE_URL: process.env.DATABASE_URL });
  const byEmail = args[args.indexOf("--by") + 1];
  const by = apply ? await prisma.user.findFirst({ where: { email: byEmail ?? "" }, select: { id: true } }) : null;
  if (apply && !by) throw new Error("--apply needs --by <email> of a user in this database.");

  const { root, rows } = JSON.parse(readFileSync(file, "utf8")) as { root: string; rows: Row[] };
  const props = await prisma.property.findMany({ where: { archivedAt: null }, select: { id: true, address: true, units: true } });
  let done = 0;
  let skipped = 0;
  const problems: string[] = [];

  for (const row of rows) {
    const label = `${row.property} ${row.unit} from ${row.starts}`;
    const path = resolve(root, row.file);
    const size = statSync(path).size;
    if (size === 0 || size > MAX_BYTES) {
      problems.push(`${label}: file is ${size} bytes`);
      continue;
    }
    const matches = props.filter((p) => p.address.startsWith(row.property));
    if (matches.length !== 1) {
      problems.push(`${label}: ${matches.length} properties match`);
      continue;
    }
    const prop = matches[0];
    const leases = await prisma.lease.findMany({
      where: { propertyId: prop.id, unitLabel: row.unit },
      select: { id: true, unitId: true, terms: { select: { id: true, startsOn: true, endsOn: true, rent: true, fileId: true } } },
    });
    const hits = leases.flatMap((l) => l.terms.filter((t) => toYmd(t.startsOn) === row.starts).map((t) => ({ leaseId: l.id, term: t })));

    let leaseId: string;
    let termId: string;
    if (row.create) {
      if (hits.length) {
        problems.push(`${label}: a term already starts that day, so it isn't created again`);
        continue;
      }
      const unitId = leases[0]?.unitId ?? null;
      if (!unitId) {
        problems.push(`${label}: no unit id found for ${row.unit}`);
        continue;
      }
      console.log(`CREATE ${label}: ${row.create.tenants.map((t) => t.fullName).join(", ")}, to ${row.create.endsOn ?? "month to month"} at $${row.create.rent}`);
      if (!apply) {
        console.log(`  then attach ${row.name} (${Math.round(size / 1024)} KB)`);
        done++;
        continue;
      }
      leaseId = (
        await createLease(
          prisma,
          {
            propertyId: prop.id,
            unitId,
            tenants: row.create.tenants.map((t) => ({ new: { fullName: t.fullName, email: t.email ?? null, phone: t.phone ?? null } })),
            term: { startsOn: row.starts, endsOn: row.create.endsOn, rent: row.create.rent },
          },
          by,
        )
      ).id;
      const made = await prisma.leaseTerm.findFirstOrThrow({ where: { leaseId }, select: { id: true } });
      termId = made.id;
    } else {
      if (hits.length !== 1) {
        problems.push(`${label}: ${hits.length} terms start that day`);
        continue;
      }
      const { term } = hits[0];
      if (term.fileId) {
        console.log(`SKIP ${label}: already has a PDF`);
        skipped++;
        continue;
      }
      leaseId = hits[0].leaseId;
      termId = term.id;
      console.log(`ATTACH ${label} (to ${toYmd(term.endsOn) ?? "m2m"}, $${Number(term.rent)}): ${row.name} (${Math.round(size / 1024)} KB)`);
      if (!apply) {
        done++;
        continue;
      }
    }

    const blob = urls ? urls[row.name] : await put(`leases/${leaseId}/${safePath(row.name)}`, readFileSync(path), {
      access: "private",
      token,
      addRandomSuffix: true,
      contentType: "application/pdf",
    });
    if (!blob) {
      problems.push(`${label}: no stored link for ${row.name}`);
      continue;
    }
    try {
      await prisma.$transaction(async (tx) => {
        const still = await tx.leaseTerm.findUnique({ where: { id: termId }, select: { fileId: true } });
        if (!still || still.fileId) throw new Error("the term got a file meanwhile");
        const f = await tx.leaseFile.create({
          data: { leaseId, url: blob.url, pathname: blob.pathname, filename: row.name, size, contentType: "application/pdf", uploadedByUserId: by!.id },
          select: { id: true },
        });
        await tx.leaseTerm.update({ where: { id: termId }, data: { fileId: f.id } });
      });
      console.log(`  done: /tenants/${leaseId}`);
      done++;
    } catch (err) {
      if (!urls) await del(blob.url, { token });
      problems.push(`${label}: ${(err as Error).message}`);
    }
  }

  console.log(`\n${apply ? "Attached" : "Would attach"} ${done}, skipped ${skipped}, problems ${problems.length}`);
  for (const p of problems) console.log(`  ! ${p}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
