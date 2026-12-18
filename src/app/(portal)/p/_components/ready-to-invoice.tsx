"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, textLinkClass } from "@/components/ui";
import type { ReadyJob } from "@/lib/invoices/ready-shared";
import { InvoiceSheet, type SenderProps } from "../jobs/[id]/_components/send-invoice";
import { useNoInvoice } from "./no-invoice";

/** The no-job sheet's key among the open sheets. */
const NO_JOB = "";

/**
 * Ready to invoice, at the top of Your invoices (docs/specs/contractor-invoices/easier-sending.md, E2; drawings 21 B
 * and 29 I): their finished jobs with no invoice from them, newest first. Each row is the job and its place, then two
 * equal buttons: No invoice (outline, left) and Send invoice (filled, right), 44px tall with 24px between on a phone,
 * so a thumb can't land on the wrong one; from md they sit beside the job, right-aligned, 12px apart. A slip either way
 * is harmless: Send invoice only opens the sheet, and No invoice has Undo.
 *
 * Send invoice opens the shared sheet with that job ticked and the rest of the list there to tick (drawing 30). Each
 * job keeps its own sheet once opened, so a file waiting in one survives closing it.
 */
export function ReadyToInvoice({ jobs, sender }: { jobs: ReadyJob[]; sender: SenderProps }) {
  const router = useRouter();
  // Marked No invoice here, hidden at once; the page's next read leaves them out for good. Undo shows the row again.
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const noInvoice = useNoInvoice((taskId) => {
    setSkipped((s) => s.filter((id) => id !== taskId));
    router.refresh();
  });
  const shown = jobs.filter((j) => !skipped.includes(j.taskId));

  async function skip(job: ReadyJob) {
    setBusy(job.taskId);
    if (await noInvoice(job)) setSkipped((s) => [...s, job.taskId]);
    setBusy(null);
  }

  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="ready-heading" className="mt-6">
      <h2 id="ready-heading" className="text-meta font-medium text-fg-2">
        Ready to invoice
      </h2>
      <ul className="mt-1 divide-y divide-border border-b border-border">
        {shown.map((j) => (
          <li key={j.taskId} className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:gap-6 md:py-3">
            <div className="min-w-0 md:flex-1">
              <p className="truncate text-body font-medium text-foreground">{j.title}</p>
              {j.place && <p className="truncate text-meta text-muted-foreground">{j.place}</p>}
            </div>
            <div className="grid grid-cols-2 gap-6 md:flex md:shrink-0 md:gap-3">
              <Button variant="secondary" className="h-11 pointer-fine:h-9" disabled={busy === j.taskId} onClick={() => skip(j)}>
                No invoice
              </Button>
              <SendFor job={j} sender={sender} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A row's Send invoice and its own sheet, mounted from the first tap so a waiting file stays with its job. */
function SendFor({ job, sender }: { job: ReadyJob; sender: SenderProps }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  return (
    <>
      <Button
        className="h-11 pointer-fine:h-9"
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        Send invoice
      </Button>
      {mounted && <InvoiceSheet {...sender} isOpen={open} onOpenChange={setOpen} opened={job} />}
    </>
  );
}

/** "Invoice not for a job? Send one": the sheet with nothing ticked, its files in their no-job folder. */
export function SendNoJobInvoice({ sender }: { sender: SenderProps }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  return (
    <div className="mt-6">
      <p className="text-meta text-muted-foreground">
        Invoice not for a job?{" "}
        <button
          type="button"
          className={`${textLinkClass} pointer-coarse:py-3`}
          onClick={() => {
            setMounted(true);
            setOpen(true);
          }}
        >
          Send one
        </button>
      </p>
      {mounted && <InvoiceSheet key={NO_JOB} {...sender} isOpen={open} onOpenChange={setOpen} opened={null} />}
    </div>
  );
}
