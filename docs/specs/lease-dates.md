# Lease dates: one lease line, move-out on notice

Planned with Connor on Dec 10, 2026, after he asked why a lease has a move-in and move-out date as well as a lease start and end. He took the recommendation on all three questions and said "build it" the same day. Built Dec 11.

![Q1: today's Details rail and three options; B picked](lease-dates/01-approach.svg)

## 1. Summary

**Why.** The lease page shows two pairs of dates that look like the same thing. The Details rail has Moved in, Moves out, and Term ends; the Terms section under it lists every term's start and end. "Moves out" and "Term ends" sit two rows apart, and Moved in nearly always equals the first term's start. The New lease form asks the same way: Moves in, then Starts and Ends.

They are different facts, and the data keeps both:

- **The stay** (`Lease.movesIn`, `Lease.movesOut`): when the household lives there. It drives who lives there today, when a unit turns vacant for contractors, the resident link, the overlap check between households, and the task page's "Moves out Jan 31".
- **The terms** (`LeaseTerm.startsOn`, `endsOn`): what they signed. Rent, the housing authority split, and the lease-end reminder.

**What changes.** Only what the pages show and ask. No schema change.

- The rail shows one **Lease** line (the current term's dates) and **Tenant since** (the move-in, month and year).
- There is no move-out row until they give notice. A **They gave notice** link adds the date; then a **Moving out** row leads the rail.
- The New lease form asks only **Starts** and **Ends** (with Month to month). The move-in day is saved as the Starts day.
- Moving the first term's start moves the move-in day with it, when the two matched.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | Rail option B: one Lease line from the current term, Tenant since from the move-in, no move-out row until notice (Q1) |
| D2 | New lease form asks Starts, Ends and Month to month only. Move-in is saved as Starts. A different move-in day is fixed afterward on Tenant since (Q2, option A) |
| D3 | Upcoming lease: Lease row only, no Tenant since (Q3) |
| D4 | Current lease after notice: Moving out first, then Lease, then Tenant since. Clearing Moving out brings back They gave notice (Q3) |
| D5 | Past lease: one "Lived here Jun 2023 to Jan 2027" row and a "Last lease" row. No notice link (Q3) |
| D6 | Imported lease with no move-in: Tenant since shows the first term's start; with no term either, "Add move-in date" (Q3) |
| D7 | "Term ends" leaves the rail. Tapping the Lease row opens that term's sheet, the one a Terms row opens (Q3) |

![Q2: the New lease form asks Starts and Ends only](lease-dates/02-new-lease-form.svg)

![Q3: upcoming, after notice, past and imported](lease-dates/03-other-states.svg)

## 3. Calls made in this spec, for Connor to check before "build it"

1. **Month to month wording.** The rail reuses `termDates`, so it reads "Jun 1, 2026, month to month", matching the Terms section. The Q3 sketch said "Since Jun 1, 2026, month to month"; matching the section wins.
2. **Lived here edits two dates in one row.** Each date in "Jun 2023 to Jan 2027" is its own tap target (an `InlineField`), so the row stays one line and needs no new popover.
3. **Tenant since edits with the full date.** The row shows "Jun 2023"; its picker opens on Jun 1, 2023. The toast reads "Move-in set to Jun 1, 2023".
4. **They gave notice** is a `RailVerb` that opens the same date field Moves out uses today. The toast stays "Dana Lee moves out Jan 31" with Undo.
5. **The move-in follows the first term only when they matched.** If the first term starts Jun 1 and the move-in is Jun 1, moving the start to Jun 5 moves both. If the move-in was May 28, it stays. Later terms never touch it. The overlap check between households runs on the new day, and a refusal shows on the Starts field.
6. **Leases created elsewhere are unchanged.** The move-in playbook still sets its own date; the import keeps what the sheet had.
7. **An upcoming lease shows Moves in when the Lease can't say it**: with no term yet (a move-in playbook's lease), or when the move-in isn't the first term's start. Otherwise the household's move-in day would be nowhere on the page. Added during the build.
8. **Phone chips** shorten the Lease dates to month and year ("Jun 2026 to May 2027") so each chip stays on one line. The rail at lg keeps full dates.

## 4. How it works

### The rail (`src/app/(app)/tenants/[id]/facts.tsx`)

Rows, in order, by `status`:

| Status | Date rows |
|---|---|
| upcoming | Lease, and Moves in only with no term or a different day (call 7) |
| current, no notice | Lease, Tenant since, then the They gave notice verb at the end of the rail |
| current, notice given | Moving out, Lease, Tenant since |
| past | Lived here, Last lease |

- **Lease**: `termDates(term)` for the term in force today (upcoming: the first term; past: the last). A button that calls `useTermSheet().edit(term)`. With no term, the existing "Add the signed lease" `RailVerb`. `FactValues.term` gains `startsOn` so the button has the whole `EditTerm`; the view passes the matching `TermRow`.
- **Tenant since**: `InlineField kind="date"` on `movesIn`, its read value `monthYear(movesIn ?? firstTerm.startsOn)`. Empty with neither: "Add move-in date".
- **Moving out**: the Moves out `InlineField` as today, renamed. Shown only when `movesOut` is set or while the verb has opened it.
- **They gave notice**: `RailVerb`; opens the Moving out field in edit mode. Hidden on past leases.
- **Term ends** row: removed. Rent, Housing authority, Who pays, Contact, Contact email and Deposit stay.
- `loading.tsx`: the skeleton's rows follow (Lease, Tenant since; Moves out and Term ends go).

### The New lease form (`src/app/(app)/tenants/new/new-lease-form.tsx`, `actions.ts`)

- The Moves in `PickField` goes. The Dates group is Starts, Ends, Month to month.
- `readNewLease` in `src/lib/tenants/core.ts`: when `movesIn` is absent and a term is given, `movesIn = term.startsOn`. The overlap check runs on that day, as now. The success toast's "from Jul 1" reads the Starts day.

### Moving the first term's start (`patchTerm`, `src/lib/tenants/core.ts`)

In the same transaction: when the patched term is the lease's earliest and `lease.movesIn` equals its old `startsOn`, set `movesIn` to the new start through `assertNoOverlap`. A refusal fails on `startsOn`.

### Unchanged

The task page's Tenants row ("Moves out Jan 31", "Moves in Feb 1"), the property page's Tenants section, the lease-end reminder (still stops once a move-out is set), the move-out playbook box, the resident link's end day, the Tasks list, and every query.

## 5. Reuse check

- **Reused as is:** `InlineField`, `RailVerb`, `useTermSheet().edit` and the term sheet, `termDates`, `monthYear`, `shortNames` in the move-out toast, `assertNoOverlap`, `readStay`.
- **Extended:** `LeaseFacts` (rows by status), `FactValues.term` (adds `startsOn`), `readNewLease` (move-in from Starts), `patchTerm` (moves a matching move-in).
- **New:** nothing. No new component, field or table.

## 6. What else reads these dates

Checked Dec 10 by searching every reader and writer of `movesIn`, `movesOut` and the term dates. No column, type or query changes, so none of these need rewriting. Two of the three write changes alter values those readers see; each is listed with its effect.

**Readers, unchanged:** lease status and the overlap rule (`tenants/status.ts`, `fields.ts`), who lives there (`tenants/living.ts`, task page Tenants row), lockbox and contractor access (`tasks/lockbox.ts`, `portal/access-code.ts`), resident links and requests (`residents/links.ts`, `steps.ts`, `service.ts`), reply routing (`email/reply-sender.ts`), the Claude connector's directory (`claude/directory.ts`), search (`search-results.ts`), Missing info and the lease-end reminder (`missing/checks.ts`, `queries.ts`, `lease-notice.ts`), unit renames and deletes (`properties/units-write.ts`), the property page's Tenants section, Earlier at this unit, the move-in and move-out playbooks, and the import script.

**Write changes and what they do to those readers:**

1. **New lease form, Moves in left blank.** Today a blank Moves in saves no move-in, which the app reads as "has lived here all along". After this, it saves the Starts day. Effects, all intended:
   - A lease entered with a future Starts reads Upcoming until that day, not Current. Until then, contractors see the unit as vacant (lockbox shown) and the resident link waits, as for any upcoming lease.
   - The overlap check compares the real start with the household before, instead of treating the new lease as reaching back forever. Fewer false "Another lease covers…" refusals.
   - A unit marked "Vacant since" clears once the new lease's start is on or after that day (`missing/checks.ts`). A lease with no move-in never cleared it.
   - Entering a household that moved in years before its current term: Tenant since reads the term's start until someone fixes it on the lease page.
2. **Moving the first term's start** moves a matching move-in (call 5). Status, lockbox access and the resident link follow the new day, as they would after editing Moved in today.
3. **The rail's rows** change only labels and layout. Every save goes through the same `saveLease` and `saveLeaseTerm` actions as today.

**Existing data:** no backfill. Leases already saved keep their dates, including imported ones with no move-in.

**Code that only names the old labels:** `loading.tsx` (skeleton rows) and a comment in `src/lib/client-weight.test.ts` ("New lease draws Moves in, Starts and Ends"). The device tests don't select by these labels.

## 7. At this unit (added Dec 11)

Connor noticed "Earlier at this unit" listed the households that came after too, and that a decade of tenants would make it long. He picked option A of `lease-dates/04-others-at-unit.svg`:

![At this unit: neighbors in order, this lease marked](lease-dates/04-others-at-unit.svg)

- Titled **At this unit**. Every household the unit has had, this one included, newest first. A blank move-in (an import) sorts oldest, as the stay rules read it.
- **This lease** sits in its place, shaded, labeled "This lease", not a link (`aria-current="page"`).
- Closed, it shows the household right after and right before. **Show all 12** opens the whole run in the same order and moves focus to the first row, as Needs you's "N more" does. With two other households or fewer, all show and there's no button. With none, no section.
- Phone: names on one line, dates under them, as Past tenants reads on the property page; rent drops.
- Code: `src/app/(app)/tenants/[id]/at-unit.tsx` (was `earlier.tsx`); `leasePage` returns `atUnit` in place of `others`.

## 8. Checks

- Unit: `readNewLease` sets `movesIn` from the term; `patchTerm` moves a matching move-in, leaves a different one, refuses an overlap on `startsOn`.
- Device check, light and dark. By hand at 320, 375, 768 and 1280: an upcoming, current, current-with-notice, past and imported lease; the They gave notice flow and its Undo; the New lease form's Dates group.
