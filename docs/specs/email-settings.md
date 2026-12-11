# Settings › Emails

Planned with Connor on Dec 6 to 11, 2026, one question at a time (Q1 to Q26 below). Layout B picked from three mockups on Dec 11. Not built yet: waiting for "build it".

Mockups: [Settings › Emails canvas](https://claude.ai/artifact/9JiVEFcbpcqXsFgMwaYZrU) (A, B and C at laptop size, plus tablet and phone).

## 1. Summary

**Why.** About 30 automated emails go out (job updates, 7 am morning emails, invoices, resident emails, account emails). Their wording, timing and the rules for when each one sends or is skipped live only in code (`src/lib/notifications/content.ts`, `reminder-rules.ts`, `src/lib/tasks/rules.ts`, `src/lib/invoices/email-content.ts`, `src/lib/residents/`). Connor wants to see everything that goes out and why before changing any of it.

**What ships first (phase 1, read-only).** A Settings › Emails tab laid out as an inbox: the list of every automated email on the left, the selected email's pane on the right. Each pane shows who gets it, when and why it sends, when it's skipped, a live preview from a real record, and its last 20 sends and skips. Nothing can be switched off, reworded or retimed yet.

**What comes later (phase 2).** Switches, wording edits and timing controls, as decided in Q2 to Q22, after Connor has used phase 1 and the open questions in section 7 are settled.

**Size.** Phase 1: about 4 to 5 days. Phase 2: about 2 weeks, depending on how section 7 lands.

## 2. Decisions

Phase 1 is what ships now. Phase 2 decisions are recorded so they aren't asked again, but section 7 reopens some of them.

| # | Decision | Phase |
|---|---|---|
| Q1 | Both partners can see (and later edit) it. Every change is logged with who and when | 1, 2 |
| Q2 | A switch turns an email off for everyone, not per property or person. The contractor "Job emails" switch stays as it is | 2 (see 7.3) |
| Q3 | Partner and contractor versions are separate emails, each with its own switch and wording | 1, 2 |
| Q4 | Sign-in links, password resets and contractor invites are always on, wording locked | 1, 2 |
| Q5 | Timing: the morning send hour, the day counts of each morning email, and a send hour per morning email. The 3-minute job update wait stays fixed because Undo depends on it | 2 |
| Q6 | One default morning hour (7 am). Each morning email can override it, with a way back to the default | 2 |
| Q7 | Editable words: subject, heading, opening line. Change lines, checklists, photos and the button stay automatic | 2 |
| Q8 | Fill-ins named by role in hyphen style, e.g. `{contractor-first-name}`, `{tenant-first-name}`, each shown with a real sample. Each email offers only the fill-ins it has. An empty fill-in is tidied, else the email falls back to its original wording | 2 |
| Q9 | Copy rule breaks warn; only an empty subject or heading blocks a save | 2 |
| Q10 | A save goes live right away. Live preview, Send me a test, Reset to original | 2 |
| Q11 | Switching off doesn't drop emails already waiting. Switching on releases no backlog. Timing changes start the next morning | 2 |
| Q12 | Settings › Emails, an inbox: list on the left, pane on the right. No separate page per email | 1 |
| Q13 | "Changed by Pieter, Dec 9" and History on each email, with restore. A "Changed" tag in the list | 2 |
| Q14 | Laptop: split view, first email selected on arrival. Tablet and phone: the list fills the screen and tapping an email slides its pane over it with Back. The URL names the email | 1 |
| Q15 | The list is grouped by who receives it: Contractors, Partners, Residents, Always on | 1 |
| Q16 | Preview uses the latest real record the email applies to, with a "Preview with" picker. Send me a test goes only to the signed-in partner's login email | 1 |
| Q17 | Send hours 5 am to 8 pm on the hour; day counts 1 to 7 | 2 (see 7.7) |
| Q18 | A job still gets at most one morning email a day; the more urgent one wins | 2 |
| Q19 | When the winning morning email is off, the next one in line sends | 2 (see 7.2) |
| Q20 | Job updates are listed by headline type. A change that's switched off is left out of its bundle and the next change leads | 1 (listing), 2 (switch) |
| Q21 | "Some files didn't post" and "Some files didn't send" are always on, wording locked | 1, 2 |
| Q22 | Unedited emails follow future wording changes in code; edited ones keep Connor's words, with a note when the original changes | 2 |
| Q23 | Phase 1 is read-only. Editing moves to phase 2 | 1 |
| Q24 | Each pane shows its last 20 sends and skips, with the skip reason in plain words. Recorded from launch on | 1 |
| Q25 | Descriptions live in one catalog in code, numbers read from the code's own constants, and a test fails when an email kind has no entry | 1 |
| Q26 | A pinned "How emails work" item at the top of the list holds the rules every email shares; panes link to the ones that apply | 1 |
| Layout | B: the rules across the top of the pane, the preview and recent sends side by side under them | 1 |

## 3. Behavior (phase 1)

Nothing about sending changes. The page only reads.

**The catalog** (`src/lib/emails/catalog.ts`, new, pure). One entry per email a person can receive:

- `id` (stable, used in the URL and on outbox rows), `audience` (`contractor`, `partner`, `resident`, `always`), `name` as it appears in the list.
- `when`: the send time shown in the row ("7 am", "Right away").
- `sends`, `onlyWhen`, `skippedWhen`: short plain-language lines for the pane. Numbers come from the code's constants (`REMINDER_HOUR`, `TELL_TENANT_DAYS`, `BUNDLE_QUIET_MS`, `BUNDLE_MAX_MS`, `DUE_SOON_DAYS` and the like), never typed in.
- `rules`: which shared rules in "How emails work" apply.
- `preview`: how to find the latest real record it applies to, and how to render it through the same functions the send path uses (`content.ts`, `render.ts`, `invoices/email-content.ts`, the resident builders). The preview is the real email, not a copy of it.

The first build step lists every email the code can send by reading the send paths (job update words in `content.ts`, `ReminderKind`, the partner emails, invoice emails, resident emails, account emails, reply notices) and turns them into entries. Partner emails are their own list, not a mirror of the contractor list (section 7.4).

**The test** (`catalog.test.ts`). Fails when a job update word, a `ReminderKind`, or any other email kind the send paths produce has no catalog entry, and when an entry names a constant that no longer exists.

**Recent sends** (Q24). A new nullable `emailKind` column on `NotificationOutbox`, set when a row is sent or closed unsent, holding the catalog `id`. Resident and account emails don't go through the outbox; their sends get a small log table (or a `securityEvent`-style event for account emails, which already record `sent`). Rows before launch have no kind and aren't shown. Each pane lists the latest 20 for its kind: when, who (first name), the job, invoice or unit, and Sent or "Skipped: …" with the existing skip reasons turned into plain words ("their job emails are off", "they haven't signed in yet", "they no longer have this job", "daily email limit reached").

**How emails work** (Q26). The pinned item explains, with numbers from the code:

- The bundling wait: 3 quiet minutes, 10 at most, one email per person per job.
- Who can get job emails: a contractor with an active login who has signed in, still has the job, and has "Job emails" on.
- The daily email cap, and that Home shows "Email limit reached today." when it's hit.
- One morning email per job per day, in the order of urgency the code uses.

**Access.** Staff only, like the rest of Settings. Contractors and residents never reach it.

## 4. Layout B

Laptop (1280x800):

- Settings gains an **Emails** route tab after Storage (`TopTabs`, as the other Settings sections).
- **List, about 272px**: "How emails work" pinned at the top, then the four groups with a `text-meta` heading each. A row is the email's name and its send time in `--muted-foreground`. The selected row takes the nav's selected look (`--accent` fill and the 2px `--primary` notch at its left edge). The list scrolls on its own.
- **Pane**: the group name in `text-meta`, the email name as the heading, and one meta line (who gets it, when, sends in the last 30 days). Under it, three columns: When it sends, Only when, Skipped when, then links to the shared rules that apply. Under a rule, the preview (subject and inbox snippet, then the rendered email, with "Preview with" and Send me a test) beside Recent sends.

Tablet (768x1024) and phone (375x667): the list fills the screen; each row shows its send time and a chevron. Tapping slides the pane over the list with "‹ Emails". The pane stacks: the heading, the three rule blocks one under another, the preview, then recent sends. On a phone the "Preview with" button shows only the record, and Send me a test shortens to "Test". Nothing else drops.

## 5. Reuse check

**Reused as is**

- `src/app/(app)/settings/layout.tsx` and its route tabs (`TopTabs`).
- The email renderers and builders the send path uses (`src/lib/email/render.ts` `renderJobEmail` and `renderPlainEmail`, `src/lib/notifications/content.ts`, `src/lib/invoices/email-content.ts`, the resident email builders) for the preview.
- `src/lib/email/send.ts` `sendEmail` for Send me a test.
- `Section`, `Button`, `TextLink`, `Badge` from `components/ui.tsx`; `Select` (`components/select.tsx`) for "Preview with"; the nav's selected-row look (`components/nav.tsx`).
- The skip reasons the outbox already records (`deliveryFor` in `content.ts`).

**Extended**

- `NotificationOutbox` gets `emailKind` (migration, nullable). The send paths in `outbox.ts` set it.
- The rule constants get exported where they aren't yet, so the catalog reads them.

**New**

- `src/lib/emails/catalog.ts` and its test.
- `src/app/(app)/settings/emails/` with the list and pane. No list-and-detail layout exists in the app yet, so this is a new composition from stock parts: Apple's split view pattern ([HIG, split views](https://developer.apple.com/design/human-interface-guidelines/split-views)), collapsing to push navigation on compact widths as Mail does. If it proves general, it moves to `src/components/` with a row in docs/components.md.
- A small send log for resident emails (section 3).

**References looked at.** Notification settings on Mobbin, which are switch lists without wording or rules: [Plain](https://mobbin.com/screens/dfb52143-e618-4921-b8c9-cf7f8ae8f928), [Vanta](https://mobbin.com/screens/a72333eb-ec02-4b30-9e23-bfc794ddfbce), [Wrike](https://mobbin.com/screens/d34a917a-aedb-460f-ad60-c4e589c463a2), [Meetup iOS](https://mobbin.com/screens/9ea56474-24b7-40e9-811b-aa3996dd467c). None show why an email sends, so the pane's rule blocks are composed from `Section`s rather than copied from one.

## 6. Done when

- Every email the code can send has a list entry, and the catalog test passes.
- Each pane's preview renders the real email for a real record, and Send me a test arrives in the signed-in partner's inbox only.
- Recent sends fill in after launch, with skips in plain words.
- `npm run check` passes, and the device check passes in light and dark, with the list and a pane opened by hand at 375 and 320.

## 7. Open for phase 2

Found while reviewing the plan on Dec 11. None affect phase 1.

1. **Emails that do a job.** Switching off "New job" leaves a contractor unaware of a job; switching off "Tell the tenant" drops the reminder to give tenants notice. Confirm before switching those off, or keep them always on.
2. **"New" and Q19/Q20.** With "New" off, the next change in the bundle leads, so a contractor can get "Scheduled" for a job nobody introduced. "New" may need its own rule.
3. **Partner switches are personal.** Switches are for everyone (Q2), but "Partners" is two people. A partner switch may need to be per person.
4. **Partner emails differ from contractor emails.** Partners get emails about contractor actions; the headline types aren't the same set. Phase 1's catalog settles the real list.
5. **One heading per type is too simple for some types.** "Rescheduled" words set, moved and removed differently and quotes the old day; "Due date moved" changes when the date lands before the scheduled day. Needs `{old-day}` and variants, or variants that stay on their original wording. The inbox snippet repeats the heading and would need editing too.
6. **Timing rules with two triggers.** "Tell the tenant" also sends right away when a day is set inside its window (`queueTellTenantNow`), and "Not yet scheduled" fires 2 days after New or the morning before the due date. A day count change has to reach both paths.
7. **5 am to 8 pm is too wide for morning emails.** A "Today" email at 8 pm is useless, and a missed morning hour isn't made up later. Each email may need its own window.
8. **Q11 against the existing switch.** The contractor "Job emails" switch drops waiting emails; the new switches won't. Intended, but worth saying in the UI or matching.
9. **Always-on list.** Check whether the tenant welcome and moving-in emails carry a sign-in or portal link. If so they join the always-on group.
