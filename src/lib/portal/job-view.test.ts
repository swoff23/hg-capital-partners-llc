import test from "node:test";
import assert from "node:assert/strict";
import type { TaskStatus } from "@prisma/client";
import { uploadNotice } from "@/lib/attachments/media";
import { clientIdToReuse } from "@/lib/composer-draft";
import { STATUS_ORDER } from "@/lib/task-scope";
import { statusEventVisibility } from "@/lib/tasks/rules";
import {
  coversLine,
  invoiceSendLabel,
  readyRowLabel,
  jobSteps,
  storyLine,
  type StoryRow,
  MAX_FILES_PER_POST,
  MAX_FILES_REASON,
  PORTAL_STATUS_UPDATES,
  TOO_MANY_FILES,
  postRoom,
  addMorePhotosLine,
  addedText,
  addedToJobText,
  addressLine,
  gettingInWords,
  backOnTray,
  dayLabel,
  finishCountLabel,
  finishPhotoCount,
  finishPhotosNeeded,
  finishSlots,
  finishable,
  finishingLabel,
  firstName,
  groupByDate,
  groupByProperty,
  groupJobs,
  joinNames,
  lateUploadsEndsIn,
  lateUploadsOpen,
  lostAfter,
  markDoneButton,
  nextStep,
  parseJobsGroup,
  parseJobsTab,
  portalActorLabel,
  postedText,
  rowUploadLine,
  sendOutcome,
  settleLost,
  statusUpdateText,
  stillUploading,
  dateParts,
  stripCounts,
  unconfirmedIds,
  updateTimeLabel,
  type JobCard,
  payoffLine,
  mayOfferSendInvoice,
  sendInvoiceButton,
} from "./job-view";

const TODAY = "2026-10-22"; // a Thursday

const job = (id: string, over: Partial<JobCard> = {}): JobCard => ({
  id,
  title: id,
  status: "OPEN",
  address: null,
  unitLabel: null,
  due: null,
  scheduled: null,
  finishedOn: null,
  newCount: 0,
  ...over,
});

test("day labels: today, tomorrow, yesterday, then the weekday and date", () => {
  assert.equal(dayLabel("2026-10-22", TODAY), "Today");
  assert.equal(dayLabel("2026-10-23", TODAY), "Tomorrow");
  assert.equal(dayLabel("2026-10-21", TODAY), "Yesterday");
  assert.equal(dayLabel("2026-10-29", TODAY), "Thu, Oct 29");
  assert.equal(dayLabel("2027-01-05", TODAY), "Tue, Jan 5, 2027");
});

test("a job's date reads as a label and a day: Due date, or Scheduled with no short label", () => {
  assert.deepEqual(dateParts("2026-10-22", "due", TODAY), { label: "Due date", short: "Due", day: "Today" });
  assert.deepEqual(dateParts("2026-10-29", "scheduled", TODAY), { label: "Scheduled", short: "", day: "Thu, Oct 29" });
});

test("By date: soonest first for open jobs, no date last, one group per day", () => {
  const groups = groupByDate(
    [job("b", { due: "2026-10-29" }), job("none"), job("a", { due: "2026-10-22" }), job("c", { due: "2026-10-29" })],
    TODAY,
  );
  assert.deepEqual(
    groups.map((g) => [g.label, g.jobs.map((j) => j.id)]),
    [
      ["Today", ["a"]],
      ["Thu, Oct 29", ["b", "c"]],
      ["No due date", ["none"]],
    ],
  );
});

test("Done, By date: grouped by the day each job was finished, most recent first, not by its old Target", () => {
  const groups = groupJobs(
    [
      job("early", { due: "2026-10-30", finishedOn: "2026-10-20" }),
      job("late", { due: "2026-10-05", finishedOn: "2026-10-22" }),
      job("undated", { finishedOn: "2026-10-21" }),
    ],
    { tab: "done", group: "date", today: TODAY },
  );
  assert.deepEqual(
    groups.map((g) => [g.label, g.jobs.map((j) => j.id)]),
    [
      ["Today", ["late"]],
      ["Yesterday", ["undated"]],
      ["Tue, Oct 20", ["early"]],
    ],
  );
});

test("Open uses the Target, soonest first, whichever switch is on", () => {
  const jobs = [job("later", { due: "2026-10-29", address: "23 Sherwood St" }), job("sooner", { due: "2026-10-23", address: "23 Sherwood St" })];
  assert.deepEqual(
    groupJobs(jobs, { tab: "open", group: "date", today: TODAY }).map((g) => g.label),
    ["Tomorrow", "Thu, Oct 29"],
  );
  assert.deepEqual(
    groupJobs(jobs, { tab: "open", group: "property", today: TODAY }).map((g) => [g.label, g.jobs.map((j) => j.id)]),
    [["23 Sherwood St", ["sooner", "later"]]],
  );
});

test("Done, By property: most recently finished first inside each address", () => {
  const groups = groupJobs(
    [
      job("a", { address: "23 Sherwood St", finishedOn: "2026-10-20" }),
      job("b", { address: "23 Sherwood St", finishedOn: "2026-10-22" }),
    ],
    { tab: "done", group: "property", today: TODAY },
  );
  assert.deepEqual(groups[0].jobs.map((j) => j.id), ["b", "a"]);
});

test("By property: addresses in street-number order, no property last, soonest Target inside", () => {
  const groups = groupByProperty([
    job("x", { address: "767 Prospect Ave", due: "2026-11-02" }),
    job("loose"),
    job("y", { address: "23 Sherwood St" }),
    job("z", { address: "767 Prospect Ave", due: "2026-10-25" }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.jobs.map((j) => j.id)]),
    [
      ["23 Sherwood St", ["y"]],
      ["767 Prospect Ave", ["z", "x"]],
      ["No property", ["loose"]],
    ],
  );
});

test("address line joins the street and the unit", () => {
  assert.equal(addressLine("23 Sherwood St, Buffalo, NY 14213", "Upper", { short: true }), "23 Sherwood St · Upper");
  assert.equal(addressLine("23 Sherwood St, Buffalo, NY 14213", null), "23 Sherwood St, Buffalo, NY 14213");
  assert.equal(addressLine(null, "Unit 2"), "Unit 2");
  assert.equal(addressLine(null, null), "");
});

test("the portal's status updates are exactly the ones core shares with a contractor", () => {
  const shared = STATUS_ORDER.filter((s) => statusEventVisibility(s, true) === "SHARED");
  assert.deepEqual([...shared].sort(), [...PORTAL_STATUS_UPDATES].sort());
});

test("status updates read as a short phrase", () => {
  assert.equal(statusUpdateText("OPEN", "IN_PROGRESS"), "started the job");
  assert.equal(statusUpdateText("REVIEW", "IN_PROGRESS"), "sent it back");
  assert.equal(statusUpdateText("IN_PROGRESS", "REVIEW"), "sent it for review");
  assert.equal(statusUpdateText("REVIEW", "DONE"), "approved it");
  assert.equal(statusUpdateText("OPEN", "DONE"), "closed the job");
  assert.equal(statusUpdateText("OPEN", "SCHEDULED"), "scheduled the job");
  assert.equal(statusUpdateText(null, null), "updated the job");
  // Only the contractor starts the job; a partner moving it there changed its status.
  assert.equal(statusUpdateText("SCHEDULED", "IN_PROGRESS", { contractor: false }), "moved it to In progress");
  assert.equal(statusUpdateText("SCHEDULED", "IN_PROGRESS", { contractor: true }), "started the job");
  assert.equal(statusUpdateText("REVIEW", "IN_PROGRESS", { contractor: false }), "sent it back");
  // Only the contractor marks it done; a partner moving it to Review changed its status, as the email says.
  assert.equal(statusUpdateText("IN_PROGRESS", "REVIEW", { contractor: false }), "moved it to Review");
  assert.equal(statusUpdateText("IN_PROGRESS", "REVIEW", { contractor: true }), "sent it for review");
});

test("file posts say what was added", () => {
  assert.equal(addedText(["IMAGE"]), "added a photo");
  assert.equal(addedText(["VIDEO", "VIDEO"]), "added 2 videos");
  assert.equal(addedText(["IMAGE", "VIDEO"]), "added 2 files");
  assert.equal(addedText(["FILE"]), "added a file");
});

test("names", () => {
  assert.equal(firstName("Connor Swofford"), "Connor");
  assert.equal(firstName("  Zack (Outlaw Carpentry) "), "Zack");
  // The greeting, the Mark done payoff and the first-password page use the name he goes by.
  assert.equal(firstName("Jacob (Jake) hoak"), "Jake");
  assert.equal(firstName("Zack(Outlaw Carpentry)"), "Zack");
  assert.equal(firstName("(Asana sync)"), "(Asana sync)");
  assert.equal(joinNames(["Connor"]), "Connor");
  assert.equal(joinNames(["Connor", "Pieter"]), "Connor and Pieter");
  assert.equal(joinNames(["A", "B", "C"]), "A, B and C");
  assert.equal(joinNames([]), "");
});

test("who an update or photo is from, as the contractor sees it", () => {
  const me = "contact-me";
  // Their own: "You", whatever the stored label says.
  assert.equal(portalActorLabel(me, { userId: null, contactId: me, label: "Zack (Outlaw Carpentry)" }), "You");
  // Staff: first name, from the stored label or the email's local part.
  assert.equal(portalActorLabel(me, { userId: "u1", contactId: null, label: "Connor Swofford" }), "Connor");
  assert.equal(portalActorLabel(me, { userId: "u1", contactId: null, label: "pieter" }), "pieter");
  // The system and unmatched imports keep their label as written.
  assert.equal(portalActorLabel(me, { userId: null, contactId: null, label: "Property reminder" }), "Property reminder");
  assert.equal(portalActorLabel(me, { userId: null, contactId: null, label: "Asana user" }), "Asana user");
  // Another contractor, which only imported history reaches (D17): first name only.
  assert.equal(portalActorLabel(me, { userId: null, contactId: "contact-other", label: "Jacob Miller" }), "Jacob");
  // No name at all, such as a deleted uploader.
  assert.equal(portalActorLabel(me, { userId: null, contactId: null, label: null }), null);
  assert.equal(portalActorLabel(me, { userId: null, contactId: null, label: "  " }), null);
});

test("update times are short and use Buffalo days", () => {
  const now = new Date("2026-10-22T18:00:00Z"); // 2pm Eastern
  assert.equal(updateTimeLabel(new Date("2026-10-22T17:59:40Z"), now), "just now");
  assert.equal(updateTimeLabel(new Date("2026-10-22T17:15:00Z"), now), "45m");
  assert.equal(updateTimeLabel(new Date("2026-10-22T14:00:00Z"), now), "4h");
  // 11pm Eastern the day before is 3am UTC today: still "yesterday" in Buffalo.
  assert.equal(updateTimeLabel(new Date("2026-10-22T03:00:00Z"), now), "yesterday");
  assert.equal(updateTimeLabel(new Date("2026-10-19T15:00:00Z"), now), "Mon");
  assert.equal(updateTimeLabel(new Date("2026-10-03T15:00:00Z"), now), "Oct 3");
  assert.equal(updateTimeLabel(new Date("2025-10-03T15:00:00Z"), now), "Oct 3, 2025");
});

test("the bottom bar's next step follows the contractor's two buttons", () => {
  const steps = Object.fromEntries(STATUS_ORDER.map((s: TaskStatus) => [s, nextStep(s)]));
  assert.deepEqual(steps, {
    OPEN: "start",
    SCHEDULED: "start",
    IN_PROGRESS: "done",
    WAITING: "start",
    REVIEW: "review",
    DONE: null,
    CANCELED: null,
  });
});

test("parsing the tab and the remembered grouping", () => {
  assert.equal(parseJobsTab("done"), "done");
  assert.equal(parseJobsTab(["done"]), "open");
  assert.equal(parseJobsTab(undefined), "open");
  assert.equal(parseJobsGroup("property"), "property");
  assert.equal(parseJobsGroup("nonsense"), "date");
});

test("finishing label counts uploads", () => {
  assert.equal(finishingLabel(1), "Finishing 1 upload…");
  assert.equal(finishingLabel(3), "Finishing 3 uploads…");
});

test("the Mark done sheet leaves out photos a written update whose answer was lost may have posted, until a Send of it answers", () => {
  const tray = [{ id: "A" }, { id: "B" }, { id: "C" }];
  // "Tiles set" with A and B: no answer came back, so it may have posted, and the server never counts its photos.
  let lost = lostAfter([], { clientId: "s1", ids: ["A", "B"] }, "lost");
  assert.deepEqual(finishable(tray, unconfirmedIds(lost)), [{ id: "C" }], "only C counts toward the playbook's photos");
  const required = 2;
  assert.equal(markDoneButton({ pending: 0, waiting: 0, failed: 0, sending: false, uploaded: finishable(tray, unconfirmedIds(lost)).length, required }).enabled, false);
  // A refusal wrote nothing, but the lost send before it still may have posted them.
  lost = lostAfter(lost, { clientId: "s1", ids: ["A", "B"] }, "refused");
  assert.deepEqual(unconfirmedIds(lost), ["A", "B"]);
  // Send again answered that it went: A and B left the tray with it, and nothing stays held back.
  lost = lostAfter(lost, { clientId: "s1", ids: ["A", "B", "C"] }, "posted");
  assert.deepEqual(unconfirmedIds(lost), []);
  assert.deepEqual(lost, []);
  assert.deepEqual(finishable(tray, unconfirmedIds(lost)), tray);
  // A lost send twice over holds each photo back once, under the one id.
  assert.deepEqual(lostAfter([{ clientId: "s1", ids: ["A"] }], { clientId: "s1", ids: ["A", "B"] }, "lost"), [{ clientId: "s1", ids: ["A", "B"] }]);
  // A send that answered it didn't go never holds anything back.
  assert.deepEqual(lostAfter([], { clientId: "s2", ids: ["A"] }, "refused"), []);
});

test("a Send made with no connection never left the phone, so its photos stay for the Mark done; one made with a signal that failed may have posted", () => {
  const tray = [{ id: "G" }, { id: "H" }];
  // The server's answer is what it is, offline or not.
  assert.equal(sendOutcome({ ok: true }, false), "posted");
  assert.equal(sendOutcome({ ok: false }, false), "refused");
  // No answer. Offline when it was sent: nothing was written (the contractor takes two finish photos, goes offline, Sends).
  assert.equal(sendOutcome(null, true), "refused");
  const offline = lostAfter([], { clientId: "s1", ids: ["G", "H"] }, sendOutcome(null, true));
  assert.deepEqual(finishable(tray, unconfirmedIds(offline)), tray, "both photos still count and Mark done is on for them");
  assert.equal(markDoneButton({ pending: 0, waiting: 0, failed: 0, sending: false, uploaded: finishable(tray, unconfirmedIds(offline)).length, required: 2 }).enabled, true);
  // No answer from a send made with a signal: it may have reached the server, so they wait.
  assert.equal(sendOutcome(null, false), "lost");
  const dropped = lostAfter([], { clientId: "s2", ids: ["G", "H"] }, sendOutcome(null, false));
  assert.deepEqual(finishable(tray, unconfirmedIds(dropped)), []);
});

test("once the signal is back, the page's own updates settle a lost send: one it holds posted, one it doesn't never did", () => {
  const tray = [{ id: "A" }, { id: "B" }, { id: "C" }];
  const lost = [
    { clientId: "committed", ids: ["A"] },
    { clientId: "never-reached", ids: ["B"] },
  ];
  // The page now lists the first (a reload applies the same rule to a pending message, resolvePending).
  const settled = settleLost(lost, ["x1", "committed"]);
  assert.deepEqual(settled, [{ clientId: "committed", ids: ["A"] }]);
  assert.deepEqual(finishable(tray, unconfirmedIds(settled)), [{ id: "B" }, { id: "C" }], "B is unposted again and counts; A stays out");
  assert.deepEqual(settleLost(lost, []), [], "neither committed");
  assert.deepEqual(settleLost([], ["committed"]), []);
});

test("a failed send's files go back in front of the ones that landed since, so a Send again has every one it went with", () => {
  const file = (id: string) => ({ id });
  const sent = Array.from({ length: 30 }, (_, i) => file(`s${i}`));
  // 25 photos landed on the tray while the send was away: 30 and 25 are more than one post takes.
  const landed = Array.from({ length: 25 }, (_, i) => file(`n${i}`));
  const { front, kept } = backOnTray(sent, landed);
  const tray = [...front, ...landed.filter((l) => !kept.some((k) => k.id === l.id))];
  assert.equal(tray.length, MAX_FILES_PER_POST);
  assert.deepEqual(tray.slice(0, 30), sent, "the first send's files lead");
  assert.deepEqual(kept.map((k) => k.id), ["n20", "n21", "n22", "n23", "n24"], "the newest files wait in the tab, not the first send's");
  // The id is reused: the pending send's files are all among the next send's.
  const draft = {
    text: "All done here",
    visibility: "SHARED" as const,
    pending: { clientId: "first", text: "All done here", visibility: "SHARED" as const, files: sent.map((s) => ({ id: s.id, filename: "" })), at: "2026-11-03T12:00:00.000Z", held: true as const },
  };
  assert.equal(clientIdToReuse(draft, { body: "All done here", visibility: "SHARED", attachmentIds: tray.map((t) => t.id) }), "first");
  // Room for all: nothing is kept, and one already on the tray isn't doubled.
  assert.deepEqual(backOnTray([file("a"), file("b")], [file("b"), file("c")]), { front: [file("a")], kept: [] });
});

test("Mark done has no Skip: an optional job reads Mark done and is on, with or without photos", () => {
  const idle = { pending: 0, waiting: 0, failed: 0, sending: false, uploaded: 0, required: 0 };
  assert.deepEqual(markDoneButton(idle), { label: "Send for review", enabled: true, busy: false, reason: null, line: null });
  assert.equal(markDoneButton({ ...idle, uploaded: 3 }).label, "Send for review");
  assert.equal(markDoneButton({ ...idle, uploaded: 3 }).enabled, true);
});

test("Mark done waits for uploads and stays off while a photo failed (decision 13)", () => {
  const idle = { pending: 0, waiting: 0, failed: 0, sending: false, uploaded: 0, required: 0 };
  // It keeps its label (forms 2.7) and a line says why it waits.
  assert.deepEqual(markDoneButton({ ...idle, pending: 2 }), {
    label: "Send for review",
    enabled: false,
    busy: false,
    reason: "uploading",
    line: "Finishing 2 uploads…",
  });
  // Sending is the button's own pending state, not another label.
  assert.deepEqual(markDoneButton({ ...idle, sending: true }), { label: "Send for review", enabled: false, busy: true, reason: null, line: null });
  // A failed photo waits for a Retry or a Remove; the red line with Retry is the uploader's.
  assert.deepEqual(markDoneButton({ ...idle, failed: 2 }), { label: "Send for review", enabled: false, busy: false, reason: "failed", line: null });
  // A retry puts the tile back in flight: the button counts it again.
  assert.deepEqual(markDoneButton({ ...idle, failed: 1, pending: 1 }), {
    label: "Send for review",
    enabled: false,
    busy: false,
    reason: "uploading",
    line: "Finishing 1 upload…",
  });
});

test("Mark done stays off while a photo waits for a signal, and its line is the uploader's", () => {
  const idle = { pending: 0, waiting: 0, failed: 0, sending: false, uploaded: 0, required: 0 };
  // A photo held for a signal isn't on the job yet: marking done now would leave it out of the finish set.
  assert.deepEqual(markDoneButton({ ...idle, waiting: 2 }), { label: "Send for review", enabled: false, busy: false, reason: "waiting", line: null });
  // Going up leads, then failed, then waiting, then the count.
  assert.equal(markDoneButton({ ...idle, waiting: 1, pending: 1 }).reason, "uploading");
  assert.equal(markDoneButton({ ...idle, waiting: 1, failed: 1 }).reason, "failed");
  assert.equal(markDoneButton({ ...idle, waiting: 1, required: 2 }).reason, "waiting");
  // The signal comes back and they land: the count decides again.
  assert.equal(markDoneButton({ ...idle, required: 2 }).reason, "short");
});

test("Mark done with a required count waits for that many uploaded photos, and says how many more", () => {
  const ask2 = { pending: 0, waiting: 0, failed: 0, sending: false, uploaded: 0, required: 2 };
  assert.deepEqual(markDoneButton(ask2), { label: "Send for review", enabled: false, busy: false, reason: "short", line: "Add 2 more photos" });
  assert.equal(markDoneButton({ ...ask2, uploaded: 1 }).line, "Add 1 more photo");
  assert.deepEqual(markDoneButton({ ...ask2, uploaded: 2 }), { label: "Send for review", enabled: true, busy: false, reason: null, line: null });
  assert.equal(markDoneButton({ ...ask2, uploaded: 5 }).enabled, true, "more than asked is fine");
  // Only uploaded photos count: one still going up, or one that failed, keeps it off for its own reason.
  assert.equal(markDoneButton({ ...ask2, uploaded: 1, pending: 1 }).reason, "uploading");
  assert.equal(markDoneButton({ ...ask2, uploaded: 1, failed: 1 }).reason, "failed");
  // Once nothing is in flight and the failed one is gone, the count decides again.
  assert.equal(markDoneButton({ ...ask2, uploaded: 1 }).reason, "short");
});

test("the count a playbook asks for: null, 0 and nonsense are optional, and a typo can't draw 200 slots", () => {
  assert.equal(finishPhotosNeeded(null), 0);
  assert.equal(finishPhotosNeeded(undefined), 0);
  assert.equal(finishPhotosNeeded(0), 0);
  assert.equal(finishPhotosNeeded(-3), 0);
  assert.equal(finishPhotosNeeded(Number.NaN), 0);
  assert.equal(finishPhotosNeeded(2), 2);
  assert.equal(finishPhotosNeeded(2.9), 2);
  assert.equal(finishPhotosNeeded(200), 12);
});

test("Mark done counts photos and videos toward the playbook's count, never a document or a link", () => {
  // The chunk 6 review's database run: a PDF counted as a finish photo.
  assert.equal(finishPhotoCount(["IMAGE", "FILE"]), 1);
  assert.equal(finishPhotoCount(["IMAGE", "VIDEO"]), 2, "the sheet counts every upload, and the job page uploads photos and videos");
  assert.equal(finishPhotoCount(["FILE", "LINK"]), 0);
  assert.equal(finishPhotoCount([]), 0);
  // So a playbook asking for 2 is short with one photo and a PDF.
  assert.ok(finishPhotoCount(["IMAGE", "FILE"]) < finishPhotosNeeded(2));
});

test("proof slots: the count asked for, or one on an optional job, and the 1 of 2 beside the heading", () => {
  assert.equal(finishSlots(0), 1);
  assert.equal(finishSlots(1), 1);
  assert.equal(finishSlots(3), 3);
  assert.equal(finishCountLabel(2, 0), "0 of 2");
  assert.equal(finishCountLabel(2, 1), "1 of 2");
  assert.equal(finishCountLabel(2, 4), "2 of 2", "never past the count");
  assert.equal(addMorePhotosLine(1), "Add 1 more photo");
  assert.equal(addMorePhotosLine(3), "Add 3 more photos");
});

test("a batch toast says what posted", () => {
  assert.equal(postedText(["image", "image", "image"]), "3 photos posted");
  assert.equal(postedText(["image"]), "1 photo posted");
  assert.equal(postedText(["video", "video"]), "2 videos posted");
  assert.equal(postedText(["image", "video"]), "2 files posted");
  assert.equal(postedText([null, null]), "2 files posted", "a kind the page couldn't read is a file");
});

test("files that land on an approved job say they were added to the job, with no 'posted'", () => {
  assert.equal(addedToJobText(["image", "image", "image"]), "3 photos added to the job");
  assert.equal(addedToJobText(["image"]), "1 photo added to the job");
  assert.equal(addedToJobText(["video", "video"]), "2 videos added to the job");
  assert.equal(addedToJobText(["image", "video"]), "2 files added to the job");
  assert.equal(addedToJobText([null]), "1 file added to the job");
});

test("Add photo/video stays on for the server's hour after Mark done, then hides (question 4)", () => {
  const markedAt = new Date("2026-10-22T15:00:00Z");
  assert.equal(lateUploadsOpen(markedAt, new Date("2026-10-22T15:00:01Z")), true);
  assert.equal(lateUploadsOpen(markedAt, new Date("2026-10-22T16:00:00Z")), true, "the hour is inclusive, as acceptsContractorUpload has it");
  assert.equal(lateUploadsOpen(markedAt, new Date("2026-10-22T16:00:01Z")), false);
  assert.equal(lateUploadsOpen(markedAt.toISOString(), new Date("2026-10-22T17:30:00Z")), false, "an ISO string from the server page reads the same");
  // No time to go by: it stays, as before.
  assert.equal(lateUploadsOpen(null, new Date("2026-10-22T20:00:00Z")), true);
  assert.equal(lateUploadsOpen(undefined, new Date("2026-10-22T20:00:00Z")), true);
  assert.equal(lateUploadsOpen("not a date", new Date("2026-10-22T20:00:00Z")), true);
});

test("the hour has an end to set a timer for", () => {
  const markedAt = "2026-10-22T15:00:00Z";
  assert.equal(lateUploadsEndsIn(markedAt, new Date("2026-10-22T15:20:00Z")), 40 * 60_000);
  assert.equal(lateUploadsEndsIn(markedAt, new Date("2026-10-22T18:00:00Z")), 0);
  assert.equal(lateUploadsEndsIn(null, new Date("2026-10-22T15:20:00Z")), null);
});

test("a My jobs row says what its uploads are doing (uploads 2.1)", () => {
  const none = { pending: 0, waiting: 0, failed: 0, pendingKinds: [] as const };
  assert.equal(rowUploadLine(none), null);
  assert.deepEqual(rowUploadLine({ ...none, pending: 3, pendingKinds: ["image", "image", "image"] }), { text: "Uploading 3 photos", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, pending: 1, pendingKinds: ["video"] }), { text: "Uploading 1 video", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, pending: 2, pendingKinds: ["image", "video"] }), { text: "Uploading 2 photos", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, failed: 2 }), { text: "2 photos didn't upload", tone: "danger" });
  assert.deepEqual(rowUploadLine({ ...none, failed: 1 }), { text: "1 photo didn't upload", tone: "danger" });
  // Every red photo one the job refused for good: "not added", in danger. Any one a Retry could change keeps today's line.
  assert.deepEqual(rowUploadLine({ ...none, failed: 1, refused: 1 }), { text: "1 photo not added", tone: "danger" });
  assert.deepEqual(rowUploadLine({ ...none, failed: 2, refused: 2 }), { text: "2 photos not added", tone: "danger" });
  assert.deepEqual(rowUploadLine({ ...none, failed: 3, refused: 2 }), { text: "3 photos didn't upload", tone: "danger" });
  assert.deepEqual(rowUploadLine({ ...none, failed: 2, refused: 0 }), { text: "2 photos didn't upload", tone: "danger" });
  // The one that needs the contractor leads.
  assert.equal(rowUploadLine({ pending: 2, waiting: 0, failed: 1, pendingKinds: ["image", "image"] })?.tone, "danger");
  // Files held for a signal say so, after the ones going up.
  assert.deepEqual(rowUploadLine({ ...none, waiting: 3, pendingKinds: ["image", "image", "image"] }), { text: "3 photos waiting", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, waiting: 1, pendingKinds: ["video"] }), { text: "1 video waiting", tone: "info" });
  assert.equal(rowUploadLine({ ...none, pending: 1, waiting: 2, pendingKinds: ["image", "image", "image"] })?.text, "Uploading 1 photo");
  // The reason is the job page's bar to say; the row is short enough to keep the date (uploads call 2).
  for (const text of ["3 photos waiting", "3 photos paused", "1 photo waiting", "1 photo paused"]) assert.ok(text.length <= 16, text);
  // Held for the upload code, not a signal: not "No signal" (the files wait on the page, not the connection).
  assert.deepEqual(rowUploadLine({ ...none, waiting: 3, paused: 3, pendingKinds: ["image", "image", "image"] }), { text: "3 photos paused", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, waiting: 1, paused: 1, pendingKinds: ["video"] }), { text: "1 video paused", tone: "info" });
  assert.equal(rowUploadLine({ ...none, waiting: 2, paused: 0, pendingKinds: ["image", "image"] })?.text, "2 photos waiting");
  assert.equal(rowUploadLine({ ...none, failed: 1, waiting: 2, paused: 2, pendingKinds: ["image", "image"] })?.tone, "danger", "a failure still leads");
});

test("a My jobs row whose photos are up and only wait for the job to open says to open it, not Uploading", () => {
  const none = { pending: 0, waiting: 0, failed: 0, awaitingPage: 0, pendingKinds: [] as const };
  // Signed back in on My jobs: both photos' bytes are up, and only the job page records and posts them.
  assert.deepEqual(rowUploadLine({ ...none, pending: 2, awaitingPage: 2, pendingKinds: ["image", "image"] }), { text: "Open to send 2 photos", tone: "info" });
  assert.deepEqual(rowUploadLine({ ...none, pending: 1, awaitingPage: 1, pendingKinds: ["image"] }), { text: "Open to send 1 photo", tone: "info" });
  // One still going up leads, counted alone.
  assert.deepEqual(rowUploadLine({ ...none, pending: 3, awaitingPage: 2, pendingKinds: ["image", "image", "image"] }), { text: "Uploading 1 photo", tone: "info" });
  assert.equal(rowUploadLine({ ...none, pending: 2, awaitingPage: 2, failed: 1, pendingKinds: ["image", "image"] })?.tone, "danger");
});

test("one post takes 50 files, and the job page's room is what's left of that", () => {
  assert.equal(MAX_FILES_PER_POST, 50);
  assert.equal(postRoom(0), 50);
  assert.equal(postRoom(12), 38);
  assert.equal(postRoom(50), 0);
  assert.equal(postRoom(64), 0);
  assert.equal(MAX_FILES_REASON, "only 50 at a time");
  assert.equal(uploadNotice([1, 2, 3, 4, 5].map((n) => ({ name: `p${n}.jpg`, kind: "image" as const, reason: MAX_FILES_REASON }))), "5 photos didn't upload: only 50 at a time");
  // Photos and videos alike, so it names neither.
  assert.equal(TOO_MANY_FILES, "Send up to 50 at a time.");
  assert.ok(!/[—]/.test(MAX_FILES_REASON + TOO_MANY_FILES));
});

test("the payoff strip shows four thumbs and a count for the rest", () => {
  assert.deepEqual(stripCounts(0), { shown: 0, more: 0 });
  assert.deepEqual(stripCounts(3), { shown: 3, more: 0 });
  assert.deepEqual(stripCounts(4), { shown: 4, more: 0 });
  assert.deepEqual(stripCounts(6), { shown: 4, more: 2 });
  assert.deepEqual(stripCounts(6, 3), { shown: 3, more: 3 }, "inside a comment card at 320 it shows three");
});

test("the leave sheet names what's still uploading (decision 24)", () => {
  assert.equal(stillUploading(["image", "image"]), "2 photos are still uploading");
  assert.equal(stillUploading(["image"]), "1 photo is still uploading");
  assert.equal(stillUploading(["video", "video", "video"]), "3 videos are still uploading");
  assert.equal(stillUploading(["image", "video"]), "2 files are still uploading");
  assert.equal(stillUploading(["file"]), "1 file is still uploading");
});

// The payoff's line is one sentence, who it went to and that it's for review (Connor, Nov 22).
test("the Send for review payoff says who it went to, for review", () => {
  assert.equal(payoffLine("Connor and Pieter"), "Sent to Connor and Pieter for review.");
  assert.equal(payoffLine("HG Capital"), "Sent to HG Capital for review.");
});

test("jobSteps: each step names what's next and turns past tense once done (Connor, Nov 22)", () => {
  const says = (status: TaskStatus, day: string | null) => jobSteps(status, day)?.map((st) => `${st.label}:${st.state}`);
  assert.deepEqual(says("OPEN", null), ["Schedule:current", "Start:next", "Approval:next"]);
  assert.deepEqual(says("SCHEDULED", null), ["Schedule:current", "Start:next", "Approval:next"]);
  assert.deepEqual(says("OPEN", "2026-11-24"), ["Scheduled:done", "Start:current", "Approval:next"]);
  assert.deepEqual(says("IN_PROGRESS", "2026-11-24"), ["Scheduled:done", "In progress:current", "Approval:next"]);
  // Started without a day: Schedule was passed by, not done.
  assert.deepEqual(says("IN_PROGRESS", null), ["Schedule:skipped", "In progress:current", "Approval:next"]);
  assert.deepEqual(says("REVIEW", "2026-11-24"), ["Scheduled:done", "Completed:done", "Awaiting approval:current"]);
  assert.deepEqual(says("DONE", null), ["Schedule:skipped", "Completed:done", "Approved:done"]);
  assert.equal(jobSteps("WAITING", "2026-11-24"), null);
  assert.equal(jobSteps("CANCELED", null), null);
});

const story = (r: Partial<StoryRow> & { kind: string }): StoryRow => ({
  actor: "Connor",
  from: null,
  to: null,
  itemTitle: null,
  itemAction: null,
  itemDone: null,
  request: false,
  ...r,
});
const today = "2026-11-21" as const;

test("storyLine: the job's story in the contractor's words (docs/specs/contractor-timeline.md, section 2)", () => {
  assert.equal(storyLine(story({ kind: "CREATED" }), today), "Connor added this job");
  assert.equal(storyLine(story({ kind: "CREATED", actor: null }), today), "HG Capital added this job");
  assert.equal(storyLine(story({ kind: "ASSIGNED" }), today), "Connor gave you this job");
  assert.equal(storyLine(story({ kind: "ASSIGNED", actor: null }), today), "This job was given to you");
  assert.equal(storyLine(story({ kind: "DUE", from: "2026-11-14", to: "2026-11-17" }), today), "Connor moved the due date to Tue, Nov 17");
  assert.equal(storyLine(story({ kind: "DUE", to: "2026-11-17" }), today), "Connor set the due date to Tue, Nov 17");
  assert.equal(storyLine(story({ kind: "SCHEDULED", actor: "You", to: "2026-11-23" }), today), "You set the scheduled day to Mon, Nov 23");
  assert.equal(storyLine(story({ kind: "NOTES" }), today), "Connor edited the notes");
  assert.equal(storyLine(story({ kind: "CHECKLIST", actor: "You", itemTitle: "Uppers", itemDone: "true" }), today), "You checked “Uppers”");
  assert.equal(storyLine(story({ kind: "CHECKLIST", itemTitle: "Uppers", itemDone: "false" }), today), "Connor unchecked “Uppers”");
  assert.equal(
    storyLine(story({ kind: "CHECKLIST", itemTitle: "Uppers", itemAction: "renamed", from: "Uppers", to: "Upper cabinets" }), today),
    "Connor renamed “Uppers” to “Upper cabinets”",
  );
  assert.equal(storyLine(story({ kind: "STATUS", from: "IN_PROGRESS", to: "WAITING" }), today), "Connor set status to Waiting");
  assert.equal(storyLine(story({ kind: "STATUS", from: "WAITING", to: "OPEN" }), today), "Connor set status to To do");
  assert.equal(storyLine(story({ kind: "STATUS", from: "OPEN", to: "CANCELED" }), today), "Connor canceled this job");
  assert.equal(storyLine(story({ kind: "STATUS", actor: "You", from: "SCHEDULED", to: "OPEN" }), today), "You removed the scheduled day");
  assert.equal(storyLine(story({ kind: "STATUS", from: "SCHEDULED", to: "OPEN" }), today), "Connor set status to To do");
  assert.equal(storyLine(story({ kind: "SCHEDULED", actor: "You", from: "2026-11-23", to: null }), today), "You removed the scheduled day");
  assert.equal(storyLine(story({ kind: "STATUS", actor: null, from: "OPEN", to: "CANCELED", resident: true }), today), "A resident canceled this request");
});

test("storyLine: a resident is never named, a draft's Add and anything off the list draw nothing", () => {
  assert.equal(storyLine(story({ kind: "CREATED", actor: null, request: true }), today), "A resident sent this request");
  assert.equal(storyLine(story({ kind: "STATUS", from: "DRAFT", to: "OPEN" }), today), null);
  // The four the portal already draws as status updates aren't story lines.
  for (const to of ["SCHEDULED", "IN_PROGRESS", "REVIEW", "DONE"]) assert.equal(storyLine(story({ kind: "STATUS", to }), today), null, to);
  for (const kind of ["TITLE", "PROPERTY", "ACCESS", "REPEAT", "REPEAT_CREATED", "CONFLICT", "COMMENT", "ATTACHMENT"]) {
    assert.equal(storyLine(story({ kind }), today), null, kind);
  }
});

test("statusUpdateText: a move to Scheduled names its day when the event has one", () => {
  assert.equal(statusUpdateText("OPEN", "SCHEDULED", { contractor: true }, { day: "2026-11-27", today: "2026-11-22" }), "scheduled the job for Fri, Nov 27");
  assert.equal(statusUpdateText("OPEN", "SCHEDULED", { contractor: true }, { day: null, today: "2026-11-22" }), "scheduled the job");
  assert.equal(statusUpdateText("OPEN", "SCHEDULED"), "scheduled the job");
});

// docs/specs/emails-redesign.md, Q4: the job emails say Getting in in the job page's own words (job-details.tsx).
test("gettingInWords: the job page's two lines, never the code, a name or a number", () => {
  const a = { permitted: false, hasLockbox: false, needsNotice: false, vacant: false, tenants: 0 };
  assert.deepEqual(gettingInWords({ ...a, permitted: true, hasLockbox: true, tenants: 1 }), { value: "Let yourself in", note: "The tenant said it's OK" });
  assert.deepEqual(gettingInWords({ ...a, permitted: true, hasLockbox: true, tenants: 2 }), { value: "Let yourself in", note: "The tenants said it's OK" });
  assert.deepEqual(gettingInWords({ ...a, needsNotice: true, tenants: 1 }), { value: "The tenant must be home", note: "Call/text them 24 hours in advance" });
  assert.deepEqual(gettingInWords({ ...a, needsNotice: true, tenants: 2 }), { value: "A tenant must be home", note: "Call/text them 24 hours in advance" });
  assert.deepEqual(gettingInWords({ ...a, hasLockbox: true, vacant: true }), { value: "Let yourself in", note: "No one lives here" });
  // Permission with no code on file is no way in yet; a code with no known household says nothing about who lives there.
  assert.equal(gettingInWords({ ...a, permitted: true, tenants: 1 }), null);
  assert.equal(gettingInWords({ ...a, hasLockbox: true }), null);
});

test("the invoice payoff promises an email only to a contractor who gets them", () => {
  assert.equal(payoffLine("Connor and Pieter", { getsEmail: true }), "You'll get an email when it's paid.");
  assert.equal(payoffLine("Connor and Pieter", { getsEmail: false }), "Check back here to see when it's paid.");
  // The update's line is unchanged.
  assert.equal(payoffLine("HG Capital"), "Sent to HG Capital for review.");
});

test("Send invoice is offered once the work is finished, In review or Done, and never before", () => {
  assert.ok(mayOfferSendInvoice("REVIEW"));
  assert.ok(mayOfferSendInvoice("DONE"));
  for (const s of ["OPEN", "SCHEDULED", "WAITING", "IN_PROGRESS", "CANCELED"] as const) assert.ok(!mayOfferSendInvoice(s), s);
});

test("the Send invoice sheet's button waits for a file and says why while it's off", () => {
  const idle = { pending: 0, waiting: 0, failed: 0, sending: false, uploaded: 0 };
  assert.deepEqual(sendInvoiceButton(idle), { enabled: false, busy: false, line: null });
  assert.deepEqual(sendInvoiceButton({ ...idle, uploaded: 1 }), { enabled: true, busy: false, line: null });
  assert.deepEqual(sendInvoiceButton({ ...idle, pending: 1 }), { enabled: false, busy: false, line: "Finishing 1 upload…" });
  assert.deepEqual(sendInvoiceButton({ ...idle, pending: 2, uploaded: 1 }), { enabled: false, busy: false, line: "Finishing 2 uploads…" });
  // A failed or held file is the tray's line (Retry, No signal), so the button adds none.
  assert.deepEqual(sendInvoiceButton({ ...idle, failed: 1, uploaded: 1 }), { enabled: false, busy: false, line: null });
  assert.deepEqual(sendInvoiceButton({ ...idle, waiting: 1 }), { enabled: false, busy: false, line: null });
  assert.deepEqual(sendInvoiceButton({ ...idle, sending: true, uploaded: 1 }), { enabled: false, busy: true, line: null });
});

test("Send invoice counts the jobs it covers, shorter on a phone", () => {
  assert.equal(invoiceSendLabel(0), "Send invoice");
  assert.equal(invoiceSendLabel(1), "Send invoice");
  assert.equal(invoiceSendLabel(2), "Send invoice for 2 jobs");
  assert.equal(invoiceSendLabel(3, true), "Send for 3 jobs");
  assert.equal(coversLine(1), null);
  assert.equal(coversLine(2), "Your invoice covers 2 jobs.");
  assert.equal(readyRowLabel(1), "1 finished job ready to invoice");
  assert.equal(readyRowLabel(3), "3 finished jobs ready to invoice");
});
