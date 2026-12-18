"use client";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, ImagePlus, Play } from "lucide-react";
import type { TaskStatus } from "@prisma/client";
import { ActionBar, actionBarButton } from "@/components/action-bar";
import { Composer, type ComposerMessage } from "@/components/composer";
import { useLeaveGuard } from "@/components/leave-guard";
import {
  MediaUploadTray,
  UploadStatusLine,
  UploadTile,
  useMediaUploader,
  type MediaUpload,
  type RecordMediaInput,
  type RecordMediaResult,
} from "@/components/media-uploader";
import { PhotoThumb } from "@/components/photo-thumb";
import { Sheet } from "@/components/sheet";
import { SpotArt } from "@/components/spot-art";
import { warmDatePanel } from "@/components/due-date-picker";
import { useToast } from "@/components/toast";
import { Button, LinkButton, Textarea } from "@/components/ui";
import { useUploadScope, type UploadTarget } from "@/components/upload-queue";
import { pickContainer, useCoarsePointer } from "@/components/use-coarse-pointer";
import { useLeaveWarning } from "@/components/use-leave-warning";
import { callAction, type ActionResult } from "@/lib/action-result";
import { personalDraftKey } from "@/lib/composer-draft";
import { JOB_CLOSED } from "@/lib/attachments/access";
import { taskFileUrl } from "@/lib/attachments/media";
import {
  MAX_FILES_REASON,
  finishCountLabel,
  finishPhotosNeeded,
  finishSlots,
  finishable,
  joinNames,
  lateUploadsEndsIn,
  lateUploadsOpen,
  markDoneButton,
  MAX_FILES_PER_POST,
  nextStep,
  payoffLine,
  postRoom,
  backOnTray,
  lostAfter,
  sendOutcome,
  settleLost,
  stripCounts,
  RETRY_PAST_CAP,
  RETRY_PAST_CAP_IN_SHEET,
  unconfirmedIds,
  type LostSend,
} from "@/lib/portal/job-view";
import { recordedUploadsOf, type RecordedUpload } from "@/lib/portal/recorded-uploads";
import { cn } from "@/lib/utils";
import { markJobDoneAction, postJobUpdateAction, startJobAction } from "../actions";
import { InvoiceSheet, SignInToSend, openedJob, type SenderProps } from "./send-invoice";
import { useNoInvoice } from "../../../_components/no-invoice";
import { postJobBatchAction } from "../upload-actions";
import { useScheduleOpen } from "./schedule-open";
import { useSharedLink } from "../../../_components/shared-link";
import { postKept, postOrKeepBatch, postRecordedBatch, recordJobFile } from "./record-and-post";

/**
 * The job page's writing half (§6, Job page): the update composer at the
 * end of the scroll, the sticky bottom bar (Add photo/video and the next
 * step), and the Mark done sheet with its payoff. One uploader serves all
 * three, so Mark done can wait for photos still going up.
 *
 * The composer is the shared one (activity 2.7, 3.4 A), inline at the end of
 * Updates and never pinned, since the bar owns the bottom edge: it grows with
 * the text, keeps a draft per job in this browser (its own key, so a staff
 * draft never opens here) and sends with the mod key and Enter. No line on who
 * reads it (Connor, Nov 21); the payoff after Mark done still names them. Each send carries
 * a `clientId`, so a Retry that did post never posts twice. The bar's photos
 * stay this page's (`held`): their tray and "2 uploads ready to send" draw
 * inside the box, and they go with the next Send.
 *
 * Photos picked from the bar post as one update once they're all up, unless
 * there's text in the composer: then they wait and go with it. While the Mark
 * done sheet is open they go with the Mark done instead. The tray holds no
 * more than one post takes (MAX_FILES_PER_POST), counting the photos held for
 * it, so a pick of 55 sends 50 and refuses 5 with the reason ("only 50 at a
 * time"). Any files the tab kept for the job post as their own batch once a
 * Send or Mark done went, as the page opens and as it goes.
 * A batch that posts on its own says "3 photos posted · Undo" for five
 * seconds, and Undo takes the update and its files back (uploads 2.7,
 * question 5), until the job goes to Review after it. Photos go up as a
 * `display` target: upright, a 2560px JPEG, no GPS, without the original
 * (question 3), and each carries when it joined the queue, so one taken before
 * Mark done still records after it, inside the hour (question 4). "Add
 * photo/video" stays on in Review for that hour, then hides.
 *
 * A held photo is already on the job, but HG only hears about it (the
 * timeline line and the email) once it's posted. Leaving the page for
 * another one in the app posts whatever is still held. A reload or a closed
 * tab asks first where the browser allows it (iOS Safari never does).
 *
 * Leaving never cancels what's still going up: the portal layout's upload
 * queue outlives the page, so "My jobs" and the payoff's "Back to my jobs"
 * don't ask (uploads 2.1; only Sign out does), and a batch that lands after
 * the contractor left posts on its own with the same Undo (choice 1 A; the
 * My jobs row says "Uploading 3 photos" meanwhile). If HG approved or
 * canceled the job in the meantime the photos still land on it, and HG is
 * told once for the batch, one line and one email line with no Undo: "3
 * photos added to the job" (record-and-post.ts). Photos held here when that
 * happens go the same way: at once when a Send is refused because the job
 * closed (the page then refreshes to show it), or when the page goes, and
 * late-uploads.tsx is the page that records them once the job has no
 * composer. Files a send already posted, whose answer was lost, go back on the
 * tray and clear with the next Send or Mark done (portal/job-send.ts). A
 * written update's stay out of the Mark done sheet until a Send of it answers,
 * or the page learns it never posted (job-view.ts lostAfter, settleLost, once
 * the signal is back or the server next answers): the
 * server never counts a written update's photos, and a Send again of it posts
 * the words once and any photo added since on its own (composer-draft.ts
 * clientIdToReuse; the files it went with go back on the tray first,
 * backOnTray). A Send made with no connection wrote nothing, so its photos
 * stay for the Mark done (sendOutcome). Files kept for the
 * tab whose post failed offline post again when the signal comes back
 * (PortalUploadQueue). Mark done
 * waits for uploads, and for each failed photo to be retried or removed
 * (decision 13): in the bar and in the sheet it stays off over one line ("2
 * photos didn't upload · Retry" in danger, or "Finishing 2 uploads…" in
 * grey), and a failed tile keeps its place with the Retry pill. "Add photos"
 * and the slots are off while the Mark done is sending: a photo picked then
 * wouldn't go with it.
 *
 * The Mark done sheet (uploads 2.8) is the proof slots, on the upload tray's
 * `slots`: "Photos of the finished work" with "1 of 2" when the playbook asks
 * for photos (`finishPhotosRequired`, off by default), the photos already up
 * as ready tiles, then empty camera squares up to that count (one on an
 * optional job), then one add tile. An empty slot opens the camera on touch
 * and the file picker with a mouse. There's no Skip: with no photos on an
 * optional job the primary reads "Mark done". Its pair is pinned under the
 * scroll, so the note's keyboard never covers it.
 *
 * One primary per screen (docs/brand-guidelines.md, section 9): the bar's next
 * step on the page, the sheet's Mark done inside it. Send is secondary.
 */

/** A file that's up and recorded, waiting to be posted: what the sheet shows in its slot and the payoff in its strip. */
type Recorded = RecordedUpload;

export function JobActions({
  taskId,
  contactId,
  status,
  firstName,
  staffNames,
  finishPhotosRequired,
  markedDoneAt,
  property,
  sentClientIds,
  openMarkDoneOnLoad = false,
  scheduleFirst = false,
  sendInvoice = null,
}: {
  taskId: string;
  /** The signed-in contractor, whose draft the composer keeps. */
  contactId: string;
  status: TaskStatus;
  firstName: string;
  staffNames: string[];
  /** Photos Mark done asks for, from the job's playbook (TaskTemplate.finishPhotosRequired). Null or 0: optional, as every job starts. */
  finishPhotosRequired?: number | null;
  /** When this contractor marked the job done (ISO), while it's in Review: "Add photo/video" hides an hour later. Without it, it stays. */
  markedDoneAt?: string | null;
  /** The building, for the upload's name and the payoff's photo: "56 Tamarack St" and its front photo. */
  property?: { label: string; photoUrl: string | null } | null;
  /** The contractor's own updates already on the page, by the id each was sent with: a reload mid-send drops one that did post. */
  sentClientIds?: readonly string[];
  /**
   * An email's Mark done button (`?do=done`, docs/specs/contractor-job-emails.md 3): the sheet opens once as the page
   * loads, while Mark done is the job's next step. It only asks; nothing is sent until they tap Mark done in it.
   */
  openMarkDoneOnLoad?: boolean;
  /**
   * They may set a day and none is set: the bar asks for one, Schedule as its main button with Start job light
   * beside it, and opens the job card's picker (Connor, Nov 22). Start job is the main button again once the day lands.
   */
  scheduleFirst?: boolean;
  /**
   * What the Send invoice sheet needs, for the contractor's own session: once the job is in Review, Send invoice takes
   * the place of the disabled "Waiting for review" button (docs/contractor-invoices-plan.md, 4.1; drawing 09, B1), and
   * the Send for review thank-you asks for the invoice (easier-sending.md, E1). Null for someone the job was shared
   * with, who keeps the waiting button and gets no ask.
   */
  sendInvoice?: (SenderProps & { openOnLoad: boolean; title: string }) | null;
}) {
  const { toast } = useToast();
  const owner = useUploadScope();
  // What this tab recorded and kept, for this queue's owner only.
  const tab = recordedUploadsOf(owner);
  const step = nextStep(status);
  const [, setScheduleOpen] = useScheduleOpen();
  // On a phone the picker is a sheet from the bottom, so it just opens where they are (Connor, Nov 22). A popover (a
  // mouse, a tablet) anchors to the card's Schedule link, so that comes into view first.
  function openSchedule() {
    if (pickContainer() === "sheet") {
      setScheduleOpen(true);
      return;
    }
    // An instant jump, so the popover measures the link where it lands (and no motion to cut for reduced motion).
    document.getElementById("schedule")?.scrollIntoView({ block: "center" });
    requestAnimationFrame(() => setScheduleOpen(true));
  }
  const coarse = useCoarsePointer();
  const required = finishPhotosNeeded(finishPhotosRequired);

  const router = useRouter();
  // The composer's words as they change (its draft is its own): photos picked while it's empty post on their own.
  const [body, setBody] = useState("");
  // Uploaded and recorded, not posted yet. Set through setReady below, which keeps `live` in step.
  const [ready, setReadyState] = useState<Recorded[]>([]);
  // Files out in a post right now (a batch, a Send, or a closed job's late post). They leave the tray while it goes
  // and come back to it if it fails, so they still count against the room: new picks meanwhile never add up to more
  // than one post takes.
  const [posting, setPosting] = useState(0);
  // The written updates whose answer was lost: the tray's files they may have posted are left out of the Mark done sheet.
  const [lost, setLost] = useState<LostSend[]>([]);
  const unconfirmed = unconfirmedIds(lost);
  const [, startSending] = useTransition();
  const [starting, startStarting] = useTransition();

  // Open from the start when an email's Mark done opened the page and Mark done is the job's next step.
  // Only while the address still asks, read from the router (current during a client-side move, unlike
  // window.location): Back to a page whose ?do= was taken off doesn't reopen it.
  const ask = useSearchParams().get("do");
  const asked = ask === "done";
  const [sheetOpen, setSheetOpen] = useState(() => openMarkDoneOnLoad && step === "done" && asked);
  // One Send invoice sheet for this job, opened from the bar or from the thank-you's ask (E1).
  const [invoiceOpen, setInvoiceOpen] = useState(() => !!sendInvoice?.openOnLoad && step === "review" && ask === "invoice");
  const mayInvoice = !!sendInvoice && sendInvoice.mode !== "signin";
  const [sheetState, setSheetState] = useState<"ask" | "sent">("ask");
  const [note, setNote] = useState("");
  // What HG received, for the payoff's strip.
  const [received, setReceived] = useState<Recorded[]>([]);
  const [finishing, startFinishing] = useTransition();
  // Set when this page marks the job done, so the hour starts at once without waiting for the page to refresh.
  const [markedNow, setMarkedNow] = useState<string | null>(null);

  // onRecorded runs after the last upload lands, so it reads the latest of these. The tray is written here as it is
  // set (setReady), the words and the sheet after each render.
  const live = useRef({ body, sheetOpen, ready });
  useEffect(() => {
    live.current = { ...live.current, body, sheetOpen };
  });
  // False once the page is gone (set in the unmount cleanup below).
  const mounted = useRef(true);

  /**
   * Sets the tray in the page's state and in `live` at once. What reads the tray outside a render (onRecorded,
   * putBack, the unmount's post) reads `live`, and the render that would bring a new tray there may not come before
   * the page goes: the unmount then read a file put back from a failed post as gone, and lost it, and one just taken
   * off for a post as still held, and sent it again.
   */
  const setReady = (next: Recorded[] | ((r: Recorded[]) => Recorded[])) => {
    const value = typeof next === "function" ? next(live.current.ready) : next;
    live.current = { ...live.current, ready: value };
    setReadyState(value);
  };

  // A Send whose answer was lost, once the signal is back: one refresh brings the page's own updates, and they say
  // whether it posted (settleLost). Only the browser's own word that the signal is back starts it, or an answer from
  // the server (heard, below): a refresh with no signal could fail the whole page over. The refresh is ours, so what
  // arrives next is read after the signal returned.
  const hasLost = lost.length > 0;
  const learning = useRef(false);
  useEffect(() => {
    if (!hasLost) return;
    const back = () => {
      if (navigator.onLine === false) return;
      learning.current = true;
      router.refresh();
    };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [hasLost, router]);
  useEffect(() => {
    if (!learning.current) return;
    learning.current = false;
    setLost((l) => settleLost(l, sentClientIds ?? []));
  }, [sentClientIds]);
  // The browser never says the signal is back where it never said it was gone (a phone with no data still reads
  // online), so the next answer from the server says it too: the first one after a lost Send (sendUpdate) starts the
  // same refresh, once for each loss. Not while the browser says it's offline (the road dropped right after that
  // answer): Next turns a failed refresh into a browser navigation, onto the offline page, so the loss stays unasked
  // for the online event or the next answer.
  const unasked = useRef(false);
  const heard = () => {
    if (!unasked.current || !mounted.current || navigator.onLine === false) return;
    unasked.current = false;
    learning.current = true;
    router.refresh();
  };

  /**
   * Files that didn't post go back on the tray, to go with the next send, up to what one send takes
   * (MAX_FILES_PER_POST: a written update and Mark done refuse more). They go in front of the files that landed
   * since, so a Send again still has every file the first one went with and keeps its id; the newest files past the
   * cap are kept for the tab, and the next batch for this job carries them (keep, backOnTray). With the page gone
   * they are all kept: no tray is left.
   */
  const putBack = (items: Recorded[]) => {
    if (!mounted.current) {
      tab.keep(taskId, items);
      return;
    }
    const { front, kept } = backOnTray(items, live.current.ready);
    tab.keep(taskId, kept);
    const off = new Set(kept.map((k) => k.id));
    setReady((r) => [...front.filter((f) => !r.some((x) => x.id === f.id)), ...r.filter((x) => !off.has(x.id))]);
  };

  /**
   * Once a Send or Mark done went, the files the tab kept for this job (past what the tray held, or from a post that
   * didn't go through) post as their own batch, so none waits for one that may never come. Any that don't stay kept.
   */
  const sendKept = () => postKept(taskId, toast, owner);

  /** Posts a batch as updates of up to MAX_FILES_PER_POST files: "3 photos posted", and five seconds to take it back. Answers the files that didn't post. */
  const sendBatch = (items: Recorded[]) => postRecordedBatch(taskId, items, toast, owner);

  /**
   * HG closed the job under this page: the words can't go, but the photos are on the job and still reach HG, the
   * late way (a line and an email line); the page then shows the closed job. Files that don't post go back on the
   * tray, even when the call throws (a redirect).
   */
  const sendLate = (items: Recorded[]) => {
    setPosting((n) => n + items.length);
    startSending(async () => {
      let left = items;
      try {
        left = items.length > 0 ? await sendBatch(items) : [];
      } finally {
        setPosting((n) => n - items.length);
        if (left.length > 0) putBack(left);
      }
      router.refresh();
    });
  };

  // The composer's Send: the words and every held photo as one update. The composer runs it through callAction,
  // so with no signal it fails like a refusal (a toast), and the words stay in the box. The photos leave the tray
  // while it sends and come back to it unless it posted (putBack). Refused because HG closed the job, they take
  // the late way instead. Once it posted, the files the tab kept for the job post as their own batch. With no
  // answer at all it may have posted, so the Mark done sheet leaves its photos out until a Send of it answers or the
  // page learns it never did (sendOutcome, settleLost): the server never counts a written update's photos toward the
  // playbook's. A Send made with no connection never left the phone, so its photos stay for the Mark done.
  async function sendUpdate({ body: text, attachmentIds, clientId }: ComposerMessage): Promise<ActionResult> {
    const items = ready.filter((r) => attachmentIds.includes(r.id));
    setReady((r) => r.filter((x) => !attachmentIds.includes(x.id)));
    setPosting((n) => n + items.length);
    const offlineAtStart = navigator.onLine === false;
    let res: ActionResult | null = null;
    try {
      res = await postJobUpdateAction(taskId, { body: text, attachmentIds, clientId }, owner);
      return res;
    } finally {
      setPosting((n) => n - items.length);
      const outcome = sendOutcome(res, offlineAtStart);
      setLost((l) => lostAfter(l, { clientId, ids: attachmentIds }, outcome));
      if (outcome === "lost") unasked.current = true;
      else if (res) heard();
      if (res?.ok) startSending(sendKept);
      else if (res && res.error === JOB_CLOSED) sendLate(items);
      else putBack(items);
    }
  }

  /**
   * A batch that posts on its own while the page is here. Files that don't post go back on the tray, to go with the
   * next send, even when the call throws (a redirect).
   */
  const postBatch = (items: Recorded[]) => {
    // Counted before the transition starts, in the same render that takes them off the tray.
    setPosting((n) => n + items.length);
    startSending(async () => {
      let left = items;
      try {
        left = await sendBatch(items);
      } finally {
        setPosting((n) => n - items.length);
        if (left.length > 0) putBack(left);
      }
    });
  };

  /**
   * The record step for one file: it joins the job unposted, and its kind and previews are kept for the slot and
   * the strip, for the tab and not this page (record-and-post.ts). Its answer is the server's, so it settles a lost
   * Send (heard).
   */
  const record = (file: RecordMediaInput, from?: string): Promise<RecordMediaResult> =>
    recordJobFile(taskId, file, from).then((res) => {
      heard();
      return res;
    });

  function onRecorded(ids: string[]) {
    const { sheetOpen: holding, body: text, ready: held } = live.current;
    if (holding || text.trim()) {
      // Held for the Send or Mark done, which take MAX_FILES_PER_POST: any more wait, kept for the next batch.
      setReady([...held, ...tab.take(taskId, ids, MAX_FILES_PER_POST - held.length)]);
      return;
    }
    const added = tab.take(taskId, ids);
    setReady([]);
    postBatch([...held, ...added]);
  }

  /**
   * A batch that landed after the contractor left the page: it posts as its own update, with the same toast and
   * Undo. Files that don't post stay kept for the tab, even when the call throws (postOrKeepBatch), and the
   * failure's Retry, the next batch for this job or the signal coming back carries them. A refusal for good (taken
   * off the job) keeps none: trying again can't change it.
   */
  function onAway(ids: string[]) {
    void postOrKeepBatch(taskId, tab.take(taskId, ids), toast, owner);
  }

  const target: UploadTarget = {
    key: `portal-task:${taskId}`,
    label: property?.label ?? "this job",
    uploadKind: "portal-task-upload",
    parentId: taskId,
    access: "private",
    allowed: ["image", "video"],
    // One post takes 50: the files held for it count, and so do the ones out in a post, so a pick of 55 sends 50 and
    // refuses 5 with the reason. A Retry past it keeps its failed tile and Retry, and toasts the way on (engine.ts retry).
    maxFiles: postRoom(ready.length + posting),
    maxFilesReason: MAX_FILES_REASON,
    maxFilesNotice: sheetOpen ? RETRY_PAST_CAP_IN_SHEET : RETRY_PAST_CAP,
    // Photos go up upright, as a 2560px JPEG without GPS and without the original (question 3).
    prepare: "display",
    record,
    onRecorded,
    // Gone from the page, a contractor's photos still post as their own update.
    whenAway: "post",
    onAway,
    // The record step takes when each file joined the queue: one queued before Mark done still records inside the hour (question 4).
    sendQueuedAt: true,
  };
  // A job HG sends back to In progress or Review while this page stays open takes files again: tiles it refused for
  // good get one more go when its status changes, as they do when the page opens.
  const uploader = useMediaUploader({ target, reopenOn: status });
  const { pending, waiting, failed } = uploader;

  // The first tile refused for good: one refresh, so a status that changed under this page (HG approved, or sent
  // the job back) reaches the page and reopenOn.
  const finals = uploader.uploads.filter((u) => u.final).length;
  const hadFinal = useRef(false);
  useEffect(() => {
    if (finals > 0 && !hadFinal.current) router.refresh();
    hadFinal.current = finals > 0;
  }, [finals, router]);

  // The photos a Mark done is sending right now, so leaving mid-send doesn't
  // post them a second time as an empty update.
  const finishingIds = useRef<string[]>([]);

  // Moving to another page in the app: post what's still held, as its own
  // update (any unsent text stays unsent). Read at unmount on purpose, so it's
  // the latest list; live is the same ref onRecorded reads. The page also goes
  // when HG approves or cancels the job while photos are held (the job page
  // shows a closed job without this composer): the update is refused then, so
  // the held photos take the batch step's late way and HG still hears of them.
  // The files the tab kept for the job post too, as their own batch, here and
  // as the page opens. Whatever doesn't post stays kept for the tab, for the
  // next batch of this job.
  const ownerNow = useRef(owner);
  const toastNow = useRef(toast);
  useEffect(() => {
    ownerNow.current = owner;
    toastNow.current = toast;
  });
  useEffect(() => {
    const latest = live;
    const inFlight = finishingIds;
    const queueOwner = ownerNow;
    const toastLater = toastNow;
    const here = mounted;
    here.current = true;
    void postKept(taskId, toastLater.current, queueOwner.current);
    return () => {
      here.current = false;
      void postKept(taskId, toastLater.current, queueOwner.current);
      const registry = recordedUploadsOf(queueOwner.current);
      const heldItems = latest.current.ready.filter((r) => !inFlight.current.includes(r.id));
      const held = heldItems.map((r) => r.id);
      if (held.length === 0) return;
      // Detached: nothing is left on this page to show a result, and a redirect needs no rethrow here.
      void (async () => {
        const res = await postJobUpdateAction(taskId, { body: "", attachmentIds: held }, queueOwner.current);
        const posted = !res.ok && res.error === JOB_CLOSED ? await postJobBatchAction(taskId, held, queueOwner.current) : res;
        if (!posted.ok) registry.keep(taskId, heldItems);
      })().catch(() => registry.keep(taskId, heldItems));
    };
  }, [taskId]);
  useLeaveWarning(ready.length > 0);

  // Bring the upload tiles into view when uploads start from the bar.
  const trayRef = useRef<HTMLDivElement>(null);
  const hadUploads = useRef(false);
  useEffect(() => {
    const has = uploader.uploads.length > 0;
    if (has && !hadUploads.current && !sheetOpen) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      trayRef.current?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
    }
    hadUploads.current = has;
  }, [uploader.uploads.length, sheetOpen]);

  // In Review, "Add photo/video" stays for the hour the server keeps taking files (question 4), then hides.
  const markedAt = markedNow ?? markedDoneAt ?? null;
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const left = lateUploadsEndsIn(markedAt, new Date());
    if (left === null || left <= 0) return;
    // setTimeout can't wait longer than about 24 days; an hour is far inside it.
    const timer = setTimeout(() => setClock(Date.now()), left + 250);
    return () => clearTimeout(timer);
  }, [markedAt]);
  const canAddMore = step !== "review" || lateUploadsOpen(markedAt, new Date(clock));

  const showBar = step !== null;
  // The bar grows by one line for the red Retry line, the "No signal" line or the "Finishing N uploads" line
  // (never two); ActionBar lifts the toast above whichever shows.
  const finishingLine = step !== "start" && step !== "review" && pending > 0 && failed === 0;

  function start() {
    startStarting(async () => {
      const res = await callAction(() => startJobAction(taskId));
      toast({ message: res.ok ? "Job started" : res.error });
    });
  }

  function openMarkDone() {
    setSheetState("ask");
    setSheetOpen(true);
  }

  // An email's Mark done opened the page with the sheet up (sheetOpen's first value). The ?do= comes off the address,
  // so a reload or Back doesn't open it again.
  useEffect(() => {
    if (!openMarkDoneOnLoad) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url);
  }, [openMarkDoneOnLoad]);

  // What the Mark done sheet shows, counts and sends: the tray, less the photos a written update may have posted
  // (they wait on the tray for its Send again; the server wouldn't count them).
  const sheetReady = finishable(ready, unconfirmed);

  function finish() {
    startFinishing(async () => {
      const items = sheetReady;
      finishingIds.current = items.map((i) => i.id);
      let answered = false;
      try {
        const res = await callAction(() => markJobDoneAction(taskId, { body: note.trim(), attachmentIds: items.map((i) => i.id) }, owner));
        answered = true;
        if (!res.ok) {
          toast({ message: res.error });
          // The page went while this was sending (the unmount left these out of its own post): keep them for the tab.
          if (!mounted.current) tab.keep(taskId, items);
          return;
        }
        setReady((r) => r.filter((x) => !items.some((i) => i.id === x.id)));
        setReceived(items);
        setNote("");
        setMarkedNow(new Date().toISOString());
        setSheetState("sent");
        // Its own transition, so the payoff can close while the kept files post.
        startSending(sendKept);
      } finally {
        finishingIds.current = [];
        // Thrown with the page gone (a redirect: the session ended): the unmount left these out of its own post too.
        if (!answered && !mounted.current) tab.keep(taskId, items);
      }
    });
  }

  const done = markDoneButton({ pending, waiting, failed, sending: finishing, uploaded: sheetReady.length, required });

  // Bar buttons share the width on phones and tablets; on a wide screen they size to a column at the end.
  const barButton = actionBarButton;
  // The Mark done sheet's pair: half each on a phone, sized to their labels at the dialog's end from md. Below 360px
  // the padding tightens as the bar's does, so "Send for review" (117px) fits its half at 320 without truncating.
  const sheetButton = "h-12 min-w-0 flex-1 whitespace-nowrap pointer-fine:h-9 max-[360px]:px-2 md:flex-none";

  // The camera, for an empty slot on touch: the rear camera straight away, photos only (uploads 2.8).
  const cameraRef = useRef<HTMLInputElement>(null);
  const openSlot = () => (coarse ? cameraRef.current?.click() : uploader.chooseFiles());

  const slots = finishSlots(required);

  return (
    <>
      {/* Composer: scroll-mb keeps the tiles clear of the sticky bar when they're scrolled into view. */}
      <div ref={trayRef} className="mt-4 scroll-mb-28 first:mt-0">
        <Composer
          // The portal's own key, per job and per contractor: a staff draft on the same origin never opens here, and
          // neither does another contractor's who signed in on this phone before.
          draftKey={personalDraftKey("job", taskId, contactId)}
          visibility="none"
          pin="never"
          // The fixed bar covers the foot of the page: focus and a send bring the box clear above it.
          clearance="7rem"
          sentClientIds={sentClientIds}
          placeholders={{ shared: "Write an update…" }}
          onSend={sendUpdate}
          onTextChange={setBody}
          held={{
            ids: ready.map((r) => r.id),
            // The sheet shows its own tray while it's open. The red line sits under the bar's buttons instead, with Retry.
            tray:
              !sheetOpen && (uploader.uploads.length > 0 || ready.length > 0) ? (
                <>
                  <MediaUploadTray uploader={uploader} layout="grid" notice={false} />
                  {ready.length > 0 && (
                    <p className="mt-1 truncate text-meta text-muted-foreground">
                      {ready.length} upload{ready.length === 1 ? "" : "s"} ready to send
                    </p>
                  )}
                </>
              ) : null,
          }}
        />
      </div>

      {uploader.inputs}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          if (e.target.files) uploader.addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Sticky bottom bar: the phone chrome, on --canvas over a --border rule. */}
      {showBar && (
        <ActionBar
          secondary={
            <>
              {/* Photos can still go up while HG reviews, for the hour after Mark done; only the next step waits. On a
                  phone it's a square camera, so the bar has room for the steps (Connor, Nov 22); the name stays for
                  screen readers, and from sm it's the labeled button. */}
              {canAddMore && (
                <Button variant="secondary" className={cn(barButton, "max-sm:w-12 max-sm:flex-none max-sm:px-0 max-sm:pointer-fine:w-9")} onClick={uploader.chooseFiles}>
                  <Camera className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
                  <span className="max-sm:sr-only">Add photo/video</span>
                </Button>
              )}
              {/* No day yet: Start job stays, light, beside the bar's ask for a day. */}
              {step === "start" && scheduleFirst && (
                <Button variant="secondary" className={barButton} disabled={starting} onClick={start}>
                  {starting ? "Starting…" : "Start job"}
                </Button>
              )}
            </>
          }
          primary={
            step === "review" ? (
              sendInvoice ? (
                mayInvoice ? (
                  <Button className={barButton} onClick={() => setInvoiceOpen(true)}>
                    Send invoice
                  </Button>
                ) : (
                  <SignInToSend taskId={taskId} />
                )
              ) : (
                <Button variant="secondary" disabled className={cn(barButton, "text-muted-foreground disabled:opacity-100 max-[360px]:px-2")}>
                  {/* Beside the square camera on a phone, so "Waiting for review" (166px) fits from 320 (240px left);
                      the longer words from sm. */}
                  <span className="truncate sm:hidden">Waiting for review</span>
                  <span className="truncate max-sm:hidden">Waiting for HG Capital to review</span>
                </Button>
              )
            ) : step === "start" && scheduleFirst ? (
              <Button className={barButton} onPointerDown={warmDatePanel} onFocus={warmDatePanel} onClick={openSchedule}>
                Schedule
              </Button>
            ) : step === "start" ? (
              <Button className={barButton} disabled={starting} onClick={start}>
                {starting ? "Starting…" : "Start job"}
              </Button>
            ) : (
              // Off while anything is still going up or failed; the line under the bar says which.
              <Button className={cn(barButton, "max-[360px]:px-2")} disabled={pending > 0 || waiting > 0 || failed > 0} onClick={openMarkDone}>
                <span className="truncate">Send for review</span>
              </Button>
            )
          }
          // The disabled Mark done's one-line reason: uploads still going up, or the red Retry line.
          error={
            finishingLine ? (
              <p className="text-center text-meta text-muted-foreground lg:text-right">{done.line}</p>
            ) : failed > 0 || waiting > 0 ? (
              <UploadStatusLine uploader={uploader} className="lg:justify-end" />
            ) : null
          }
        />
      )}

      {/* Mark done, then the payoff */}
      <Sheet
        isOpen={sheetOpen}
        onOpenChange={(open) => {
          if (!open && finishing) return;
          setSheetOpen(open);
        }}
        isDismissable={!finishing}
        title={sheetState === "sent" ? "Sent for review" : "Send for review"}
        hideTitle={sheetState === "sent"}
        className="md:w-[28rem]"
        // Pinned under the photos and the note, so on a short phone the primary and why it's off stay in view.
        footer={
          sheetState === "ask" && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 md:justify-end">
                {/* The picker, not the camera alone: on a phone it offers Take Photo and the library, so shots taken
                    earlier in the Camera app can go too. */}
                <Button variant="secondary" className={sheetButton} disabled={finishing} onClick={uploader.chooseFiles}>
                  <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Add photos
                </Button>
                {/* Off while a photo is still going up or failed, or short of the count: the line under it says which.
                    It keeps its label and shows its spinner while it sends. */}
                <Button className={sheetButton} disabled={!done.enabled} pending={done.busy} onClick={finish}>
                  <span className="truncate">{done.label}</span>
                </Button>
              </div>
              {failed > 0 || (waiting > 0 && pending === 0) ? (
                <UploadStatusLine uploader={uploader} className="md:justify-end" />
              ) : done.line ? (
                <p className="truncate text-center text-meta text-muted-foreground md:text-right">{done.line}</p>
              ) : null}
            </div>
          )
        }
      >
        {sheetState === "ask" ? (
          <div className="space-y-4 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-body font-medium text-foreground">
                {required > 0 ? "Photos of the finished work" : "Add photos of the finished work?"}
              </p>
              {required > 0 && <span className="shrink-0 text-meta tabular-nums text-muted-foreground">{finishCountLabel(required, sheetReady.length)}</span>}
            </div>
            {/* The photos already up, then the ones going up, then empty slots up to the count asked for (one on an
                optional job), solid squares, never dashed; once the count is met, one add tile remains. */}
            <MediaUploadTray
              uploader={uploader}
              layout="grid"
              notice={false}
              label="Photos of the finished work"
              slots={slots}
              filled={sheetReady.length}
              onSlot={openSlot}
              disabled={finishing}
              leading={sheetReady.map((r) => (
                <UploadTile key={r.id} upload={readyUpload(r)} grid ready />
              ))}
            />
            <div>
              <label htmlFor="done-note" className="sr-only">
                Note
              </label>
              <Textarea
                id="done-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a note (optional)"
                className="resize-none"
              />
            </div>
          </div>
        ) : (
          <Payoff
            firstName={firstName}
            staffNames={staffNames}
            received={received}
            property={property ?? null}
            onClose={() => setSheetOpen(false)}
            invoiceAsk={
              mayInvoice && sendInvoice
                ? {
                    job: { taskId, title: sendInvoice.title },
                    // Esc closes one layer: the thank-you goes as the invoice sheet comes up.
                    onSend: () => {
                      setSheetOpen(false);
                      setInvoiceOpen(true);
                    },
                  }
                : null
            }
          />
        )}
      </Sheet>
      {mayInvoice && sendInvoice && (
        <InvoiceSheet
          {...sendInvoice}
          isOpen={invoiceOpen}
          onOpenChange={setInvoiceOpen}
          opened={openedJob(taskId, sendInvoice.title, property ?? null, sendInvoice.jobs)}
          clearAsk={sendInvoice.openOnLoad}
        />
      )}
    </>
  );
}

/** Where a recorded photo or video's picture is: its thumbnail, or the poster of a video, from the task file route. */
function previewOf(item: Recorded): string | null {
  if (item.kind === "video") return item.hasPoster ? taskFileUrl(item.id, "poster") : null;
  return taskFileUrl(item.id, item.hasThumb ? "thumb" : undefined);
}

/** A photo that's up and waiting for Mark done, as the tray's ready tile: its picture in its slot, no Retry, and no Remove (contractors delete nothing). */
function readyUpload(item: Recorded): MediaUpload {
  return { key: item.id, name: item.name, kind: item.kind, previewUrl: previewOf(item), progress: 1, status: "saving" };
}

/**
 * After Mark done (docs/brand-guidelines.md, section 9 Empty and payoff
 * states): the building's photo (the job-done line art until it has one), a
 * warm heading, the strip of what HG received, who it went to and what
 * happens next, then the way back to the next job. The strip opens nothing,
 * so the payoff stays one layer and one Esc closes it. Someone the job was
 * shared with has no My jobs to go to, so their button closes the sheet and
 * leaves them on the job (Connor, Nov 22); they may not be the contractor,
 * so the heading names no one. The line is one sentence: who it went to,
 * for review (Connor, Nov 22).
 */
function Payoff({
  firstName,
  staffNames,
  received,
  property,
  onClose,
  invoiceAsk = null,
}: {
  firstName: string;
  staffNames: string[];
  received: Recorded[];
  property: { label: string; photoUrl: string | null } | null;
  onClose: () => void;
  /** The contractor's own session: ask for the invoice now (easier-sending.md, E1, drawing 20 B). */
  invoiceAsk?: { job: { taskId: string; title: string }; onSend: () => void } | null;
}) {
  // Later, or No invoice, puts the ask away for this thank-you.
  const [asking, setAsking] = useState(true);
  const [skipping, setSkipping] = useState(false);
  const noInvoice = useNoInvoice(() => setAsking(true));
  const shared = useSharedLink();
  // Two names at most ("Connor and Pieter"); more, or none, is HG Capital (as the old audience line, activity 2.7).
  const to = staffNames.length > 0 && staffNames.length <= 2 ? joinNames(staffNames) : "HG Capital";
  // The button that opened this view is gone: move focus here, so it's read
  // out and Esc still closes the sheet.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  // Through the portal layout's LeaveGuard, like "My jobs": it asks first if anything is still going up.
  const guard = useLeaveGuard();
  const router = useRouter();
  const { shown, more } = stripCounts(received.length);
  return (
    <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
      {property?.photoUrl ? (
        <PhotoThumb size="full" src={property.photoUrl} alt={`Front of ${property.label}`} className="w-full max-w-xs motion-safe:animate-pop-in" />
      ) : (
        <SpotArt name="job-done" className="motion-safe:animate-pop-in" />
      )}
      <h2 ref={heading} tabIndex={-1} className="mt-4 text-title text-balance text-foreground outline-none">
        {shared ? "Thanks!" : `Thanks, ${firstName}!`}
      </h2>
      {received.length > 0 && (
        <ul aria-label={`${received.length} ${received.length === 1 ? "photo" : "photos"} sent`} className="mt-3 flex items-center justify-center gap-2">
          {received.slice(0, shown).map((r) => (
            <li key={r.id}>
              <StripThumb item={r} />
            </li>
          ))}
          {more > 0 && <li className="text-meta tabular-nums text-muted-foreground">+{more}</li>}
        </ul>
      )}
      <p className="mt-2 max-w-xs text-pretty text-body text-fg-2">{payoffLine(to)}</p>
      {invoiceAsk && asking && !shared && (
        <div className="mt-6 w-full">
          <div className="rounded-lg border border-border p-4 text-left">
            <p className="text-body font-medium text-foreground">Send your invoice now?</p>
            <p className="mt-0.5 text-meta text-muted-foreground">A photo of it is fine.</p>
            <div className="mt-4 flex gap-3">
              <Button variant="secondary" className="h-11 flex-1 pointer-fine:h-9" onClick={() => setAsking(false)}>
                Later
              </Button>
              <Button className="h-11 flex-1 pointer-fine:h-9" onClick={invoiceAsk.onSend}>
                Send invoice
              </Button>
            </div>
          </div>
          <Button
            variant="ghost"
            className="mt-2 h-11 w-full text-fg-2 pointer-fine:h-9"
            disabled={skipping}
            onClick={async () => {
              setSkipping(true);
              if (await noInvoice(invoiceAsk.job)) setAsking(false);
              setSkipping(false);
            }}
          >
            No invoice for this job
          </Button>
        </div>
      )}
      {shared ? (
        <Button className="mt-6 h-12 w-full" onClick={onClose}>
          Back to the job
        </Button>
      ) : (
        <LinkButton
          href="/p"
          variant="primary"
          className="mt-6 h-12 w-full"
          onClick={(e) => {
            // A new tab or window leaves nothing behind.
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            guard(() => router.push("/p"));
          }}
        >
          Back to my jobs
        </LinkButton>
      )}
    </div>
  );
}

/** One thumb in the payoff's strip: the 48x36 photo box, or a play mark for a video with no poster. */
function StripThumb({ item }: { item: Recorded }): ReactNode {
  const src = previewOf(item);
  if (!src) {
    return (
      <span className="flex h-9 w-12 items-center justify-center rounded-lg bg-muted text-muted-foreground inset-shadow-photo-edge" aria-hidden="true">
        <Play className="size-4" />
      </span>
    );
  }
  return (
    <span aria-hidden="true">
      <PhotoThumb size={48} src={src} alt="" />
    </span>
  );
}
