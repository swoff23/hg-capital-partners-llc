import { canSchedule, loanSchedule, type Schedule, type ValueTerms } from "./schedule";

/** The property columns a schedule reads, as Prisma returns them. */
export interface ScheduleSource {
  loanOriginalAmount: { toString(): string } | null;
  loanRate: { toString(): string } | null;
  loanMaturityDate: Date | null;
  loanAmortMonths: number | null;
  loanOriginationDate: Date | null;
  currentLoan: { toString(): string } | null;
  value: { toString(): string } | null;
  purchasePrice: { toString(): string } | null;
  purchaseDate: Date | null;
}

const num = (v: { toString(): string } | null) => (v == null ? null : Number(v.toString()));
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function valueTerms(p: ScheduleSource, growthPct: number): ValueTerms {
  return { value: num(p.value), purchasePrice: num(p.purchasePrice), purchaseDate: ymd(p.purchaseDate), growthPct };
}

/** A property's schedule, or null when its loan lacks what one needs (docs/specs/loan-equity.md section 2). */
export function propertySchedule(p: ScheduleSource, growthPct: number, today: string): Schedule | null {
  const loan = {
    original: num(p.loanOriginalAmount) ?? 0,
    ratePct: num(p.loanRate) as number,
    maturity: ymd(p.loanMaturityDate) ?? "",
    amortMonths: p.loanAmortMonths,
    balance: num(p.currentLoan),
    origination: ymd(p.loanOriginationDate),
  };
  if (!canSchedule(loan)) return null;
  const s = loanSchedule(loan, valueTerms(p, growthPct), today);
  return s?.rows.length ? s : null;
}
