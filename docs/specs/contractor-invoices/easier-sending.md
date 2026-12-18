# Easier invoice sending for contractors

Status: decided Dec 18, 2026. "Build it" given Dec 18; built Dec 18 in this branch, not yet on main. A real file upload, the emails and a reply on an In review job are proven by tests, not yet in prod.

## Why

Joseph Banning said he sent invoices; none reached the app. He finished three jobs (Dec 3, 7 and 10) and uploaded job photos each time, some of them receipts, but never opened Send invoice. Production logs for every stretch he was signed in show photo uploads only.

He isn't unusual. From the Nov 24 launch to Dec 18:

- Contractors with logins finished 15 jobs. One invoice came in through the app (Kim Lockett, Dec 5).
- 14 came by email: 7 automatic emails from Jake Hoak's billing software, the rest forwarded by Connor.
- No contractor has emailed invoices@ themselves.

The flow works; contractors just don't find it. These are people who aren't tech savvy, mostly on phones.

## Ground rules (Connor, Dec 18)

- Not every contractor sends us invoices, and not every job needs one. Nothing in this spec treats a job without an invoice as late or wrong.
- One invoice can cover several jobs.
- We'd still like every invoice in the app and linked to its jobs, even when it was also sent another way (Jobber, paper, a text). Sending a second copy is fine; the duplicate check (M10) flags it.

## Decisions

| # | Fix | Pick | Drawing |
|---|-----|------|---------|
| E1 | Ask when they finish | **B.** Send for review is unchanged. Its sent screen asks "Send your invoice now?" with Later and Send invoice, plus a quiet "No invoice for this job". Send invoice opens today's sheet. | [20](20-invoice-at-finish.svg) |
| E2 | Send from the Invoices tab | **B.** "Ready to invoice" at the top of Your invoices: their finished jobs with no invoice from them, and "Invoice not for a job? Send one" under the list. **Rows: I** (Connor, Dec 18, after the first drawing put No invoice too close to Send invoice): the job name on its own line, and under it two equal half-width buttons, No invoice (outline, left) and Send invoice (filled, right), 44 pt tall with 23 pt between. From md the two sit beside the job name, right-aligned, at their natural width, 12 pt apart. | [21](21-invoices-tab-send.svg), [29](29-two-buttons.svg) (26 to 28 were the rounds before) |
| E3 | Email as the no-login path | **B** (Connor's pick). The approved email asks "Have an invoice for this job? Send it here, or reply with a photo of it." with a Send invoice button. A reply with a bill files an invoice while the job is In review too, not only Done. A short "Invoice received" email confirms it arrived. | [22](22-email-path.svg) |
| E4 | Point to finished jobs | **A** (Connor's pick). One neutral row at the top of My jobs (Open): "3 finished jobs ready to invoice", opening Ready to invoice. Gone when the list is empty. | [23](23-ready-to-invoice-line.svg) |
| E5 | Send from the email link | **A.** A job link emailed to the contractor's own address (an `EMAIL` job link) can send an invoice without signing in. Crew links (`CREW`) still ask them to sign in. **Changes M16** for `EMAIL` links only. | [24](24-link-send.svg) |
| E6 | Reminders | **Dropped** (Connor, Dec 18): contractors send invoices because they want to get paid, so no reminder email and no staff "jobs with no invoice" line. | [25](25-reminders.svg), not built |

E1 to E5 are Connor's picks, with E2's rows as I and the jobs list as A (drawing 30); E6 is dropped. Nothing is open.

### Shared pieces across the fixes

- **Jobs on this invoice: A** (Connor, Dec 18, [drawing 30](30-multi-job-from-list.svg)). The Send invoice sheet lists every Ready to invoice job of theirs as a checkbox row, newest first, with the job it opened from ticked; past 8 jobs, "Show 4 more" (the count of the rest). "Add another job" under the list finds a job that isn't shown. The primary counts: "Send invoice for 2 jobs". A send links every ticked job, they all leave Ready to invoice, and the sent screen says "Your invoice covers 2 jobs" and lists what's still ready. At 320 the unit on the right of each row drops. This is the same sheet from the sent screen, the job page and the list.
- **No invoice for this job.** One tap, no confirm, with an Undo toast. It takes that job off Ready to invoice and the My jobs row count for that contractor. It doesn't stop them sending one later from the job page.
- **The file tile reads "Photo or file"** so a phone photo of a paper invoice feels allowed. Same accepted types as today.

### Small calls taken as recommendations (reversible)

1. **Ready to invoice** means: a job they're the assignee on, In review or Done, finished in the last 60 days, with no invoice linked whose contractor is them (stage other than Not an invoice), and not marked No invoice by them. Another contractor's invoice on the same job (Idrius's plumbing bill on Joseph's punch list) doesn't count.
2. **"Invoice received"** goes for every contractor-sent invoice (app, email link, reply, and invoices@ when the sender is matched to a contractor). It skips partner forwards; their Paid email still goes as today.
3. **In an email-link session** (E5), the sheet covers that one job only: no Add another job, and the sent screen points to email ("We'll email you when it's paid") rather than Your invoices. M16 otherwise stands: a link session still never sees amounts, files or the Your invoices list beyond the invoice it just sent.
4. **A reply that answers an In review job** files the invoice against that job only, as replies to Done jobs do today. HG Capital adds any other jobs it covers.
5. **Which In review replies count as a bill** (decided in the build, Dec 18): one with a PDF, or with a photo and the words invoice, bill or receipt. Finish photos sent by reply stay photos on the job, as today. It still posts to the job either way, and the partners get the usual To review email for the invoice. A Done job's reply keeps today's rule: any PDF or photo.

## Reuse check

**Reused as is**

- Send invoice sheet and its payoff: `src/app/(portal)/p/jobs/[id]/_components/send-invoice.tsx`.
- Upload path `portal-invoice-upload` (`src/lib/attachments/upload-kinds.ts`, `src/app/api/blob/[kind]`).
- Duplicate check M10 (`src/lib/invoices/core.ts`).
- Job emails and their reply address (`src/lib/notifications/content.ts`, `src/lib/email/replies.ts`).
- Notification outbox and its every-minute cron (`src/lib/notifications/outbox.ts`, `/api/cron/notifications`).
- Undo toast pattern from job posts (`src/lib/portal/job-view.ts` `undoWindowOpen`).
- `EmptyState`, `ActionBar`, `Sheet`, `Button`, `LinkButton`, list rows from `src/app/(portal)/p/_components/invoice-list.tsx`.

**Extended**

- `Payoff` in `job-actions.tsx`: an optional invoice ask card under the Send for review thank-you (E1).
- Send invoice sheet: "Jobs on this invoice" listing every ready job, a counting primary, and Add another job; "Photo or file" tile label; one-job mode for email-link sessions (E1, E2, E5).
- `sendInvoiceAction` / `invoices.sendPortalInvoice` / `core.createPortalInvoice`: take a list of job ids instead of one, each access-checked as today (`sendRefusal`).
- `requirePortalPrincipal` callers for sending: allow `onlyTaskId && !shared` (an `EMAIL` link) for that one job (E5). `src/lib/portal/session.ts` already tells `CREW` from `EMAIL`.
- `replyMakesInvoice` in `src/lib/invoices/inbound.ts`: In review or Done, not only Done (E3).
- Approved job email copy and button in `src/lib/notifications/content.ts` (E3).
- Your invoices page `src/app/(portal)/p/invoices/page.tsx`: Ready to invoice section; the address line moves under Sent (E2).
- My jobs page `src/app/(portal)/p/(jobs)/page.tsx`: the ready-to-invoice row (E4).
- `src/lib/invoices/notify.ts`: "Invoice received" email beside the Paid email (E3).

**New**

- `InvoiceSkip` table: `(taskId, contactId)` unique, `createdAt`. Row-level security on, as every new table (README, Rules of the road). Deleted with its job or contact.
- A `readyToInvoice(contactId)` query shared by E2 and E4 (`src/lib/invoices/ready.ts`).
- One email body: "Invoice received".

References: [Expensify, creating an expense from a photo](https://mobbin.com/flows/49a113d4-5959-4b6e-ae99-a4a0a0e917c3) (photo first); [Brex, adding a receipt](https://mobbin.com/flows/47ce9154-2898-4635-ac62-4fbfd306f65c) (a list of items still wanting a receipt, each with its own add); [Fiverr, delivering an order](https://mobbin.com/flows/02a7dbff-7772-4cf7-8442-de935aae3049) (the finish step carries the file); [Airtasker, releasing payment](https://mobbin.com/flows/5fa506cb-6266-4f20-8ca4-3eae48c9c825) (the money step follows the job's end).

## Copy

| Where | Words |
|---|---|
| Sent screen after an invoice | Your invoice covers 2 jobs. / Still ready to invoice |
| Sent screen card | Send your invoice now? / A photo of it is fine. / Later / Send invoice |
| Under the card | No invoice for this job |
| Send invoice sheet | Photo or file / Jobs on this invoice / Show 4 more / Add another job / Send invoice for 2 jobs |
| Your invoices | Ready to invoice / No invoice / Send invoice / Invoice not for a job? Send one / Sent |
| My jobs row | 3 finished jobs ready to invoice (1 finished job ready to invoice) |
| No invoice toast | Marked no invoice for Upper unit punch list. / Undo |
| Approved email | Have an invoice for this job? Send it here, or reply with a photo of it. / Send invoice |
| Invoice received email | Invoice received / Thanks, Joseph. We got your invoice for Upper unit punch list. / We'll email you when it's paid. / Your invoices |

Names and counts come from the record.

## Out of scope

- Texts. The app sends no SMS; crews stay on their job links.
- Reading amounts or invoice numbers out of a photo.
- A contractor linking an invoice they emailed to jobs themselves; staff link it, as today.
- Reminders of any kind, to contractors or staff (E6, dropped).

## Proof before calling it done

- Unit and database tests for `readyToInvoice`, multi-job sends, the `EMAIL`-link send and its `CREW` refusal, `InvoiceSkip` and the reply rule.
- Device check in light and dark, plus the sent screen, the sheet with three ready jobs and with nine, and Ready to invoice opened by hand at 320 and 375.
- In production with the test contractor account: a send from the sent screen, from Ready to invoice, from an email link, and a reply with a photo on an In review job.

## Size

Under a day of build: one migration, about eight files changed, one new email body, no cron. Landed as one change after `npm run check` and the device check.
