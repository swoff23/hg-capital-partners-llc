"use client";
import { useState } from "react";
import { Money } from "@/components/money";
import { Table, Td, Th, textLinkClass } from "@/components/ui";
import { YearBars, type YearPoint } from "@/components/year-bars";
import { EQUITY_GROWTH_PCT, type Schedule } from "@/lib/loans/schedule";
import { cn, fmtMoney } from "@/lib/utils";

/** Rows the table shows before "Show all". */
const FOLD = 5;

const monthYear = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Equity under the Loan section's facts (docs/specs/loan-equity.md section 5):
 * the year chart, the growth it projects at, then the paydown by year,
 * folded after five rows. Where the section is under 28rem (a phone, and
 * the page's side column) the table keeps Year, Balance and Equity.
 */
export function LoanEquity({
  schedule,
  maturity,
}: {
  schedule: Schedule;
  /** YYYY-MM-DD, for an interest-only loan's line. */
  maturity: string;
}) {
  const [all, setAll] = useState(false);
  const { rows, interestOnly } = schedule;

  const points: YearPoint[] = rows.map((r) => ({
    year: r.year,
    figure: r.equity,
    running: r.running,
    projected: r.projected,
    value: r.value,
    balance: r.balance,
    spoken:
      `${r.year}${r.running ? " so far" : r.projected ? ", projected" : ""}: ` +
      (r.equity == null ? `balance ${fmtMoney(Math.round(r.balance))}` : `equity ${fmtMoney(Math.round(r.equity))}, value ${fmtMoney(Math.round(r.value!))}, balance ${fmtMoney(Math.round(r.balance))}`),
  }));

  // Folded rows stay in the page, hidden on screen, so every year prints (spec section 5.7).
  const folded = (i: number) => !all && i >= FOLD;
  const muted = (projected: boolean) => projected && "text-muted-foreground";

  return (
    <div className="@container mt-6">
      <YearBars
        title="Equity"
        label="Equity"
        points={points}
        tenFrom={rows[0].year}
        frame="plain"
        subline={interestOnly ? `Interest only until ${monthYear(maturity)}.` : undefined}
        footer={<p className="mt-2 text-meta text-muted-foreground">Projected at {EQUITY_GROWTH_PCT}% a year</p>}
      />
      <Table className="mt-4">
        <thead>
          <tr>
            <Th>Year</Th>
            {!interestOnly && (
              <Th numeric className="@max-[28rem]:hidden">
                Principal
              </Th>
            )}
            <Th numeric className="@max-[28rem]:hidden">
              Interest
            </Th>
            <Th numeric>Balance</Th>
            <Th numeric>Equity</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.year} className={cn(folded(i) && "hidden print:table-row")}>
              <Td className="whitespace-nowrap">{r.running ? `${r.year} so far` : r.year}</Td>
              {!interestOnly && (
                <Td numeric className={cn("@max-[28rem]:hidden", muted(r.projected))}>
                  <Money value={r.principal} />
                </Td>
              )}
              <Td numeric className={cn("@max-[28rem]:hidden", muted(r.projected))}>
                <Money value={r.interest} />
              </Td>
              <Td numeric className={cn(muted(r.projected))}>
                <Money value={r.balance} />
              </Td>
              <Td numeric className={cn(muted(r.projected))}>
                {r.equity == null ? "—" : <Money value={r.equity} />}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {rows.length > FOLD && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className={cn(textLinkClass, "mt-2 rounded-sm pointer-coarse:min-h-11 print:hidden")}
        >
          {all ? "Show fewer" : `Show all ${rows.length} years`}
        </button>
      )}
    </div>
  );
}
