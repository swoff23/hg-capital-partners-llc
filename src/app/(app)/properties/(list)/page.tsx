import { Plus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ScopeButton } from "@/components/filter-bar";
import { SortHeader } from "@/components/sort-header";
import { EmptyState, LinkButton, PageHeader, RowCell, Table, Td, Th, pendingRowFill, rowFill } from "@/components/ui";
import { Money } from "@/components/money";
import { shortAddress } from "@/lib/normalize";
import { openByPropertyWhere } from "@/lib/tasks/list-query";
import { parseBuildingCapex, parseUnits, propertyUnitCount } from "@/lib/property-types";
import { getCapexRules } from "@/lib/capex-rules";
import { cn, toMoneyNumber } from "@/lib/utils";
import { isSold } from "@/lib/properties/figures";
import { PortfolioCapexForecastCard } from "../../portfolio-capex";
import { PortfolioStrip } from "../portfolio-strip";
import { PortfolioEquityCard } from "../portfolio-equity";
import { todayYmdEastern } from "@/lib/dates";
import { PropertyFilters } from "../filters";
import {
  DEFAULT_PROPERTY_SORT,
  filterByStatus,
  isPropertyListFiltered,
  listTotals,
  parsePropertyFilters,
  sortProperties,
  statusOptions,
} from "../list";
import { PropertyStatus } from "../property-status";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Portfolio" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Portfolio (docs/brand-guidelines.md, sections 5 and 9): the summary strip
 * (value, loan balance, equity and LTV; charts D4 A), then one
 * 56px row per property (no photo tile: Connor, Nov 14), money
 * right-aligned and tabular, and a footer row that counts
 * and sums. The whole row opens the property. Below sm the status leads the
 * row's subline and the secondary columns drop. The 5-year CapEx forecast
 * sits under the table at #capex. A Status chip filters (several picks) and
 * the Property, Units and Value headers sort (street order, 15 before 118);
 * both live in the URL (selectors 3.6 and 3.7).
 */
export default async function PropertiesPage({ searchParams }: PageProps<"/properties">) {
  await requireUser();
  const filters = parsePropertyFilters(await searchParams);
  const [properties, openByProp, capexRules] = await Promise.all([
    prisma.property.findMany({ orderBy: { address: "asc" } }),
    prisma.task.groupBy({
      by: ["propertyId"],
      where: openByPropertyWhere,
      _count: true,
    }),
    getCapexRules(),
  ]);
  const openMap = new Map(openByProp.map((r) => [r.propertyId, r._count]));

  const listed = properties.map((p) => ({
    id: p.id,
    address: p.address,
    name: shortAddress(p.address) || p.address,
    entity: p.llcOwner?.trim() || null,
    status: p.status?.trim() || null,
    archived: p.archivedAt !== null,
    units: propertyUnitCount(p),
    openTasks: openMap.get(p.id) ?? 0,
    purchase: p.purchasePrice,
    value: p.value,
  }));
  // An archived property is on the list only under the Status chip's Archived, and in no count or sum (lib/archive.ts).
  const all = listed.filter((r) => !r.archived);
  const live = properties.filter((p) => p.archivedAt === null);

  // A sold property leaves every count and sum: the strip, the subtitle and the footer (charts D4), until the rows on show are all sold.
  // So does an archived one, always (listTotals).
  // The footer counts and sums the rows on show; the portfolio strip and the subtitle stay whole.
  const rows = sortProperties(filterByStatus(listed, filters.statuses), filters.sort);
  const archivedCount = listed.length - all.length;
  const totals = listTotals(rows);
  const whole = listTotals(all);

  // A sold or archived building leaves the CapEx forecast too (charts D4).
  const capexProperties = live
    .filter((p) => !isSold(p.status))
    .map((p) => ({
      id: p.id,
      address: p.address,
      units: parseUnits(p.units),
      building: parseBuildingCapex(p.buildingCapex),
    }));

  return (
    <>
      <PageHeader
        title="Portfolio"
        subtitle={
          all.length > 0 ? `${whole.label} · ${plural(whole.units, "unit", "units")}` : undefined
        }
        actions={
          <LinkButton href="/properties/new" variant="primary">
            <Plus aria-hidden="true" strokeWidth={1.75} className="h-4 w-4" />
            New property
          </LinkButton>
        }
      />

      {listed.length === 0 ? (
        <EmptyState>Add your first property to track its loan, units and tasks here.</EmptyState>
      ) : (
        <>
          {/* Purchase, units and open tasks are the footer's sums; the strip carries leverage (charts D4 A). */}
          <PortfolioStrip
            properties={live.map((p) => ({
              id: p.id,
              name: shortAddress(p.address) || p.address,
              status: p.status,
              value: toMoneyNumber(p.value),
              balance: toMoneyNumber(p.currentLoan),
            }))}
          />

          <PropertyFilters
            data={{
              statuses: listed.map((r) => ({ status: r.status, archived: r.archived })),
              options: statusOptions(all.map((r) => r.status), archivedCount),
              shown: rows.length,
              hidden: Math.max(0, all.length - rows.filter((r) => !r.archived).length),
              filtered: isPropertyListFiltered(filters),
            }}
          >
            {rows.length === 0 ? (
              <EmptyState action={<ScopeButton clear>Clear filters</ScopeButton>}>No properties match these filters.</EmptyState>
            ) : (
              <Table bleed className="mt-4">
                <thead>
                  <tr>
                    <SortHeader label="Property" field="address" defaultSort={DEFAULT_PROPERTY_SORT} />
                    <SortHeader
                      label="Units"
                      field="units"
                      defaultSort={DEFAULT_PROPERTY_SORT}
                      first="desc"
                      numeric
                      className="max-[480px]:hidden"
                    />
                    <Th numeric className="max-sm:hidden">
                      Open tasks
                    </Th>
                    <Th numeric className="max-md:hidden">
                      Purchase
                    </Th>
                    <SortHeader
                      label="Value"
                      field="value"
                      defaultSort={DEFAULT_PROPERTY_SORT}
                      first="desc"
                      numeric
                     
                    />
                    <Th className="max-sm:hidden">Status</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => {
                    const href = `/properties/${r.id}`;
                    return (
                      <tr key={r.id} className={cn("transition-colors duration-fast hover:bg-muted", pendingRowFill, rowFill)}>
                        {/* The address column takes the room the others leave, so a long address truncates instead of widening the table. */}
                        <RowCell href={href} first cell="w-full max-w-0">
                          <span className="min-w-0">
                            <span className="block truncate text-body text-foreground">{r.name}</span>
                            {(r.entity || r.status || r.archived) && (
                              <span className={cn("block truncate text-meta text-muted-foreground", !r.entity && "sm:hidden")}>
                                {/* The status column drops below sm, so its word leads the subline. */}
                                {r.archived ? (
                                  <span className="sm:hidden">
                                    Archived
                                    {r.entity && " · "}
                                  </span>
                                ) : (
                                  r.status && (
                                    <span className="sm:hidden">
                                      <PropertyStatus status={r.status} />
                                      {r.entity && " · "}
                                    </span>
                                  )
                                )}
                                {r.entity}
                              </span>
                            )}
                          </span>
                        </RowCell>
                        <RowCell href={href} numeric cell="max-[480px]:hidden">
                          {r.units ?? <span className="text-muted-foreground">—</span>}
                        </RowCell>
                        <RowCell href={href} numeric cell="max-sm:hidden" className={r.openTasks ? undefined : "text-muted-foreground"}>
                          {r.openTasks}
                        </RowCell>
                        <RowCell href={href} numeric cell="max-md:hidden">
                          <Money value={r.purchase} />
                        </RowCell>
                        <RowCell href={href} numeric>
                          <Money value={r.value} />
                        </RowCell>
                        <RowCell href={href} cell="max-sm:hidden" className="whitespace-nowrap text-meta">
                          {r.archived ? (
                            <span className="text-muted-foreground">Archived</span>
                          ) : r.status ? (
                            <PropertyStatus status={r.status} />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </RowCell>
                      </tr>
                    );
                  })}
                </tbody>
                {/* No footer under archived rows alone: they're in no count or sum. */}
                {rows.some((r) => !r.archived) && (
                  <tfoot>
                    <tr className="font-semibold">
                      <Td className="border-t border-line-strong">{totals.label}</Td>
                      <Td numeric className="border-t border-line-strong max-[480px]:hidden">
                        {totals.units}
                      </Td>
                      <Td numeric className="border-t border-line-strong max-sm:hidden">
                        {totals.openTasks}
                      </Td>
                      <Td numeric className="border-t border-line-strong max-md:hidden">
                        <Money value={totals.purchase} />
                      </Td>
                      <Td numeric className="border-t border-line-strong">
                        <Money value={totals.value} />
                      </Td>
                      <Td className="border-t border-line-strong max-sm:hidden" />
                    </tr>
                  </tfoot>
                )}
              </Table>
            )}
          </PropertyFilters>

          <PortfolioCapexForecastCard
            id="capex"
            className="mt-8 pointer-coarse:mt-6"
            properties={capexProperties}
            rules={capexRules}
          />

          <PortfolioEquityCard
            className="mt-8 pointer-coarse:mt-6"
            properties={live.filter((p) => !isSold(p.status) && (Number(p.currentLoan ?? 0) > 0 || p.loanMaturityDate))}
            today={todayYmdEastern()}
          />
        </>
      )}
    </>
  );
}

export const dynamic = "force-dynamic";
