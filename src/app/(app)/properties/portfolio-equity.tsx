import { YearBars, type YearPoint } from "@/components/year-bars";
import { propertySchedule, valueTerms, type ScheduleSource } from "@/lib/loans/property-schedule";
import { EQUITY_GROWTH_PCT, sumSchedules } from "@/lib/loans/schedule";
import { shortAddress } from "@/lib/normalize";
import { fmtMoney } from "@/lib/utils";

/**
 * Equity across the portfolio (docs/specs/loan-equity.md section 6): every
 * property with a loan schedule and a value, summed by year, from two years
 * back or the newest loan's first year, whichever is later. No table; each property's page has its own. The line under the
 * chart says the growth it projects at and which properties it leaves out.
 */
export function PortfolioEquityCard({
  properties,
  today,
  className,
}: {
  properties: (ScheduleSource & { address: string })[];
  today: string;
  className?: string;
}) {
  const thisYear = Number(today.slice(0, 4));
  const items: Parameters<typeof sumSchedules>[0] = [];
  // Left out, by why: no loan schedule (blank loan terms), or a schedule but no value to set it against.
  const noSchedule: string[] = [];
  const noValue: string[] = [];
  for (const p of properties) {
    const schedule = propertySchedule(p, EQUITY_GROWTH_PCT, today);
    const value = valueTerms(p, EQUITY_GROWTH_PCT);
    const name = shortAddress(p.address) || p.address;
    if (!schedule) noSchedule.push(name);
    else if (value.value == null) noValue.push(name);
    else items.push({ schedule, value });
  }
  if (items.length === 0) return null;
  const toYear = Math.max(...items.map((i) => i.schedule.endYear));
  // From two years back, but never before every counted loan has a year on file: a year that summed
  // only the older loans would read as a jump in equity when the newer ones joined.
  const from = Math.max(thisYear - 2, ...items.map((i) => i.schedule.rows[0].year));
  const years = sumSchedules(items, today, toYear).filter((y) => y.year >= from);
  if (years.length === 0) return null;

  const points: YearPoint[] = years.map((y) => ({
    year: y.year,
    figure: y.equity,
    running: y.running,
    projected: y.projected,
    value: y.value,
    balance: y.balance,
    spoken: `${y.year}${y.running ? " so far" : y.projected ? ", projected" : ""}: equity ${fmtMoney(Math.round(y.equity))}, value ${fmtMoney(Math.round(y.value))}, balance ${fmtMoney(Math.round(y.balance))}`,
  }));

  // Names only when one reason covers two or fewer; past that the count says it.
  const counted = `${items.length} of ${properties.length} properties`;
  const left = noSchedule.length + noValue.length;
  const which =
    left === 0 || left > 2 || (noSchedule.length && noValue.length)
      ? null
      : noSchedule.length
        ? `${noSchedule.join(", ")} ${noSchedule.length === 1 ? "has" : "have"} no loan schedule`
        : `${noValue.join(", ")} ${noValue.length === 1 ? "has" : "have"} no value`;

  return (
    <YearBars
      id="equity"
      className={className}
      title="Equity"
      label="Equity"
      points={points}
      tenFrom={from}
      frame="section"
      footer={
        <>
          {/* Two lines, so neither runs past 320px; the names drop where they'd be cut off. */}
          <p className="mt-2 text-meta text-muted-foreground">Projected at {EQUITY_GROWTH_PCT}% a year</p>
          <p className="truncate text-meta text-muted-foreground">
            {left === 0 ? `All ${properties.length} properties` : counted}
            {which && <span className="@max-[36rem]:hidden"> · {which}</span>}
          </p>
        </>
      }
    />
  );
}
