# Deal specs

Planned with Connor on Dec 11, 2026, one question at a time (S1 to S9 below), each drawn as low-fi options in [deal-specs/](deal-specs/). Nothing here gets built until he says "build it". He asked for it lightweight.

## 1. Summary

**Why.** Before buying, Pieter writes a spec for the house in a Google Sheet copied from a template: what gets done in each category, an estimate, and a Gantt of who works when. There are seven of these in Drive so far (152 Mang, 415 Crescent Ave and its Lower, a bathroom update, 361 Pennsylvania, 15 Oxford, 821 Castlebar). Connor wants Pieter to do all of it in the app, and wants no deal bought without one.

**What changes.**

- **Every spec belongs to a deal** (S1). A deal can't move to Closed until it has one.
- **A spec page of its own** (`/deals/[id]/spec`), opened from a new Spec row on the deal sheet, with a Scope / Timeline switch (S8).
- **Scope** starts with the 22 standard categories, empty (S3). Each category holds work lines, priced once or line by line, with optional lines kept out of the estimate until marked In (S4).
- **Timeline**: each row has who and how many days, and starts after another row or at close. The Gantt lays itself out, and bars drag (S6). Rows are the filled categories plus any extras Pieter adds, like Tenant acquisition (S9).
- **Contractors** get a link to the scope with no prices (S5).
- **At purchase** the spec freezes as the buying record (S7). It shows read only on the property, and the property's rehab budget can start from it (S2).

## 2. Decisions

| # | Decision |
|---|---|
| S1 | A spec lives on the deal. Connor: "a deal needs a spec on it before it could get purchased. And the spec needs to be in the app before the purchase goes through." Deals we pass on keep their spec as a record |
| S2 | When the deal closes, the spec follows it to the property, and the rehab budget can start from it: "Start from the spec" makes one budget line per category, priced at its estimate, with its work list on the line. Uploading the lender's worksheet still replaces the lines when the lender splits them differently |
| S3 | A new spec starts with the standard categories, empty, in the sheet's order. Empty categories don't show once the spec is read, shared or used for the rehab. One shared list; any partner can add a category to it from the spec page |
| S4 | A category is a list of work lines. Price the category once, or price lines and it adds them up. An optional line carries its own price and stays out of the estimate until it's marked In. "By other" and "owner supplies" are words on a line. The sheet's material count rows (mud, board, baseboard feet) are dropped |
| S5 | Contractors see the spec through a link: the scope, no prices, always current, and Pieter can turn it off. Taken as recommended; Connor moved on without picking |
| S6 | The timeline is part of the spec. Each row has who, days and "starts after" (another row, or close). The Gantt lays it out; dragging a bar moves it and every row after it, dragging its end changes its days. Before a close date it counts in weeks from close; with one, real dates. Connor: "lightweight… how long for each thing… eventually it spits out a Gantt chart and he can move it around" |
| S7 | The timeline is a buying record. At purchase the spec freezes (scope and timeline) and stays read only on the property; real work is tracked in Tasks as today. Connor first picked "plan by hand", then: "just do C, it's just for the buying record" |
| S8 | The spec gets its own page, opened from a Spec row on the deal sheet ("$46,000 · 24 days · Open", or Add spec). Not inside the 672px sheet, and deals don't become full pages |
| S9 | Timeline rows: every category with a price or a line gets a row (emptying it removes the row), plus extra rows Pieter types. Who is the task assignee picker: a contractor or a partner |
| S10 | A Specs tab in the sidebar, under Deals, lists every deal's spec by the deal's stage: Being specced (open deals, the default), Bought (Closed), Passed and All ([q10](deal-specs/q10-specs-tab.svg), option A). Connor: "we need a way to move something from being specced to passed… if we pass on the deal." Each row's Stage is the deal's own stage menu, so picking Pass moves it to Passed; Closed asks for a spec as everywhere. The row opens the spec |

**Defaults taken with the questions.**

- **The Closed gate is a hard stop.** Picking Closed on a deal without a spec opens a dialog with Add spec; the stage doesn't change. A spec counts once one category has an estimate above zero. Deals already Closed stay as they are.
- **The Invoice Tracking tab is dropped.** 152 Mang's still holds the template's placeholder rows; contractor bills live in Invoices.
- **Drawn and Remaining leave the spec.** They come from draws, which start after purchase, so they live on the rehab (S2).
- **Days are calendar days,** as the sheet's columns are.
- **Moving a deal back out of Closed unfreezes its spec,** so a mis-click can be undone.
- **Partners only edit.** A contractor sees only the link's read-only scope.

## 3. What we found

**The sheet.** 152 Mang Specs (Pieter, Nov 24) has four tabs, the same four as 415 Crescent Ave Lower. Older ones (821 Castlebar, 2024) use a tab per trade.

- **Initial Specs**: "JOB SITE: 152 Mang", then Category, Specifications, Estimate, Drawn, Remaining. Most categories carry one price on their first line; Plumbing prices two lines. Two lines read "***Optional Price to…***" with their own price, counted in the total. Lines like "Flooring by other" and "OWNER SUPPLIES CABINETS AND FIXTURES" say who supplies what. Drywall and Trim have material count rows, all blank. An "Errors" category is the contingency.
- **Invoice Tracking**: Category, Contractor, Milestone, Amount, Completed, Paid. Placeholder rows only.
- **Reno Timeline**: Property address, Date of close, then rows of Contractor and Project against one column per calendar day, colored Planned or Delayed. 15 rows: most are categories (Demo, Plumbing, Paint), some aren't (Tenant Acquisition, Curb Cut, Driveway, Kitchen). Contractors and Pieter are on it.
- **Categories**: the 22, alphabetical: Appliances, Cabinets, Cleaning, Countertops, Drawings, Drywall, Electric, Errors, Exterior, Flooring & Tile, Framing & Demolition, Glass & Mirrors, HVAC, Insulation, Landscaping, Paint, Permit, Plumbing, Preparation, Roofing, Trim, Windows. The spec tab orders them by job sequence (Preparation, Framing & Demolition, Windows, Exterior, Plumbing, HVAC, Electric, Insulation, Drywall, Paint, Trim, Flooring & Tile, Cabinets, Countertops, Appliances, Glass & Mirrors, Cleaning, Errors); the seed uses that order with the rest placed where they fall in a job: Preparation, Drawings, Permit, Framing & Demolition, Roofing, Windows, Exterior, Plumbing, HVAC, Electric, Insulation, Drywall, Paint, Trim, Flooring & Tile, Cabinets, Countertops, Appliances, Glass & Mirrors, Landscaping, Cleaning, Errors.

**Not emailed.** No spec went out by email in the last six months; it's handed over on site or as a Drive link.

**The app today.** A deal opens as a sheet over the Deals list (there's no deal page). Closed is its stage `CLOSED!`, and moving there links it to the property at the same address (`lib/deals/property-link.ts`). A rehab's budget is lines with original and change order (`RehabLine`), set up by worksheet upload or typed lines (rehab-draws.md R7). Tasks carry an assignee that is a user or a contractor.

**Outside references** (Mobbin).

- Plane's timeline: a Days column beside the bars ([Mobbin](https://mobbin.com/screens/397044d9-1860-45dc-b7a4-8651ad76e705)), for S6.
- Wrike's Gantt: duration set on the bar ([Mobbin](https://mobbin.com/screens/36e7b1aa-75f0-49da-9141-d5150da8a8e1)), for dragging a bar's end.
- Coda's timeline ([Mobbin](https://mobbin.com/screens/eb1600f4-7494-49ca-bcee-7c3c875c6939)), for a light Gantt inside a page.
- Jobber's quote builder: line items with "Add Optional Line Item" ([Mobbin](https://mobbin.com/screens/b5c9bb3a-ed9c-465f-ae27-b7ac98ba717f)), for S4.
- HoneyBook's invoice: sections with sub items and a total each ([Mobbin](https://mobbin.com/screens/fdaf70fd-4837-4cbc-b658-d25296ce7bc0)), for the Scope list.

## 4. How the numbers work

Per category:

- **Estimate** = the sum of its priced lines that aren't optional, plus optional lines marked In. With no priced line, the category's own price. Once a line is priced, the category's price field shows the sum and isn't typed.
- **Optional** = its optional lines not marked In.

Per spec: **Estimate** and **Optional** add up the categories. **Days** is the last row's finish day.

Timeline, per row: **start** = the end of the row it starts after (or close, day 1), plus the days its bar was dragged later. **End** = start + days − 1. Dragging a bar sets its lag; the rows after it follow through "starts after". A bar can't be dragged before the row it follows ends. With a **close date** on the spec, day 1 is that date; without one, the header reads Week 1, Week 2.

At "Start from the spec": one rehab line per category with an estimate above zero, named for the category, original = its estimate. Optional lines not marked In don't come over.

## 5. Data

Planning-level sketch; the build settles names and indexes (Opus for the schema and migration). Every new table gets row level security in its migration (`src/lib/db-rls.test.ts`). Amounts are `Decimal(12, 2)`, typed as whole dollars like draws.

- **SpecCategory**: the shared list. Name, position. Seeded with the 22 (section 3).
- **Spec**: deal (unique), close date (optional), frozen at (set when the deal moves to Closed, cleared if it leaves), contractor link token and when it was turned off, who changed it last, timestamps.
- **SpecSection**: spec, category, price (null when lines carry prices), position. Made when Pieter first types in a category.
- **SpecLine**: section, text, price (optional), optional (yes/no), included (an optional line marked In), position.
- **SpecRow**: spec, section (a category's row) or label (an extra row), assignee user or contractor (one or none, as on Task), days, after (another row, or null for close), lag days, position.
- **RehabLine** gains `specSectionId` (optional), so a line started from the spec shows that category's work list.

## 6. Screens

**Deal sheet.** A Spec row in the main column, after the deal's figures: "$46,000 · 24 days" as a link to the spec, or Add spec. Closed in the stage picker checks the spec first (dialog: heading "Add a spec first", one line, Add spec and Cancel).

**Spec page** (`/deals/[id]/spec`): a `BackLink` to the deal, the heading, `FactStrip` with Estimate, Optional and Days, then `SegmentedControl` (md) Scope | Timeline, Contractor link and a More menu (Turn off link) at the right of the heading.

- **Scope**: one card per category in the seeded order. A category shows its name and estimate, its lines with their prices, "Optional" as a gray tag with an In switch, and Add a line. Lines edit in place on a mouse (the inline field), in a small sheet on touch. Empty categories show as one dim row each, so Pieter can still fill them.
- **Timeline**: the rows table (Category, Who, Days, Starts after) beside the Gantt, Close date above it, Add a row under it.

**Frozen.** After the deal closes, the page reads the same with nothing editable, and the property page gets a Spec section in its main column (after Rehab while one is open, else after Tasks): "$46,000 · 24 days · Open spec". The rehab's empty Budget gains Start from the spec beside Upload the lender's worksheet.

**Contractor link** (`/s/[token]`, public, like the crew link at `/j/[token]`): "152 Mang · Scope of work", each filled category with its lines, optional lines labeled Optional. No prices, no estimate, no timeline. A turned-off link shows the gone page the crew link uses.

**At each size.**

- **Laptop 1280**: as above; the Gantt shows about four weeks and scrolls sideways inside its box.
- **Tablet 768**: the same page and touch layout. The rows table stacks above the Gantt. Bars drag with a finger.
- **Phone 375**: the strip goes 2 by 2. Each category is a card and a tap on a line opens its sheet. Timeline is a list ("Plumbing · Felipe · Week 2, 4 days"), each row opening a sheet for who, days and starts after, with the Gantt read only above it. Dragging is tablet and up.

**Color.** Bars are `--chart-1`. Nothing is colored for late or on time, since the plan freezes at purchase (S7). Optional uses the gray tag, not a status color.

## 7. Reuse check

**Reused as is.** `Sheet` and `FormSheet`, `BackLink`, `FactStrip`, `SegmentedControl`, the inline field, the assignee picker (contractor or partner), `ConfirmDialog` for the Closed gate, the crew link's token and gone page (`app/j/[token]`), `Money`.

**Extended.**

- Deal sheet: a Spec row. Deal stage change (`lib/deals/service.ts` `patchDeal`, and any bulk stage change): refuses Closed without a spec, and freezes or unfreezes the spec.
- Rehab Budget's empty state (`draws/[id]/budget.tsx`): Start from the spec. `RehabLine` gains `specSectionId`; the line sheet shows the work list when set.
- Property page: a Spec section.

**New.**

- The spec page and its data (section 5).
- **The Gantt.** No registry item and no chart in charts.md fits, so it's composed from React Aria's `useMove` for dragging and stock parts, on Plane's and Wrike's anatomy (section 3). Keyboard: Left and Right move a focused bar a day, Shift with them changes its days. Said here because it's invented.
- The contractor scope page (`/s/[token]`).

## 8. Out of scope

- Planned against actual, Delayed, or tasks made from rows (S7).
- Invoice milestones (defaults).
- Copying a past spec (S3 picked standard categories).
- A spec on a property with no deal. Deals already Closed have none.
- PDF export (S5).

## 9. Build notes (Dec 11)

What changed from the plan above while building, and why.

- **Spec row.** The figures are the link; "Open" beside them wrapped to a second line in the sheet's 256px rail.
- **The Closed gate** checks the spec when Closed is picked, in the deal sheet and the list row's stage menu (`deals/closed-gate.tsx`), and shows the dialog. The stage save refuses on its own as well (`NO_SPEC_YET` on `status`), which is what a bulk change or Undo back to Closed gets as a toast.
- **Back link.** A long street ends in an ellipsis on one line (`BackLink` now truncates its label); short labels look the same.
- **Route group.** The deal's own page and loading screen moved to `deals/[id]/(record)/`, so `/deals/[id]/spec` gets its own loading screen instead of the deals list's (`loading-screens.test.ts`). URLs are unchanged.
- **Timeline rows table** is a grid of fixed 44px rows, not a `<table>`, so each row lines up exactly with its bar. An added row's name opens its sheet (rename, Delete row); category rows aren't renamed.
- **Phone lines.** Below sm a line's words take their own row with its tag, In switch, price and ⋯ under them.
- **Device check.** `setup.ts` seeds one spec on the first open deal when the local DB has none; `/deals/[id]/spec#spec` and `/s/[token]` sample it.

- **Add a line (Connor, Dec 11).** No sheet: Add a line opens a row to type in, as a task's checklist does (`components/add-item-row.tsx`, shared with it). Enter adds the line and keeps the row open for the next; a pasted list adds a line each. The price goes on the line's own row and ⋯ makes it optional. An empty category's Add a line opens the row under its header.
- **Line rows** hover as one fill, as the checklist's do (`editRowClass`, `editRowWordsClass` in `components/ui.tsx`), and the price sits on the row's right edge.
- **Specs tab (S10).** `/specs`, with columns Address, Stage, Estimate, Days and Updated. Updated drops below md; below sm each row is the street over "stage · estimate · days". Only Being specced shows a count, and it reads "Open" below sm, so the four segments fit at 320 (as on Invoices). The stage cell is `DealStageMenu`, which the deal sheet's Stage row now uses too. An archived deal's spec is in no view. The sidebar keeps Specs current on a spec page.

## 10. Open items for the build

- The deals refresh script (`scripts/migrate/deals-refresh.ts --sheet-wins`) can write Closed from the sheet. It skips the gate and prints the deals it moves to Closed without a spec (built).
- A rehab still needs a lender holdback. A cash purchase keeps its frozen spec on the property but gets no rehab, as today.
- A rehab covering two properties offers each linked deal's spec in Start from the spec.
- Keep real deal figures out of the repo; the mockups and this doc use synthetic amounts.
