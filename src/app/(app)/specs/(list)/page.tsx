import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { dayLabel, todayYmdEastern } from "@/lib/dates";
import { shortAddress } from "@/lib/normalize";
import { listSpecs, speccedCount } from "@/lib/specs/queries";
import { specListView, type SpecListView } from "@/lib/specs/views";
import { dealStageLabel } from "@/lib/config";
import { Money } from "@/components/money";
import { EmptyState, PageHeader, RowCell, Table, Td, Th, pendingRowFill, rowFill } from "@/components/ui";
import { cn } from "@/lib/utils";
import { SpecStageCell } from "../stage-cell";
import { SpecViewSwitch } from "../view-switch";

export const metadata: Metadata = { title: "Specs" };

const EMPTY: Record<SpecListView, string> = {
  specced: "No deals are being specced. Add a spec from a deal.",
  bought: "No bought deals have a spec yet.",
  passed: "No passed deals have a spec.",
  all: "No specs yet. Add one from a deal.",
};

const daysText = (n: number) => (n > 0 ? `${n} ${n === 1 ? "day" : "days"}` : null);

/**
 * Specs (docs/specs/deal-specs.md, Q10): every deal's spec in one place, by the deal's stage. Being specced is the
 * deals still open; Bought, the Closed ones (read only); Passed, the ones passed on. The stage is the deal's own
 * menu, so passing on a deal here moves its spec to Passed. The row opens the spec. Below sm each row is two lines.
 */
export default async function SpecsPage({ searchParams }: PageProps<"/specs">) {
  await requireUser();
  const view = specListView((await searchParams).view);
  const [rows, specced] = await Promise.all([listSpecs(view), speccedCount()]);
  const today = todayYmdEastern();

  return (
    <>
      <PageHeader title="Specs" />
      <div className="mb-4">
        <SpecViewSwitch view={view} specced={specced} />
      </div>

      {rows.length === 0 ? (
        <EmptyState>{EMPTY[view]}</EmptyState>
      ) : (
        <Table bleed>
          <thead>
            <tr>
              <Th>Address</Th>
              <Th className="max-sm:hidden">Stage</Th>
              <Th numeric className="max-sm:hidden">
                Estimate
              </Th>
              <Th numeric className="max-sm:hidden">
                Days
              </Th>
              <Th className="max-md:hidden">Updated</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => {
              const href = `/deals/${r.dealId}/spec`;
              const street = shortAddress(r.address) || r.address;
              const days = daysText(r.days);
              return (
                <tr key={r.specId} className={cn("group/row transition-colors duration-fast hover:bg-muted", pendingRowFill, rowFill)}>
                  <RowCell href={href} first cell="w-full max-w-0" className="max-sm:py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body text-foreground">{street}</span>
                      <span className="block truncate text-meta text-muted-foreground sm:hidden">
                        {dealStageLabel(r.status)} · <Money value={r.estimate} />
                        {days && ` · ${days}`}
                      </span>
                    </span>
                  </RowCell>
                  {/* Not a link: the menu changes the deal's stage. */}
                  <Td className="whitespace-nowrap align-middle max-sm:hidden">
                    <SpecStageCell dealId={r.dealId} status={r.status} />
                  </Td>
                  <RowCell href={href} numeric cell="max-sm:hidden">
                    <Money value={r.estimate} />
                  </RowCell>
                  <RowCell href={href} numeric cell="max-sm:hidden">
                    {r.days > 0 ? r.days : <span className="text-muted-foreground">—</span>}
                  </RowCell>
                  <RowCell href={href} cell="max-md:hidden" className="whitespace-nowrap text-body text-fg-2">
                    {dayLabel(todayYmdEastern(r.updatedAt), today)}
                  </RowCell>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}

export const dynamic = "force-dynamic";
