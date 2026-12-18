"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ActionBar, actionBarButton } from "@/components/action-bar";
import { useHoldLeave, useLeaveGuard } from "@/components/leave-guard";
import { MediaUploadTray, UploadStatusLine, UploadTile, isGoingUp, useMediaUploader, type MediaUpload } from "@/components/media-uploader";
import { PhotoThumb } from "@/components/photo-thumb";
import { Sheet } from "@/components/sheet";
import { SpotArt } from "@/components/spot-art";
import { Button, Checkbox, FormField, Input, LinkButton } from "@/components/ui";
import { useUploadScope, type UploadTarget } from "@/components/upload-queue";
import { callAction } from "@/lib/action-result";
import { documentLook } from "@/lib/attachments/media";
import { UPLOAD_KIND_ALLOWED, uploadTargetHref, uploadTargetKey } from "@/lib/attachments/upload-kinds";
import { NO_JOB_FOLDER, invoiceSendParent } from "@/lib/attachments/limits";
import type { Ymd } from "@/lib/dates";
import { readTotal } from "@/lib/invoices/fields";
import { READY_SHOWN, type InvoiceSheetJobs, type ReadyJob } from "@/lib/invoices/ready-shared";
import { coversLine, invoiceSendLabel, joinNames, payoffLine, sendInvoiceButton, stillUploading } from "@/lib/portal/job-view";
import { withNext } from "@/lib/portal/next-path";
import { cn } from "@/lib/utils";
import { InvoiceLine } from "../../../_components/invoice-list";
import { recordInvoiceFileAction, sendInvoiceAction, type SentInvoice } from "../invoice-actions";

/**
 * Send invoice (docs/contractor-invoices-plan.md, 4.1; docs/specs/contractor-invoices/easier-sending.md): the sheet,
 * and the bar button that opens it on a job. The same sheet opens from the Send for review thank-you (E1), from
 * Ready to invoice on Your invoices (E2) and from a job email's link (E5).
 *
 * The files go up through the shared uploader as a `portal-invoice-upload` target, into the contractor's own folder
 * on the job the sheet opened from (`stagedOn`), or their no-job folder for "Invoice not for a job? Send one". Invoice
 * # and Total are optional and side by side. "Jobs on this invoice" lists every job of theirs Ready to invoice, the
 * one it opened from ticked, with Add another job for the rest (drawing 30); the primary counts what's ticked ("Send
 * invoice for 2 jobs"). Send invoice stays off until a file is up. Leaving while a file goes up asks first.
 *
 * Sent, the same sheet turns into the payoff (brand guidelines, section 9): the building's photo or the job-done art,
 * "Thanks, Zack!", the invoice as it now shows (Received), how many jobs it covers, what happens next, and what's
 * still ready to invoice. A file the sheet holds survives closing it; only a send, or removing it, clears it.
 *
 * Modes: "full" for a signed-in contractor; "link" for a session from their own job email, which sends for that one
 * job and sees no list (small call 3); "signin" for any other link (a partner's), whose button asks them to sign in.
 */

export type Property = { label: string; photoUrl: string | null } | null;
export type SendMode = "full" | "link" | "signin";

/** Who's sending and what the payoff says, the same wherever the sheet opens. */
export type SenderProps = {
  contactId: string;
  firstName: string;
  staffNames: string[];
  /** Their Job emails are on, so the payoff promises the Paid email (invoices/notify.ts sends it only then). */
  getsEmail: boolean;
  mode: SendMode;
  /** The jobs "Jobs on this invoice" offers. A link session's is just its job. */
  jobs: InvoiceSheetJobs;
  today: Ymd;
};

type SheetProps = SenderProps & {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The job the sheet opened from, whose folder holds the files and which starts ticked; null for no job. */
  opened: ReadyJob | null;
  /** `?do=invoice` (after signing in from a job link): the address loses it once the sheet has opened. */
  clearAsk?: boolean;
};

type BarProps = SenderProps & {
  taskId: string;
  /** The building, for the payoff's photo and the upload's name. */
  property: Property;
  title: string;
  /** `?do=invoice`: the sheet opens once as the page loads. It only asks; nothing is sent. */
  openOnLoad?: boolean;
};

const barButton = cn(actionBarButton, "max-[360px]:px-2");
// The sheet's pair: half each on a phone, sized to their labels from md, as Mark done's.
const sheetButton = "h-12 min-w-0 flex-1 whitespace-nowrap pointer-fine:h-9 max-[360px]:px-2 md:flex-none";

/** The job a bar button opens the sheet from, as the sheet lists it. */
export function openedJob(taskId: string, title: string, property: Property, jobs: InvoiceSheetJobs): ReadyJob {
  return (
    [...jobs.ready, ...jobs.more].find((j) => j.taskId === taskId) ?? {
      taskId,
      title,
      place: property?.label ?? null,
      unitLabel: null,
      photoUrl: property?.photoUrl ?? null,
    }
  );
}

/** The bar's button, and the sheet it opens. */
export function SendInvoice(props: BarProps) {
  const asked = useSearchParams().get("do") === "invoice";
  const [open, setOpen] = useState(() => !!props.openOnLoad && asked);
  if (props.mode === "signin") return <SignInToSend taskId={props.taskId} />;
  return (
    <>
      <Button className={barButton} onClick={() => setOpen(true)}>
        Send invoice
      </Button>
      <InvoiceSheet
        {...props}
        isOpen={open}
        onOpenChange={setOpen}
        opened={openedJob(props.taskId, props.title, props.property, props.jobs)}
        clearAsk={!!props.openOnLoad}
      />
    </>
  );
}

/** Done jobs have no bar otherwise: Send invoice gets it to itself (drawing 09, B1). */
export function SendInvoiceBar(props: BarProps) {
  return <ActionBar primary={<SendInvoice {...props} />} />;
}

/** A session a partner's link started asks them to sign in first, then comes back here with the sheet open. */
export function SignInToSend({ taskId, className = barButton }: { taskId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // Signing in replaces this session, the uploads' owner, as Sign out does: it asks first while a file goes up.
  const guard = useLeaveGuard({ signOut: true });
  const href = withNext("/login", `/p/jobs/${encodeURIComponent(taskId)}?do=invoice`);
  return (
    <>
      <Button className={className} onClick={() => setOpen(true)}>
        Send invoice
      </Button>
      <Sheet
        isOpen={open}
        onOpenChange={setOpen}
        title="Send invoice"
        className="md:w-[28rem]"
        footer={
          <div className="flex md:justify-end">
            <LinkButton
              href={href}
              variant="primary"
              className="h-12 w-full pointer-fine:h-9 md:w-auto"
              onClick={(e) => {
                // A new tab or window leaves nothing behind.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                guard(() => {
                  window.location.href = href;
                });
              }}
            >
              Sign in
            </LinkButton>
          </div>
        }
      >
        <p className="p-4 text-body text-fg-2">{"Sign in so you can see when it's paid."}</p>
      </Sheet>
    </>
  );
}

/** The jobs the sheet lists, the opened one first when it isn't Ready to invoice (it may have an invoice already). */
function listedJobs(opened: ReadyJob | null, jobs: InvoiceSheetJobs): { first: ReadyJob[]; more: ReadyJob[] } {
  const inReady = opened && jobs.ready.some((j) => j.taskId === opened.taskId);
  const first = opened && !inReady ? [opened, ...jobs.ready] : jobs.ready;
  return { first, more: jobs.more.filter((j) => j.taskId !== opened?.taskId) };
}

/**
 * The Send invoice sheet, opened by its owner: the job page's bar, the thank-you's Send invoice, or a Ready to
 * invoice row. Each owner keeps one per job it opened, so a file waiting in one survives closing it.
 */
export function InvoiceSheet({
  isOpen,
  onOpenChange,
  opened,
  clearAsk = false,
  contactId,
  firstName,
  staffNames,
  getsEmail,
  mode,
  jobs,
  today,
}: SheetProps) {
  const router = useRouter();
  const owner = useUploadScope();
  const stagedOn = opened?.taskId ?? null;
  const [view, setView] = useState<"ask" | "sent">("ask");
  // Files that are up and checked, by path: what Send names. They wait in this contractor's folder.
  const [staged, setStaged] = useState<{ pathname: string; filename: string }[]>([]);
  const [number, setNumber] = useState("");
  const [total, setTotal] = useState("");
  const [ticked, setTicked] = useState<string[]>(() => (stagedOn ? [stagedOn] : []));
  const [showAll, setShowAll] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ invoice: SentInvoice; stillReady: ReadyJob[] } | null>(null);
  const [sending, startSending] = useTransition();

  const parent = invoiceSendParent(stagedOn ?? NO_JOB_FOLDER, contactId);
  const target: UploadTarget = {
    key: uploadTargetKey("portal-invoice-upload", parent),
    label: opened?.place ?? opened?.title ?? "Your invoices",
    uploadKind: "portal-invoice-upload",
    parentId: parent,
    access: "private",
    allowed: UPLOAD_KIND_ALLOWED["portal-invoice-upload"],
    // A photo of the bill goes up upright and without GPS, as a job photo does; a PDF goes as it is.
    prepare: "display",
    // The invoice doesn't exist until Send: the record step only checks the file is where Send will find it, and the
    // sheet keeps its path.
    record: async (file, who) => {
      const res = await recordInvoiceFileAction(stagedOn, file, who);
      if (res.ok) setStaged((f) => (f.some((x) => x.pathname === file.pathname) ? f : [...f, { pathname: file.pathname, filename: file.filename }]));
      return res;
    },
    // A file that lands with this page gone waits, as a draft with a way back.
    whenAway: "hold",
    href: uploadTargetHref("portal-invoice-upload", parent),
  };
  const uploader = useMediaUploader({ target });
  const { pending, waiting, failed } = uploader;

  // Leaving the page while a file goes up asks first; the queue would finish it, but the sheet wouldn't be here to keep it.
  useHoldLeave(
    pending + waiting > 0
      ? { title: stillUploading(uploader.uploads.filter(isGoingUp).map((u) => u.kind)), stay: "Keep uploading" }
      : null,
  );

  // The address loses ?do=invoice once it has asked, so a reload or Back doesn't open the sheet again.
  useEffect(() => {
    if (!clearAsk) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("do");
    window.history.replaceState(null, "", url);
  }, [clearAsk]);

  // Each open is a fresh ask, reset here and not on close, so the payoff stays put while the sheet animates away
  // (as Mark done's openMarkDone does). What's ticked starts again from the job it opened from.
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    if (isOpen && !wasOpen.current) {
      setView("ask");
      setTicked(stagedOn ? [stagedOn] : []);
      setShowAll(false);
      setShowMore(false);
    }
    wasOpen.current = isOpen;
  }, [isOpen, stagedOn]);

  const { first, more } = listedJobs(opened, jobs);
  const shownFirst = showAll ? first : first.slice(0, READY_SHOWN);
  const hidden = first.length - shownFirst.length;
  const state = sendInvoiceButton({ pending, waiting, failed, sending, uploaded: staged.length });

  function toggle(taskId: string, on: boolean) {
    setTicked((t) => (on ? (t.includes(taskId) ? t : [...t, taskId]) : t.filter((x) => x !== taskId)));
  }

  function send() {
    const read = readTotal(total);
    if (!read.ok) {
      setErrors({ total: read.message });
      return;
    }
    setErrors({});
    setError(null);
    // A link session sends for its one job, whatever the list held.
    const taskIds = mode === "link" ? (stagedOn ? [stagedOn] : []) : ticked;
    startSending(async () => {
      const res = await callAction(() =>
        sendInvoiceAction(stagedOn, { invoiceNumber: number.trim() || null, total: total.trim() || null, files: staged, taskIds }, owner),
      );
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        // A refusal that belongs to a field shows there, as its own line; anything else is the line above the buttons.
        setError(res.fieldErrors && Object.keys(res.fieldErrors).some((k) => k === "total" || k === "invoiceNumber") ? null : res.error);
        return;
      }
      setSent({ invoice: res.data, stillReady: mode === "full" ? jobs.ready.filter((j) => !taskIds.includes(j.taskId)) : [] });
      setStaged([]);
      setNumber("");
      setTotal("");
      setView("sent");
      // The job page's Invoices section and Your invoices list it behind the sheet.
      router.refresh();
    });
  }

  function onSheetOpenChange(next: boolean) {
    if (!next && sending) return;
    onOpenChange(next);
  }

  const count = mode === "link" ? 1 : ticked.length;
  const photo = opened?.photoUrl ?? jobs.ready.find((j) => ticked.includes(j.taskId))?.photoUrl ?? null;

  return (
    <>
      {uploader.inputs}
      <Sheet
        isOpen={isOpen}
        onOpenChange={onSheetOpenChange}
        isDismissable={!sending}
        title={view === "sent" ? "Invoice sent" : "Send invoice"}
        hideTitle={view === "sent"}
        className="md:w-[28rem]"
        // Pinned under the files and fields, so on a short phone the primary and why it's off stay in view.
        footer={
          view === "ask" && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 md:justify-end">
                <Button variant="secondary" className={sheetButton} disabled={sending} onClick={uploader.chooseFiles}>
                  Photo or file
                </Button>
                <Button className={sheetButton} disabled={!state.enabled} pending={state.busy} onClick={send}>
                  <span className="truncate md:hidden">{invoiceSendLabel(count, true)}</span>
                  <span className="truncate max-md:hidden">{invoiceSendLabel(count)}</span>
                </Button>
              </div>
              {failed > 0 || (waiting > 0 && pending === 0) ? (
                <UploadStatusLine uploader={uploader} className="md:justify-end" />
              ) : error ? (
                <p className="truncate text-center text-meta text-destructive md:text-right">{error}</p>
              ) : state.line ? (
                <p className="truncate text-center text-meta text-muted-foreground md:text-right">{state.line}</p>
              ) : null}
            </div>
          )
        }
      >
        {view === "ask" ? (
          <div className="space-y-6 p-4">
            <div className="space-y-2">
              <p className="text-body font-medium text-foreground">Invoice</p>
              <MediaUploadTray
                uploader={uploader}
                layout="row"
                notice={false}
                label="Invoice files"
                disabled={sending}
                leading={staged.length > 0 ? staged.map((f) => <UploadTile key={f.pathname} upload={stagedUpload(f)} grid={false} ready onRemove={sending ? undefined : () => setStaged((s) => s.filter((x) => x.pathname !== f.pathname))} />) : undefined}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Invoice #" optional error={errors.invoiceNumber}>
                {(p) => (
                  <Input
                    {...p}
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    autoComplete="off"
                    enterKeyHint="next"
                    maxLength={200}
                    disabled={sending}
                  />
                )}
              </FormField>
              <FormField label="Total" optional error={errors.total}>
                {(p) => (
                  <Input
                    {...p}
                    prefix="$"
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                    inputMode="decimal"
                    autoComplete="off"
                    enterKeyHint="done"
                    disabled={sending}
                  />
                )}
              </FormField>
            </div>
            {mode === "full" && (first.length > 0 || more.length > 0) && (
              <fieldset className="space-y-1">
                <legend className="mb-1 text-body font-medium text-foreground">Jobs on this invoice</legend>
                <ul className="divide-y divide-border">
                  {[...shownFirst, ...(showMore ? more : [])].map((j) => (
                    <li key={j.taskId}>
                      <JobTick job={j} checked={ticked.includes(j.taskId)} disabled={sending} onChange={(on) => toggle(j.taskId, on)} />
                    </li>
                  ))}
                </ul>
                <div className="flex gap-4">
                  {hidden > 0 && (
                    <Button variant="ghost" className="-ml-2 h-11 px-2 pointer-fine:h-8" onClick={() => setShowAll(true)}>
                      Show {hidden} more
                    </Button>
                  )}
                  {!showMore && more.length > 0 && (
                    <Button variant="ghost" className="-ml-2 h-11 px-2 pointer-fine:h-8" onClick={() => setShowMore(true)}>
                      Add another job
                    </Button>
                  )}
                </div>
              </fieldset>
            )}
          </div>
        ) : (
          sent && (
            <Sent
              firstName={firstName}
              staffNames={staffNames}
              getsEmail={getsEmail}
              photo={photo}
              place={opened?.place ?? null}
              invoice={sent.invoice}
              stillReady={sent.stillReady}
              mode={mode}
              today={today}
              onClose={() => onOpenChange(false)}
            />
          )
        )}
      </Sheet>
    </>
  );
}

/** One row of "Jobs on this invoice": the box, the job, and its unit on the right (dropped at 320). 44px on touch. */
function JobTick({ job, checked, disabled, onChange }: { job: ReadyJob; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 pointer-fine:min-h-9">
      <Checkbox checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1 truncate text-body text-foreground">{job.title}</span>
      {job.unitLabel && <span className="shrink-0 text-meta text-muted-foreground max-[359px]:hidden">{job.unitLabel}</span>}
    </label>
  );
}

/** A staged file as the tray's ready tile: its type over a glyph, since the bytes sit in private storage with no preview. */
function stagedUpload(f: { pathname: string; filename: string }): MediaUpload {
  const photo = documentLook(f.filename).glyph === "image";
  return { key: f.pathname, name: f.filename, kind: photo ? "image" : "file", previewUrl: null, progress: 1, status: "saving" };
}

/**
 * After Send invoice (docs/brand-guidelines.md, section 9 Empty and payoff states; the Mark done payoff's pieces): the
 * building's photo (the job-done line art until it has one), a warm heading, the invoice as it now shows, how many jobs
 * it covers, what happens next, what's still ready to invoice, then the way on. A link session has no My jobs to go
 * back to, so its button closes the sheet and leaves them on the job.
 */
function Sent({
  firstName,
  staffNames,
  getsEmail,
  photo,
  place,
  invoice,
  stillReady,
  mode,
  today,
  onClose,
}: {
  firstName: string;
  staffNames: string[];
  getsEmail: boolean;
  photo: string | null;
  place: string | null;
  invoice: SentInvoice;
  stillReady: ReadyJob[];
  mode: SendMode;
  today: Ymd;
  onClose: () => void;
}) {
  const to = joinNames(staffNames) || "HG Capital";
  // The button that opened this view is gone: move focus here, so it's read out and Esc still closes the sheet.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  // Through the portal layout's LeaveGuard, like "My jobs": it asks first if anything is still going up.
  const guard = useLeaveGuard();
  const router = useRouter();
  const covers = coversLine(invoice.jobCount);
  return (
    <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
      {photo ? (
        <PhotoThumb size="full" src={photo} alt={place ? `Front of ${place}` : ""} className="w-full max-w-xs motion-safe:animate-pop-in" />
      ) : (
        <SpotArt name="job-done" className="motion-safe:animate-pop-in" />
      )}
      <h2 ref={heading} tabIndex={-1} className="mt-4 text-title text-balance text-foreground outline-none">
        Thanks, {firstName}!
      </h2>
      <div className="mt-3 w-full rounded-md border border-border px-3 text-left">
        <InvoiceLine invoice={{ ...invoice, jobs: [] }} today={today} showJob={false} />
      </div>
      <p className="mt-3 max-w-xs text-pretty text-body text-fg-2">
        {covers && `${covers} `}
        {mode === "link" ? "We'll email you when it's paid." : payoffLine(to, { getsEmail })}
      </p>
      {stillReady.length > 0 && (
        <div className="mt-6 w-full text-left">
          <p className="text-meta font-medium text-fg-2">Still ready to invoice</p>
          <ul className="mt-1 divide-y divide-border">
            {stillReady.slice(0, 3).map((j) => (
              <li key={j.taskId} className="py-2">
                <p className="truncate text-body text-foreground">{j.title}</p>
                {j.place && <p className="truncate text-meta text-muted-foreground">{j.place}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {mode === "link" ? (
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
