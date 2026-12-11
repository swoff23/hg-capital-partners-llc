import test from "node:test";
import assert from "node:assert/strict";
import { canSchedule, loanSchedule, monthlyPayment, sumSchedules, valueAt, type ValueTerms } from "./schedule";

const noValue: ValueTerms = { value: null, purchasePrice: null, purchaseDate: null, growthPct: 3 };

/** The balance after the statement's last payment, read from the year it falls in when that year is the running one. */
function balanceThrough(original: number, ratePct: number, maturity: string, today: string) {
  const s = loanSchedule({ original, ratePct, maturity, amortMonths: 360, balance: null }, noValue, today)!;
  return s.rows.find((r) => r.running)!.balance;
}

test("monthlyPayment: the six 30-year refis' principal and interest, from their statements", () => {
  assert.equal(monthlyPayment(322_500, 7.875, 360), 2_338.35);
  assert.equal(monthlyPayment(210_000, 6.875, 360), 1_379.55);
  assert.equal(monthlyPayment(236_250, 6.075, 360), 1_427.85);
  assert.equal(monthlyPayment(321_000, 6.075, 360), 1_940.06);
  assert.equal(monthlyPayment(360_000, 6.5, 360), 2_275.44);
  assert.equal(monthlyPayment(178_268.88, 6.5, 360), 1_126.78);
});

test("loanSchedule: balances after the Sept 2026 payment match the statements", () => {
  // Fay, Sep 2 2026 statements: the balance after the 09/01/26 payment.
  assert.equal(balanceThrough(322_500, 7.875, "2055-04-01", "2026-09-02"), 318_522.22);
  assert.equal(balanceThrough(236_250, 6.075, "2056-02-01", "2026-09-02"), 234_602.31);
  assert.equal(balanceThrough(321_000, 6.075, "2056-02-01", "2026-09-02"), 318_761.25);
  // 647 Prospect's statement says 207,625.96: a cent of servicer rounding.
  assert.ok(Math.abs(balanceThrough(210_000, 6.875, "2055-08-01", "2026-09-02") - 207_625.96) <= 0.01);
  // Vontive, Sep 18 2026: 725 Linwood after its first payment; 428 Normal before its first.
  assert.equal(balanceThrough(360_000, 6.5, "2056-08-01", "2026-09-18"), 359_674.56);
  assert.equal(balanceThrough(178_268.88, 6.5, "2056-09-01", "2026-09-18"), 178_268.88);
});

test("loanSchedule: the running year counts payments through today; later years are projected", () => {
  const s = loanSchedule(
    { original: 322_500, ratePct: 7.875, maturity: "2055-04-01", amortMonths: 360, balance: null },
    { value: 430_000, purchasePrice: 295_000, purchaseDate: "2024-10-30", growthPct: 3 },
    "2026-12-10",
  )!;
  assert.equal(s.startYear, 2025);
  assert.equal(s.endYear, 2055);
  assert.equal(s.payment, 2_338.35);
  const [y2025, y2026, y2027] = s.rows;
  assert.equal(y2025.year, 2025);
  assert.equal(y2025.projected, false);
  // 2026 holds all twelve payments by Dec 10, so it ends at Dec's balance.
  assert.equal(y2026.running, true);
  assert.equal(y2026.value, 430_000);
  assert.equal(y2026.equity, 430_000 - y2026.balance);
  assert.equal(y2027.projected, true);
  assert.equal(y2027.value, 442_900);
  // The last row pays it off.
  assert.equal(s.rows.at(-1)!.year, 2055);
  assert.equal(s.rows.at(-1)!.balance, 0);
  // Principal over the life is the loan.
  const paid = s.rows.reduce((t, r) => t + r.principal, 0);
  assert.ok(Math.abs(paid - 322_500) < 0.05);
});

test("loanSchedule: an interest-only loan keeps its balance and charges interest by month", () => {
  const s = loanSchedule(
    { original: 178_569, ratePct: 8.75, maturity: "2027-03-01", amortMonths: null, balance: 156_893.1 },
    { value: 280_000, purchasePrice: 150_000, purchaseDate: "2026-02-27", growthPct: 3 },
    "2026-12-10",
  )!;
  assert.equal(s.interestOnly, true);
  assert.equal(s.payment, null);
  assert.deepEqual(
    s.rows.map((r) => [r.year, r.balance, r.principal]),
    [
      [2026, 156_893.1, 0],
      [2027, 156_893.1, 0],
    ],
  );
  // Bought Feb 27, so the first payment is Mar 1: Mar through Dec 2026, ten months.
  assert.equal(s.rows[0].interest, Math.round(156_893.1 * (8.75 / 1200) * 10 * 100) / 100);
  // Jan through Mar 2027.
  assert.equal(s.rows[1].interest, Math.round(156_893.1 * (8.75 / 1200) * 3 * 100) / 100);
});

test("valueAt: a straight line from purchase to today, then compounding", () => {
  const v: ValueTerms = { value: 430_000, purchasePrice: 295_000, purchaseDate: "2024-10-30", growthPct: 3 };
  assert.equal(valueAt(2024, "2026-12-10", v)! > 295_000, true);
  assert.equal(valueAt(2026, "2026-12-10", v), 430_000);
  assert.equal(valueAt(2028, "2026-12-10", v), 456_187);
  assert.equal(valueAt(2026, "2026-12-10", { ...v, value: null }), null);
  // No purchase price: the past holds today's value.
  assert.equal(valueAt(2025, "2026-12-10", { ...v, purchasePrice: null }), 430_000);
});

test("canSchedule: needs a maturity, a rate, and an original amount or an interest-only balance", () => {
  assert.equal(canSchedule({ original: 1, ratePct: 6, maturity: "2056-01-01", amortMonths: 360, balance: null }), true);
  assert.equal(canSchedule({ original: 1, ratePct: 6, maturity: "2056-01-01", amortMonths: null, balance: null }), false);
  assert.equal(canSchedule({ original: 1, ratePct: 6, maturity: "2056-01-01", amortMonths: null, balance: 5 }), true);
  assert.equal(canSchedule({ original: 1, ratePct: null as unknown as number, maturity: "2056-01-01", amortMonths: 360, balance: null }), false);
  assert.equal(canSchedule({ original: 1, ratePct: 6, maturity: "", amortMonths: 360, balance: null }), false);
});

test("sumSchedules: values-only, and a matured loan's balance carries on", () => {
  const today = "2026-12-10";
  const a = { original: 100_000, ratePct: 6, maturity: "2056-01-01", amortMonths: 360, balance: null };
  const aValue: ValueTerms = { value: 200_000, purchasePrice: null, purchaseDate: "2026-01-15", growthPct: 0 };
  const b = { original: 50_000, ratePct: 10, maturity: "2027-03-01", amortMonths: null, balance: 40_000 };
  const bValue: ValueTerms = { value: 90_000, purchasePrice: null, purchaseDate: "2026-02-01", growthPct: 0 };
  const items = [
    { schedule: loanSchedule(a, aValue, today)!, value: aValue },
    { schedule: loanSchedule(b, bValue, today)!, value: bValue },
    { schedule: loanSchedule(a, noValue, today)!, value: noValue },
  ];
  const years = sumSchedules(items, today, 2029);
  assert.deepEqual(years.map((y) => y.year), [2026, 2027, 2028, 2029]);
  const y2028 = years.find((y) => y.year === 2028)!;
  // b matured in 2027 and carries its 40,000; the loan without a value is left out.
  assert.equal(y2028.value, 290_000);
  const aBalance = items[0].schedule.rows.find((r) => r.year === 2028)!.balance;
  assert.equal(y2028.balance, Math.round((aBalance + 40_000) * 100) / 100);
});

test("loanSchedule: a December closing paying from February holds the original in the running year", () => {
  const s = loanSchedule(
    { original: 200_000, ratePct: 7, maturity: "2057-01-01", amortMonths: 360, balance: null },
    { value: 260_000, purchasePrice: 250_000, purchaseDate: "2026-12-05", growthPct: 3 },
    "2026-12-10",
  )!;
  assert.equal(s.rows[0].year, 2026);
  assert.equal(s.rows[0].running, true);
  assert.equal(s.rows[0].balance, 200_000);
  assert.equal(s.rows[0].equity, 60_000);
  assert.equal(s.rows[1].year, 2027);
  assert.ok(s.rows[1].principal > 0);
});

test("loanSchedule: a balloon loan starts the month after origination; without one it draws nothing", () => {
  // 30-year amortization, a 5-year term.
  const loan = { original: 300_000, ratePct: 7, maturity: "2031-06-01", amortMonths: 360, balance: null };
  const value: ValueTerms = { value: 400_000, purchasePrice: 350_000, purchaseDate: "2026-05-15", growthPct: 3 };
  const s = loanSchedule({ ...loan, origination: "2026-05-15" }, value, "2026-12-10")!;
  assert.equal(s.rows[0].year, 2026);
  // Jun through Dec 2026, seven payments, then a balloon in Jun 2031.
  assert.ok(s.rows[0].balance < 300_000 && s.rows[0].balance > 297_000);
  const end = s.rows.at(-1)!;
  assert.equal(end.year, 2031);
  assert.equal(end.balance, 0);
  assert.ok(end.principal > 250_000);
  assert.equal(loanSchedule(loan, value, "2026-12-10"), null);
  // An older loan's origination, left from before a refi, is ignored.
  const refi = loanSchedule({ ...loan, maturity: "2056-06-01", origination: "2019-03-01" }, value, "2026-12-10")!;
  assert.equal(refi.payment, monthlyPayment(300_000, 7, 360));
  assert.equal(refi.rows.at(-1)!.year, 2056);
});

test("loanSchedule: interest only bought on the 1st counts that month", () => {
  const s = loanSchedule(
    { original: 100_000, ratePct: 12, maturity: "2027-12-01", amortMonths: null, balance: 100_000 },
    { value: 150_000, purchasePrice: 120_000, purchaseDate: "2026-11-01", growthPct: 3 },
    "2026-12-10",
  )!;
  assert.equal(s.rows[0].interest, 2_000);
});
