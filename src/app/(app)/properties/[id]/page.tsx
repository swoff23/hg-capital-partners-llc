import { notFound } from "next/navigation";
import { after } from "next/server";
import { isActionRender } from "@/lib/action-render";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { preload } from "@/lib/preload";
import { getEntityChoices, getPropertyById } from "@/lib/properties/read";
import { getPropertyFinancials } from "@/lib/quickbooks/queries";
import { recordView } from "@/lib/recent-views";
import { TextLink } from "@/components/ui";
import { toMoneyNumber } from "@/lib/utils";
import { toYmd, todayYmdEastern } from "@/lib/dates";
import { byDateThenStatus, isOverdue } from "@/lib/tasks/list";
import { propertyOpenTasksWhere } from "@/lib/tasks/list-query";
import { scheduledDay } from "@/lib/tasks/rules";
import { buildingLine, loanPosition } from "@/lib/properties/figures";
import { parseBuildingCapex, parseUnits, propertyUnitCount, withUnitIds } from "@/lib/property-types";
import { getCapexRules } from "@/lib/capex-rules";
import { countUnitRefs } from "@/lib/properties/unit-refs";
import { BackLink } from "@/components/back-link";
import { ArchivedNotice } from "@/components/record-archive";
import { archivedLine } from "@/lib/archive";
import { shortAddress } from "@/lib/normalize";
import { toWaitlistRow, type WaitlistRow } from "@/lib/waitlist/fields";
import { setPropertyArchived } from "../actions";
import { PropertyAddressField, PropertyDetailsSection, PropertyNotesSection } from "./edit-details";
import { DocumentsSection, propertyDocuments } from "./documents-section";
import { PropertyLoanSection } from "./edit-loan";
import { LoanEquity } from "./loan-equity";
import { propertySchedule } from "@/lib/loans/property-schedule";
import { EQUITY_GROWTH_PCT } from "@/lib/loans/schedule";
import { PropertyInsuranceSection } from "./edit-insurance";
import { UnitsSection } from "./edit-units";
import { TenantsSection } from "./tenants-section";
import { propertyTenants } from "@/lib/tenants/queries";
import { ListingsSection, type EditableListing } from "./edit-listings";
import { BuildingSystems } from "./building-capex";
import { CapexForecastCard } from "./capex-outlook";
import { PropertyFinancialsCard } from "./financials";
import { PropertyFactStrip } from "./record-strip";
import { PropertyMoreMenu } from "./property-more-menu";
import { PropertyPhoto } from "./property-photo";
import { PropertyTasksSection, type PropertyTask } from "./property-tasks";
import { PropertyRehabSection } from "./property-rehab";
import { PropertySpecSection } from "./property-spec";
import { FillOnArrival, PropertyMissingLine } from "./missing-line";
import { FindOnArrival } from "./find-on-arrival";
import { PropertyMissingProvider } from "./missing-context";
import { ofPriority, sectionCounts } from "@/lib/missing/checks";
import { handedOff, loadMissingInfo } from "@/lib/missing/queries";
import type { Metadata } from "next";
import { recordMetadata } from "@/lib/record-metadata";

/** The tab names the record (record-title.ts), so tabs and history can be told apart. */
export async function generateMetadata({ params }: PageProps<"/properties/[id]">): Promise<Metadata> {
  return recordMetadata("property", (await params).id);
}

const ymd = toYmd;

function d(v: unknown): string | null {
  return v == null ? null : (v as { toString(): string }).toString();
}

/** Who a task is assigned to, for the row's avatar: null if unassigned. */
function taskAssignee(t: {
  assigneeName: string | null;
  assigneeContactId: string | null;
  assignee: { name: string | null; email: string } | null;
  assigneeContact: { fullName: string } | null;
}): PropertyTask["who"] {
  const name = t.assignee ? t.assignee.name : (t.assigneeContact?.fullName ?? t.assigneeName);
  const email = t.assignee?.email ?? null;
  const label = name ?? email;
  if (!label) return null;
  return { label, name, email, contractor: !!t.assigneeContactId };
}

/**
 * A property's record (docs/brand-guidelines.md, sections 5 and 9): capped at
 * 1200 with a 320 rail from lg. The identity header (the address as the h1,
 * then beds, baths, square feet and units; the photo once one is set), the
 * four-fact strip, then the work
 * first (docs/specs/property-page.md): tasks, units and access, tenants, financials,
 * CapEx and rental listings, beside the facts rail (details, loan, insurance)
 * and the property's documents and notes. Below lg it's one column in that
 * order, so on a phone the tasks and lockbox codes sit under the figures.
 */
export default async function PropertyPage({ params }: PageProps<"/properties/[id]">) {
  const { id } = await params;
  // The Financials card and Documents read their own data further down; they start now, beside the page's reads.
  preload(getPropertyFinancials(id));
  preload(propertyDocuments(id));
  // One wave: the session check runs beside the reads and is awaited with them, so nothing is shown without it.
  const today = todayYmdEastern();
  const [user, property, openTasks, sourceDeal, propertyListings, capexRules, entities, missingInfo, handed, tenants] = await Promise.all([
    requireUser(),
    getPropertyById(id),
    prisma.task.findMany({
      where: propertyOpenTasksWhere(id),
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
      include: { assignee: { select: { name: true, email: true } }, assigneeContact: { select: { fullName: true } } },
    }),
    prisma.deal.findUnique({ where: { convertedPropertyId: id }, select: { id: true, address: true } }),
    prisma.listing.findMany({
      where: { propertyId: id },
      orderBy: { createdAt: "asc" },
      // The sign-up list rides along for the sheet's Waiting section; it never enters the editable listing.
      include: { photos: { orderBy: { sortOrder: "asc" } }, waitlist: { orderBy: { createdAt: "desc" } } },
    }),
    getCapexRules(),
    getEntityChoices(),
    // Its required blanks (docs/specs/missing-info.md, D2): the line under the header and the marks in each section.
    loadMissingInfo(today, { propertyId: id }),
    handedOff(),
    // Its rows come from the property's units; getPropertyById is cached, so this shares the page's own read.
    getPropertyById(id).then((p) => (p ? propertyTenants(id, p.units, today) : null)),
  ]);
  if (!property) notFound();
  // The equity chart's years (docs/specs/loan-equity.md).
  const schedule = propertySchedule(property, EQUITY_GROWTH_PCT, today);
  const missing = ofPriority(missingInfo.gaps, "required");
  const missingUnits: Record<string, number> = {};
  for (const g of missing) if (g.section === "units" && g.unitId) missingUnits[g.unitId] = (missingUnits[g.unitId] ?? 0) + 1;
  // Who archived it, for the notice: read only for an archived property, so a live one costs no extra query.
  const archivedBy = property.archivedByUserId
    ? await prisma.user.findUnique({ where: { id: property.archivedByUserId }, select: { name: true, email: true } })
    : null;
  // Puts it on top of this person's Recent in search, once the response is out.
  if (!(await isActionRender())) after(() => recordView(user.id, "PROPERTY", property.id));
  const units = parseUnits(property.units);
  const buildingCapex = parseBuildingCapex(property.buildingCapex);
  const listings: EditableListing[] = propertyListings.map((l) => ({
    id: l.id,
    unitLabel: l.unitLabel,
    zillowUrl: l.zillowUrl ?? "",
    rent: l.rent?.toString() ?? "",
    beds: l.beds ?? "",
    baths: l.baths ?? "",
    sqft: l.sqft?.toString() ?? "",
    availableDate: ymd(l.availableDate) ?? "",
    status: l.status,
    photos: l.photos.map((p) => ({ url: p.url, pathname: p.pathname })),
  }));

  // Each listing's sign-ups, newest first, their days read in Eastern.
  const waitlists: Record<string, WaitlistRow[]> = Object.fromEntries(propertyListings.map((l) => [l.id, l.waitlist.map(toWaitlistRow)]));

  const unitCount = propertyUnitCount(property) ?? 0;
  const unitLabels = [...new Set(units.map((u) => u.label?.trim()).filter((l): l is string => !!l))];

  // Each task's Due date, soonest first, as on Today. Past Due reads red by Today's rule (isOverdue: never
  // Waiting or Review). A Scheduled job's day rides with its status, after Due or not.
  const tasks = openTasks
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      waitingOn: t.status === "WAITING" ? t.waitingOn?.trim() || null : null,
      createdAt: t.createdAt,
      due: ymd(t.dueDate),
      scheduled: scheduledDay({ status: t.status, scheduledFor: ymd(t.scheduledFor) }),
      late: isOverdue({ status: t.status, due: ymd(t.dueDate) }, today),
      who: taskAssignee(t),
    }))
    .sort(byDateThenStatus((t) => t.due));

  const value = d(property.value);
  const balance = d(property.currentLoan);
  const position = loanPosition(value, balance);
  const subline = buildingLine({ beds: property.beds, baths: d(property.baths), sqft: property.sqft, units: unitCount });
  const version = property.updatedAt.toISOString();

  return (
    <PropertyMissingProvider fields={missing.flatMap((g) => (g.field ? [g.field] : []))} sections={sectionCounts(missing)} units={missingUnits}>
      <div className="max-w-300">
        <BackLink fallback="/properties" label="Portfolio" />

        {/* Identity: the address, then what the building is (Connor, Nov 14). Status lives in Details; the photo shows
          once one is set, and the ⋯ menu's "Add photo" sets the first. */}
        <header className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
          {/* Full width at 16:9 on a phone, often held at the building; 96x72 beside the title from sm. Nothing until set. */}
          <PropertyPhoto property={{ id: property.id, address: property.address, photoUrl: property.photoUrl }} canEdit />
          <div className="min-w-0 flex-1">
            {/* The ⋯ menu is centered on the address's first line, as on a task's page: the heading's 4px padding and half its line, less half the 32px button (44 on touch). */}
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <PropertyAddressField id={property.id} value={property.address} />
              </div>
              <div className="shrink-0 pt-1 pointer-coarse:-mt-px pointer-coarse:pt-0">
                <PropertyMoreMenu
                  id={property.id}
                  archived={!!property.archivedAt}
                  canAddListing={!property.archivedAt && listings.length === 0 && unitLabels.length > 0}
                  canAddPhoto={!property.archivedAt && !property.photoUrl}
                />
              </div>
            </div>
            {subline && <p className="text-meta text-muted-foreground">{subline}</p>}
          </div>
        </header>

        {property.archivedAt && (
          <ArchivedNotice className="mt-4" kind="property" id={property.id} line={archivedLine(archivedBy, property.archivedAt)} action={setPropertyArchived} />
        )}

        {/* Archived, it's out of Missing info, so it says nothing here either. */}
        {!property.archivedAt && <PropertyMissingLine className="mt-4" gaps={missing} handed={handed} />}

        {/* Open tasks isn't repeated here: the Tasks section shows its count. */}
        <PropertyFactStrip
          className="mt-6"
          property={{ value: toMoneyNumber(property.value), balance: toMoneyNumber(property.currentLoan) }}
          position={position}
        />

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10 pointer-coarse:mt-6">
          {/* The work: what's open here, how to get in, then the money and the plan. */}
          <div className="min-w-0 space-y-8 pointer-coarse:space-y-6">
            <PropertyTasksSection propertyId={property.id} tasks={tasks} today={today} />

            {/* A rehab's draws (docs/specs/rehab-draws.md, L3): only while one is open, or the property is Rehabbing with none. */}
            <PropertyRehabSection propertyId={property.id} status={property.status} />

            {/* The spec of the deal it came from (docs/specs/deal-specs.md): after Rehab while one shows, else after Tasks. */}
            <PropertySpecSection propertyId={property.id} />

            <UnitsSection
              propertyId={property.id}
              address={property.address}
              version={version}
              // Every unit with an id, so the save can tell a rename from a remove and an add.
              initial={withUnitIds(units)}
              rules={capexRules}
              // What names each unit, so removing one that's still in use asks first.
              unitRefs={countUnitRefs(openTasks, propertyListings)}
            />

            {tenants && <TenantsSection propertyId={property.id} data={tenants} today={today} />}

            <PropertyFinancialsCard propertyId={property.id} />

            <CapexForecastCard units={units} building={buildingCapex} rules={capexRules}>
              <BuildingSystems propertyId={property.id} version={version} initial={buildingCapex} rules={capexRules} />
            </CapexForecastCard>

            {/* Nothing until the first listing; the header's ⋯ "Add listing" opens its sheet. */}
            <ListingsSection
              propertyId={property.id}
              version={version}
              initial={listings}
              waitlists={waitlists}
              street={shortAddress(property.address)}
              unitLabels={unitLabels}
            />
          </div>

          {/* The facts rail, then the property's documents and notes. Sections sit 32px apart, 24 on touch. */}
          <div className="min-w-0 space-y-8 pointer-coarse:space-y-6">
            <PropertyDetailsSection
              property={{
                id: property.id,
                address: property.address,
                llcOwner: property.llcOwner,
                attorney: property.attorney,
                status: property.status,
                showOnMoveInForm: property.showOnMoveInForm,
                purchaseDate: ymd(property.purchaseDate),
                purchasePrice: d(property.purchasePrice),
                value,
                refinanceDate: ymd(property.refinanceDate),
                sqft: property.sqft,
                beds: property.beds,
                baths: d(property.baths),
                rentalRegistrationExpiry: ymd(property.rentalRegistrationExpiry),
                propertyTaxDueDate: ymd(property.propertyTaxDueDate),
              }}
              entities={entities}
            />

            <PropertyLoanSection
              loan={{
                id: property.id,
                address: property.address,
                value,
                currentLoan: balance,
                lender: property.lender,
                loanServicer: property.loanServicer,
                loanNumber: property.loanNumber,
                loanType: property.loanType,
                loanOriginalAmount: d(property.loanOriginalAmount),
                loanRate: d(property.loanRate),
                loanPaymentMonthly: d(property.loanPaymentMonthly),
                loanEscrow: property.loanEscrow,
                loanOriginationDate: ymd(property.loanOriginationDate),
                loanMaturityDate: ymd(property.loanMaturityDate),
                loanAmortMonths: property.loanAmortMonths == null ? "" : String(property.loanAmortMonths),
              }}
              equity={
                schedule && property.loanMaturityDate ? (
                  <LoanEquity
                    schedule={schedule}
                    maturity={ymd(property.loanMaturityDate)!}
                  />
                ) : undefined
              }
            />

            <PropertyInsuranceSection
              insurance={{
                id: property.id,
                address: property.address,
                insuranceCarrier: property.insuranceCarrier,
                insurancePolicyNo: property.insurancePolicyNo,
                insurancePremium: d(property.insurancePremium),
                insuranceCoverage: d(property.insuranceCoverage),
                insuranceDeductible: d(property.insuranceDeductible),
                insuranceLiability: property.insuranceLiability,
                insuranceMortgagee: property.insuranceMortgagee,
                insuranceRenewalDate: ymd(property.insuranceRenewalDate),
                replacementCost: d(property.replacementCost),
              }}
            />

            <DocumentsSection propertyId={property.id} />

            <PropertyNotesSection id={property.id} notes={property.notes} />
            {sourceDeal && (
              <p className="text-meta text-muted-foreground">
                From deal <TextLink href={`/deals/${sourceDeal.id}`}>{shortAddress(sourceDeal.address) || sourceDeal.address}</TextLink>
              </p>
            )}
          </div>
        </div>
        <FillOnArrival />
        <FindOnArrival />
      </div>
    </PropertyMissingProvider>
  );
}

export const dynamic = "force-dynamic";
