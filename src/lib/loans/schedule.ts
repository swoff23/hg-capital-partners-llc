/**
 * A loan's paydown and the equity it builds, by calendar year
 * (docs/specs/loan-equity.md section 3). Pure, so the property page, the
 * portfolio card and the tests share it. Dollars as numbers; each month's
 * interest and principal round to the cent, as servicers do, which matches
 * the Dec 2026 statements to the cent (one cent off on 647 Prospect).
 */

export interface LoanTerms {
  /** The note amount. */
  original: number;
  /** Percent a year, 7.875 for 7.875%. */
  ratePct: number;
  /** YYYY-MM-DD; the last payment is due in this month. */
  maturity: string;
  /** Months the loan amortizes over; null is interest only. */
  amortMonths: number | null;
  /** The balance on file, used for an interest-only loan. */
  balance: number | null;
  /** YYYY-MM-DD the loan closed; places a balloon loan's first payment (optional). */
  origination?: string | null;
}

export interface ValueTerms {
  /** The value on file today; null draws no equity. */
  value: number | null;
  purchasePrice: number | null;
  /** YYYY-MM-DD. */
  purchaseDate: string | null;
  /** Percent a year, compounded yearly, for the years after this one. */
  growthPct: number;
}

export interface YearRow {
  year: number;
  /** Principal paid in the year; through today in the running year. */
  principal: number;
  interest: number;
  /** At the year's end; today's in the running year. */
  balance: number;
  value: number | null;
  equity: number | null;
  /** This year, counted through today. */
  running: boolean;
  /** After this year: a forecast. */
  projected: boolean;
}

export interface Schedule {
  interestOnly: boolean;
  /** The first year a row covers: the purchase year or the loan's first, whichever is later. */
  startYear: number;
  /** The maturity year. */
  endYear: number;
  rows: YearRow[];
  /** Monthly principal and interest; null for interest only. */
  payment: number | null;
}

/** Values grow 3% a year after this one, for every property (Connor, Dec 10: fixed, not editable). */
export const EQUITY_GROWTH_PCT = 3;

const cents = (n: number) => Math.round(n * 100) / 100;

/** "2026-09" months as a count, so month arithmetic is integer math. */
const monthIndex = (ymd: string) => Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7)) - 1;
const yearOf = (index: number) => Math.floor(index / 12);

/** The standard payment for a fully amortizing loan. */
export function monthlyPayment(original: number, ratePct: number, months: number): number {
  const r = ratePct / 1200;
  if (r === 0) return cents(original / months);
  return cents((original * r) / (1 - (1 + r) ** -months));
}

/** Whether a loan has what a schedule needs. */
export function canSchedule(l: Partial<LoanTerms>): l is LoanTerms {
  if (!l.maturity || l.ratePct == null || !(l.ratePct >= 0)) return false;
  if (l.amortMonths) return (l.original ?? 0) > 0;
  return (l.balance ?? 0) > 0;
}

/** A value on Dec 31 of `year`, or today's in the running year (section 3, value by year). */
export function valueAt(year: number, today: string, v: ValueTerms): number | null {
  if (v.value == null) return null;
  const thisYear = Number(today.slice(0, 4));
  if (year >= thisYear) return cents(v.value * (1 + v.growthPct / 100) ** (year - thisYear));
  if (v.purchasePrice == null || !v.purchaseDate || v.purchaseDate >= today) return v.value;
  // A straight line from the purchase to today, read at the year's end.
  const t0 = Date.parse(v.purchaseDate);
  const t1 = Date.parse(today);
  const t = Date.parse(`${year}-12-31`);
  if (t <= t0) return v.purchasePrice;
  return cents(v.purchasePrice + ((v.value - v.purchasePrice) * (t - t0)) / (t1 - t0));
}

/**
 * The month of an amortizing loan's first payment. A fully amortizing loan's
 * last payment is its maturity, so the first is `amortMonths` before it. A
 * balloon loan matures sooner: when the origination on file plus the
 * amortization runs past maturity, the first payment is the month after
 * origination and the balance left at maturity is the balloon. (An origination
 * that runs short of maturity is an older loan's, left from a refi, and is
 * ignored.)
 */
function firstPaymentMonth(loan: LoanTerms): number {
  const last = monthIndex(loan.maturity);
  const fromMaturity = last - loan.amortMonths! + 1;
  if (loan.origination) {
    const fromOrigination = monthIndex(loan.origination) + 1;
    if (fromOrigination > fromMaturity && fromOrigination <= last) return fromOrigination;
  }
  return fromMaturity;
}

/**
 * The loan's years from the later of its first year and the purchase year to
 * maturity. A payment counts once its due date (the 1st) has come, so the
 * running year reads "so far". Null when the terms can't be right: an
 * amortizing loan whose first payment would fall before the purchase (a
 * balloon loan with no origination on file), which would draw a schedule
 * decades longer than the loan.
 */
export function loanSchedule(loan: LoanTerms, value: ValueTerms, today: string): Schedule | null {
  const thisYear = Number(today.slice(0, 4));
  const todayIndex = monthIndex(today);
  const last = monthIndex(loan.maturity);
  const r = loan.ratePct / 1200;
  const purchaseYear = value.purchaseDate ? Number(value.purchaseDate.slice(0, 4)) : null;

  const byYear = new Map<number, { principal: number; interest: number; balance: number }>();
  let payment: number | null = null;
  let firstYear: number;

  if (loan.amortMonths) {
    const first = firstPaymentMonth(loan);
    if (value.purchaseDate && first < monthIndex(value.purchaseDate)) return null;
    firstYear = yearOf(first);
    payment = monthlyPayment(loan.original, loan.ratePct, loan.amortMonths);
    let balance = loan.original;
    for (let m = first; m <= last; m++) {
      const interest = cents(balance * r);
      const principal = m === last ? balance : cents(payment - interest);
      balance = cents(balance - principal);
      const y = yearOf(m);
      // The rest of the running year is still to come: it keeps today's balance, and the walk goes on for later years.
      if (y === thisYear && m > todayIndex) continue;
      const row = byYear.get(y) ?? { principal: 0, interest: 0, balance: 0 };
      row.principal = cents(row.principal + principal);
      row.interest = cents(row.interest + interest);
      row.balance = balance;
      byYear.set(y, row);
    }
    // A running year with no payment yet holds the original: a loan whose first payment is later
    // this year, or next year when it closed (or the property was bought) this year or before.
    const owedNow = firstYear <= thisYear || (purchaseYear ?? Number(loan.origination?.slice(0, 4) ?? Infinity)) <= thisYear;
    if (!byYear.has(thisYear) && owedNow && yearOf(last) >= thisYear) {
      byYear.set(thisYear, { principal: 0, interest: 0, balance: loan.original });
      firstYear = Math.min(firstYear, thisYear);
    }
  } else {
    const balance = loan.balance ?? 0;
    firstYear = purchaseYear ?? thisYear;
    // The first payment is the first 1st on or after the purchase: a 1st before it came before the loan.
    const pd = value.purchaseDate;
    const firstDue = pd ? monthIndex(pd) + (Number(pd.slice(8, 10)) > 1 ? 1 : 0) : firstYear * 12;
    for (let y = firstYear; y <= yearOf(last); y++) {
      // Interest for the payments due in the year, through today in the running year.
      const from = Math.max(y * 12, firstDue);
      const to = Math.min(y * 12 + 11, last, y === thisYear ? todayIndex : Infinity);
      const months = Math.max(0, to - from + 1);
      byYear.set(y, { principal: 0, interest: cents(balance * r * months), balance });
    }
  }

  const startYear = Math.max(firstYear, purchaseYear ?? firstYear);
  const endYear = yearOf(last);
  const rows: YearRow[] = [];
  for (let y = startYear; y <= endYear; y++) {
    const b = byYear.get(y);
    if (!b) continue;
    const v = valueAt(y, today, value);
    rows.push({
      year: y,
      principal: b.principal,
      interest: b.interest,
      balance: b.balance,
      value: v,
      equity: v == null ? null : cents(v - b.balance),
      running: y === thisYear,
      projected: y > thisYear,
    });
  }
  return { interestOnly: !loan.amortMonths, startYear, endYear, rows, payment };
}

export interface PortfolioYear {
  year: number;
  value: number;
  balance: number;
  equity: number;
  running: boolean;
  projected: boolean;
}

/**
 * Every schedule's years summed, from the earliest start to `toYear`. Only a
 * property with a value counts, so a missing value can't read as negative
 * equity (charts.md D4). After a loan's maturity its last balance carries on,
 * as if refinanced at that balance (zero for a loan paid off), so a bridge
 * loan maturing doesn't drop the property out of the total.
 */
export function sumSchedules(items: { schedule: Schedule; value: ValueTerms }[], today: string, toYear: number): PortfolioYear[] {
  const thisYear = Number(today.slice(0, 4));
  const by = new Map<number, PortfolioYear>();
  for (const { schedule, value } of items) {
    if (value.value == null || !schedule.rows.length) continue;
    const lastRow = schedule.rows[schedule.rows.length - 1];
    for (let year = schedule.rows[0].year; year <= toYear; year++) {
      const row = schedule.rows.find((r) => r.year === year);
      const balance = row ? row.balance : year > lastRow.year ? lastRow.balance : null;
      const v = row ? row.value : valueAt(year, today, value);
      if (balance == null || v == null) continue;
      const y = by.get(year) ?? { year, value: 0, balance: 0, equity: 0, running: year === thisYear, projected: year > thisYear };
      y.value = cents(y.value + v);
      y.balance = cents(y.balance + balance);
      y.equity = cents(y.value - y.balance);
      by.set(year, y);
    }
  }
  return [...by.values()].sort((a, b) => a.year - b.year);
}
