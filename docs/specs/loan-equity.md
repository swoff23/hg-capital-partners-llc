# Spec: Loan paydown and equity over time

Status: draft for Connor's approval. Nothing here is built. Written Dec 10 2026 against main at e00e979, the day the loan fields were filled from the mortgage statements (`scripts/migrate/loan-statements.ts`).

## 1. What Connor asked for

"An amortization table for each property, so we know how much equity we've built up in each property over time."

## 2. Decisions so far

| # | Question | Connor's answer |
|---|---|---|
| 1 | Where it lives | Both: the property page's Loan section and the portfolio page |
| 2 | What the value line does | Purchase price to today's value, then a growth rate going forward |
| 3 | How it looks | Option 1, year columns: the month chart's layout by year, with a by-year table under it |

Taken as decided, since Connor didn't object when they were listed:
- **Only the current loan.** A schedule starts when the loan on file began. The bridge loan a refi paid off isn't stored, so it isn't drawn.
- **Computed, not stored.** The schedule comes from the loan fields every time the page loads. A new rate, balance or refi redraws it.
- **Interest-only loans draw flat.** The balance stays at the amount owed until maturity.
- **No loan, no chart.** A property without the loan fields shows nothing new. Today that's 765/767 Prospect and 58 Mariner, held until Connor says what happened at maturity.
- **A fixed 3% a year** for every property (Connor, Dec 10: not editable; was a setting).

## 3. The math

All in `src/lib/loans/schedule.ts` (new), pure functions with unit tests.

- **Amortizing loan.** Monthly principal and interest is the standard payment: original amount, the rate over 12, and the amortization months. The first payment month is the maturity month minus the amortization months plus one. Each month's interest is the balance times the rate over 12; principal is the payment less that interest.
  - Checked against the statements: 118 Congress, 647 Prospect, 933 Lafayette, 15 Oxford, 428 Normal and 725 Linwood all come out at the statement's principal and interest to the cent.
- **Interest-only loan.** The balance is the balance on file until maturity, then the chart stops.
- **Year rows.** Principal and interest summed by calendar year; the balance is the year-end balance. The running year counts through today and projects the rest.
- **Value by year.**
  - Before today: a straight line from the purchase price at the purchase date to the value on file today. A property with no purchase price starts at today's value.
  - After today: today's value grown by the rate each year, compounded yearly.
  - No value on file: no equity is drawn. The table still shows principal, interest and balance. This follows charts.md D4, where a missing value can't read as negative equity.
- **Equity** is value minus balance at each year end.
- **Today's balance.** The chart's balance for today comes from the schedule, not from the Balance field. When they differ by more than $1,000 (an extra principal payment, say), the readout uses the schedule's figure and the Balance field is left alone. Making Balance follow the schedule is a follow-up (section 9).

## 4. Data changes

- **`Property.loanAmortMonths Int?` (new).** How many months the loan amortizes over. Blank means interest only.
  - On screen: an "Amortization" row in the Loan section, folded like Original loan. A choice field: Interest only, 15 years, 20 years, 25 years, 30 years.
  - Filled on landing: 360 for the six 30-year loans above. Blank (interest only) for 23 Sherwood and 415 Crescent.
  - Why a field and not the loan type text: "DSCR 30yr" is free text, and the schedule shouldn't depend on how a type is spelled.
- Both are additive migrations. No existing column changes.

## 5. Property page

The Loan section keeps its facts. Under them, when the loan has the fields it needs (original amount, rate and maturity, plus amortization or a balance for interest only):

1. **Header row.** "Equity" as the section's h3 on the left. On the right, a `SegmentedControl` sm: "10 years | Full term". 10 years is the default: the purchase year (or the loan's first year, whichever is later) through nine years later. Full term runs to maturity.
2. **Readout**, three fixed lines so nothing jumps while scrubbing:
   - "Equity · 2030" in `text-meta` `--muted-foreground`.
   - The figure in `text-figure-m`, through `Money`.
   - Three labeled figures in a row: Value, Balance and LTV, each a `text-meta` `--muted-foreground` label over a `text-body` figure (Connor, Dec 10, option A; it replaced one "Value $… · Balance $…" line). A year with no value shows the dash for Value and LTV.
   - Default year: the running year.
3. **Plot.** One column per year in `--chart-1`, the month chart's widths and baseline. Years after the running year are projections, drawn as `--chart-ref` columns: a 1.5px dashed `--input` edge, no fill (ruling R1). The running year is solid. Tap or arrow keys pick a year. The picked year's column gets a 1.5px `--foreground` box 3px clear of it, open at the baseline, at both spans (Connor, Dec 10, option B: the month chart's band read as a giant bar at Full term). Clicking 10 years picks the running year; clicking Full term picks the last year. The figure swaps without a fade (a fading figure flickered green on Connor's screen). The top tick uses a finer ladder than the month chart (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 times a power of ten), so $1.01M of bars tops out at $1.2M, not $2M.
4. **Year axis.** "25", "26" … under each column. With Full term (up to 31 columns) the labels thin to every fifth year when the plot is under 480px wide, the way the month chart drops to initials.
5. **Growth line.** Under the plot, in `text-meta` `--muted-foreground`: "Projected at 3% a year". Plain text; the rate is `EQUITY_GROWTH_PCT` in `src/lib/loans/schedule.ts`.
6. **By-year table.** Columns: Year, Principal, Interest, Balance, Equity. Five rows from the purchase year, then a "Show all 30 years" text link that opens the rest in place. Projected rows' figures sit in `--muted-foreground`. The running year reads "2026 so far" as the row label.
7. **Print.** Every year prints, as the month chart's print table does.

**Interest-only loans** (23 Sherwood, 415 Crescent): the plot still draws, since value growth still builds equity. The table drops Principal and adds nothing in its place. The section's subline under Equity: "Interest only until Mar 2027."

### Sizes

- **Laptop 1280x800:** as above, inside the main column.
- **Tablet 768x1024:** the same, touch sizes from the existing controls.
- **Mobile 375x667, and the side column:** the plot runs full width at the record size (96px). Where the section is under 28rem the table keeps Year, Balance and Equity; Principal and Interest drop, and the readout above already carries the picked year's figures. The Loan section sits in the property page's 320px side column at desktop sizes, so this holds there too (found in the build, Dec 10). At 320 "10 years | Full term" fits at 14px, checked against the month chart's control.

## 6. Portfolio page

A card titled "Equity" under the CapEx forecast card (`PortfolioCapexForecastCard`), the same anatomy as section 5 with every loan summed:
- Readout: "Equity · 2030", the total, then Value, Balance and LTV for all properties with a value and a loan schedule.
- Columns sum the properties with schedules. A property without one (no loan fields, or no value) is left out, and the card's source line says so: "9 of 11 properties · 765, 767 Prospect have no loan schedule".
- 10 years by default, starting from the running year minus two, or the newest counted loan's first year if that is later, so no year sums only some of the properties (found in the build, Dec 10: 2025 summed two loans and read as a jump in 2026). A loan past maturity carries its last balance forward. Full term runs to the latest maturity.
- No table under the portfolio card; each property's page carries its own. The card's line under the plot reads "Projected at 3% a year · " and then the source line.
- Phone: the same card, full width.

## 7. Copy

All strings, checked against docs/copy-rules.md:
- "Equity", "10 years", "Full term", "Equity · 2030", "Value $483,969 · Balance $303,555"
- "Projected at 3% a year"
- "Interest only until Mar 2027."
- "Show all 30 years"
- "2026 so far"
- Portfolio source line: "9 of 11 properties · 765, 767 Prospect have no loan schedule"
- Amortization choices: "Interest only", "15 years", "20 years", "25 years", "30 years"

## 8. Reuse check

| Piece | Reused, extended or new | Where |
|---|---|---|
| Year chart | **Extended**: `MonthBars` gets a `slots` mode for years, a per-slot `projected` flag drawn as `--chart-ref`, and a caller-supplied readout. The 12-month NOI chart keeps its props | `src/components/month-bars.tsx`; anatomy from docs/specs/charts.md 2.1 |
| Ticks | Reused | `src/lib/chart-scale.ts` `niceTop`, `tickLabel` |
| 10 years / Full term | Reused | `src/components/segmented-control.tsx` sm |
| Amortization row | Reused: `PropertyFact` with `kind="choice"` | `src/app/(app)/properties/[id]/edit-loan.tsx` |
| Table | Reused: `Table`, `Th`, `Td`, the record's fold link | `src/components/ui.tsx` |
| Portfolio card | Reused: `Card` layout of `PortfolioCapexForecastCard` | `src/app/(app)/properties/(list)/page.tsx` |
| Schedule math | **New** | `src/lib/loans/schedule.ts` with tests |
| Fields | **New**: `loanAmortMonths` | `prisma/schema.prisma`, one migration |

References behind the new parts, from Mobbin:
- [Opendoor estimated value](https://mobbin.com/screens/af22bb55-e74b-49f6-b09c-72d333040966): actual vs projected value drawn apart from today.
- [Origin forecast](https://mobbin.com/screens/e507b7e4-fb7b-4216-b983-8ef8e8397333): a Today marker with the forecast after it.
- [Rocket Money loan](https://mobbin.com/screens/ec4485f4-f259-45c2-b26d-d47f161a1c48): balance figure, chart and a history table under it.
- [Copilot](https://mobbin.com/screens/6b887c4a-2f3d-4dc7-a8ee-7111de0d5da3), [Monarch](https://mobbin.com/screens/1f103d17-e6e8-4d57-9dc8-048499ecaaf0): the headline figure over the chart on phones.

## 9. Rulings and follow-ups

- **R1 (new).** Projected columns use `--chart-ref` (dashed `--input` edge, no fill), the token whose job is budget, the nearest the guidelines have to a forecast. The approved drawing showed them as a lighter fill; a lighter fill is the dimming charts.md removed from CapEx for its 2:1 contrast, so the dashed edge stands in for it.
- **Follow-up: Balance follows the schedule.** Today Balance is typed. Once schedules exist, an amortizing loan's Balance could come from the schedule, with a typed value only as an override.
- **Follow-up: lender** on 647 Prospect, 933 Lafayette and 15 Oxford, which the statements don't name.
- **Follow-up: 765/767 Prospect and 58 Mariner**, held until Connor says what happened at maturity.

## 10. Definition of done

- `npm run check` passes; `schedule.ts` tests match the six statements to the cent.
- The migration runs on the local database and then production; the Amortization values are filled by a one-off script, dry run first.
- `npm run test:devices` and `npm run test:devices:dark` are clean. 118 Congress, 23 Sherwood and the portfolio page are opened at 320, 375, 768, 1280x800 and 1920.
